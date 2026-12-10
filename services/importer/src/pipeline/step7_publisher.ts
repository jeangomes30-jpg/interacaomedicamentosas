import {
  isCommercialPublicationAllowed,
  NonCommercialLicenseError,
  StagingGateError,
} from '../sources/policy.js';
import type {
  ImporterRepository,
  KnowledgeBaseSnapshot,
  ProductionInteraction,
} from './types.js';

function pairKey(a: number, b: number): string {
  return `${Math.min(a, b)}:${Math.max(a, b)}`;
}

/**
 * Passo 7: Publicacao versionada.
 * - Nada vai ao ar sem passar pelo staging e atingir 'pronto_para_publicacao'.
 * - Bloqueia se houver qualquer item pendente na fila de revisao humana de alertas graves.
 * - Bloqueia qualquer registro oriundo de fonte nao comercial (CC BY-NC).
 * - Salva snapshot imutavel da versao anterior (para rollback) e da nova versao publicada.
 */
export async function publishStagedBatch(options: {
  repo: ImporterRepository;
  batchId: string;
  publishedBy: string;
  notes?: string;
}): Promise<KnowledgeBaseSnapshot> {
  const batch = await options.repo.getStagingBatch(options.batchId);
  if (!batch) {
    throw new StagingGateError(
      `Publicacao bloqueada: lote ${options.batchId} nao existe no staging.`,
    );
  }

  if (batch.status !== 'pronto_para_publicacao') {
    throw new StagingGateError(
      `Publicacao bloqueada (Regra de Staging / Regra 5): lote ${batch.id} esta em status "${batch.status}" e precisa estar em "pronto_para_publicacao".`,
    );
  }

  const reviewItems = await options.repo.listSevereReviewByBatch(batch.id);
  const pendingReviews = reviewItems.filter((r) => r.status === 'pendente');
  if (pendingReviews.length > 0) {
    throw new StagingGateError(
      `Publicacao bloqueada (Regra 5): existem ${pendingReviews.length} alertas graves pendentes de revisao humana.`,
    );
  }

  const reviewByCandidateId = new Map(
    reviewItems
      .filter((r) => r.candidateId !== null)
      .map((r) => [r.candidateId!, r]),
  );
  const removalReviewByInteractionId = new Map(
    reviewItems
      .filter((r) => r.proposedAction === 'remover' && r.interactionId !== null)
      .map((r) => [r.interactionId!, r]),
  );

  // Garante snapshot imutavel da versao anterior antes de alterar producao (suporte a rollback)
  const currentVersion = await options.repo.getActiveKnowledgeBaseVersion();
  const currentProduction = await options.repo.listActiveProductionInteractions();
  if (currentVersion && !(await options.repo.getSnapshot(currentVersion.version))) {
    await options.repo.saveSnapshot({
      version: currentVersion.version,
      batchId: null,
      sourceName: currentVersion.sourceName,
      interactions: currentProduction,
      publishedBy: 'snapshot-pre-publicacao',
      publishedAt: new Date().toISOString(),
    });
  }

  const candidates = await options.repo.listCandidatePairs(batch.id);
  const validCandidates = candidates.filter(
    (c) => c.validationStatus === 'valido',
  );

  // Defesa em profundidade: nenhuma fonte CC BY-NC entra na promocao
  for (const c of validCandidates) {
    if (!c.commercialUseAllowed || !isCommercialPublicationAllowed(c.sourceKey)) {
      throw new NonCommercialLicenseError(
        `Publicacao bloqueada: candidato ${c.id} tem licenca nao comercial (${c.sourceLicense}).`,
      );
    }
  }

  const nextMap = new Map<
    string,
    Omit<ProductionInteraction, 'id'> & { id?: number }
  >();

  // 1. Mantem interacoes existentes (exceto remocoes explicitamente aprovadas por humano)
  for (const existing of currentProduction) {
    const key = pairKey(existing.medicationAId, existing.medicationBId);
    const removalDecision = removalReviewByInteractionId.get(existing.id);

    if (
      existing.severity === 'grave' &&
      removalDecision &&
      removalDecision.status === 'aprovado' &&
      removalDecision.reviewedBy &&
      removalDecision.reviewedAt
    ) {
      // Remocao de alerta grave explicitamente aprovada por humano (Regra 5)
      nextMap.set(key, {
        ...existing,
        isActive: false,
        baseVersion: batch.targetVersion,
        humanReviewedBy: removalDecision.reviewedBy,
        humanReviewedAt: removalDecision.reviewedAt,
      });
      continue;
    }

    // Se a remocao foi rejeitada ou nao houve aprovacao humana, preserva alerta grave ativo!
    nextMap.set(key, { ...existing, isActive: true });
  }

  // 2. Aplica candidatos validos (graves apenas se aprovados na fila humana)
  for (const candidate of validCandidates) {
    if (candidate.medicationAId === null || candidate.medicationBId === null) {
      continue;
    }
    const key = pairKey(candidate.medicationAId, candidate.medicationBId);
    const existing = nextMap.get(key);

    if (candidate.requiresHumanReview) {
      const review = reviewByCandidateId.get(candidate.id);
      if (!review || review.status !== 'aprovado') {
        // Rejeitado por revisor humano: nao aplica mudanca (preserva estado anterior)
        continue;
      }
      nextMap.set(key, {
        id: existing?.id,
        medicationAId: Math.min(candidate.medicationAId, candidate.medicationBId),
        medicationBId: Math.max(candidate.medicationAId, candidate.medicationBId),
        severity: candidate.severity,
        summary: candidate.summary,
        informativeNote: candidate.informativeNote,
        sourceName: batch.sourceName,
        baseVersion: batch.targetVersion,
        isActive: true,
        humanReviewedBy: review.reviewedBy,
        humanReviewedAt: review.reviewedAt,
      });
    } else {
      nextMap.set(key, {
        id: existing?.id,
        medicationAId: Math.min(candidate.medicationAId, candidate.medicationBId),
        medicationBId: Math.max(candidate.medicationAId, candidate.medicationBId),
        severity: candidate.severity,
        summary: candidate.summary,
        informativeNote: candidate.informativeNote,
        sourceName: batch.sourceName,
        baseVersion: batch.targetVersion,
        isActive: true,
        humanReviewedBy: existing?.humanReviewedBy ?? null,
        humanReviewedAt: existing?.humanReviewedAt ?? null,
      });
    }
  }

  return options.repo.publishVersionedState({
    batchId: batch.id,
    sourceName: batch.sourceName,
    targetVersion: batch.targetVersion,
    publishedBy: options.publishedBy,
    nextInteractions: Array.from(nextMap.values()),
    notes:
      options.notes ??
      `Publicacao versionada do lote ${batch.id} (${batch.targetVersion}).`,
  });
}
