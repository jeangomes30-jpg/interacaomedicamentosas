import type {
  ImporterRepository,
  ProductionInteraction,
  SevereReviewAction,
  SevereReviewQueueItem,
  StagingBatchRecord,
} from './types.js';

function pairKey(a: number, b: number): string {
  return `${Math.min(a, b)}:${Math.max(a, b)}`;
}

/**
 * Passo 6: Fila de revisao humana obrigatoria para alertas graves
 * novos, alterados (incluindo rebaixamento) ou removidos (Regra 5).
 */
export async function enqueueSevereAlertsForReview(options: {
  repo: ImporterRepository;
  batchId: string;
  removedProductionInteractions: ProductionInteraction[];
}): Promise<{
  batch: StagingBatchRecord;
  queuedItems: SevereReviewQueueItem[];
}> {
  const batchRecord = await options.repo.getStagingBatch(options.batchId);
  if (!batchRecord) {
    throw new Error(`Lote de staging nao encontrado: ${options.batchId}`);
  }

  const candidates = await options.repo.listCandidatePairs(options.batchId);
  const activeProduction = await options.repo.listActiveProductionInteractions();
  const prodByPair = new Map(
    activeProduction.map((p) => [pairKey(p.medicationAId, p.medicationBId), p]),
  );

  const queuedItems: SevereReviewQueueItem[] = [];

  // 1. Alertas graves novos ou alterados
  for (const candidate of candidates) {
    if (
      candidate.validationStatus !== 'valido' ||
      !candidate.requiresHumanReview
    ) {
      continue;
    }

    const existing =
      candidate.medicationAId !== null && candidate.medicationBId !== null
        ? prodByPair.get(
            pairKey(candidate.medicationAId, candidate.medicationBId),
          )
        : undefined;

    let proposedAction: SevereReviewAction = 'novo';
    if (existing) {
      proposedAction =
        existing.severity === 'grave' && candidate.severity !== 'grave'
          ? 'rebaixar_gravidade'
          : 'alterar';
    }

    const queued = await options.repo.enqueueSevereReview({
      batchId: options.batchId,
      interactionId: existing?.id ?? null,
      candidateId: candidate.id,
      proposedAction,
      proposedSeverity: candidate.severity,
      sourceBatch: batchRecord.targetVersion,
      payload: {
        medicationAId: candidate.medicationAId,
        medicationBId: candidate.medicationBId,
        medicationAName: candidate.medicationAName,
        medicationBName: candidate.medicationBName,
        previousSeverity: existing?.severity ?? null,
        proposedSeverity: candidate.severity,
        summary: candidate.summary,
        sourceKey: candidate.sourceKey,
        evidenceExcerpt: candidate.evidenceExcerpt,
      },
    });
    queuedItems.push(queued);
  }

  // 2. Alertas graves presentes em producao mas ausentes do novo lote (Regra 5)
  for (const removed of options.removedProductionInteractions) {
    if (removed.severity !== 'grave') continue;

    const queued = await options.repo.enqueueSevereReview({
      batchId: options.batchId,
      interactionId: removed.id,
      candidateId: null,
      proposedAction: 'remover',
      proposedSeverity: null,
      sourceBatch: batchRecord.targetVersion,
      payload: {
        medicationAId: removed.medicationAId,
        medicationBId: removed.medicationBId,
        previousSeverity: removed.severity,
        previousSummary: removed.summary,
        previousVersion: removed.baseVersion,
      },
    });
    queuedItems.push(queued);
  }

  // 3. Regras candidatas validas de atencao especial (Alzheimer e TEA — Prompt 18 / Regra 5)
  const safetyRuleCandidates = await options.repo.listSafetyRuleCandidates(
    options.batchId,
  );
  for (const rule of safetyRuleCandidates) {
    if (rule.validationStatus !== 'valido' || !rule.requiresHumanReview) {
      continue;
    }
    const queued = await options.repo.enqueueSevereReview({
      batchId: options.batchId,
      interactionId: null,
      candidateId: null,
      safetyRuleCandidateId: rule.id,
      proposedAction: 'novo',
      proposedSeverity: rule.severity,
      sourceBatch: batchRecord.targetVersion,
      payload: {
        kind: 'special_attention_rule',
        ruleType: rule.ruleType,
        medicationId: rule.medicationId,
        medicationName: rule.medicationName,
        medicationRxcui: rule.medicationRxcui,
        medicationAnvisa: rule.medicationAnvisa,
        minAge: rule.minAge,
        maxAge: rule.maxAge,
        severity: rule.severity,
        summary: rule.summary,
        informativeNote: rule.informativeNote,
        sourceKey: rule.sourceKey,
        sourceName: rule.sourceName,
        documentReference: rule.documentReference,
        evidenceExcerpt: rule.evidenceExcerpt,
        baseVersion: rule.baseVersion,
      },
    });
    queuedItems.push(queued);
  }

  const nextStatus =
    queuedItems.length > 0
      ? 'aguardando_revisao_humana'
      : 'pronto_para_publicacao';

  const batch = await options.repo.updateStagingBatchStatus(
    options.batchId,
    nextStatus,
    {
      alertas_graves_em_revisao: queuedItems.length,
    },
  );

  return { batch, queuedItems };
}

/**
 * Registra decisao humana explicita (aprovado ou rejeitado) para um item
 * da fila de revisao de alertas graves. Quando todos os itens do lote
 * forem revisados, o lote avanca para 'pronto_para_publicacao'.
 */
export async function submitHumanReviewDecision(options: {
  repo: ImporterRepository;
  batchId: string;
  reviewId: number;
  decision: 'aprovado' | 'rejeitado';
  reviewedBy: string;
  reviewNotes: string;
}): Promise<{
  item: SevereReviewQueueItem;
  batch: StagingBatchRecord;
  pendingRemaining: number;
}> {
  if (!options.reviewedBy.trim()) {
    throw new Error('Identificacao do revisor humano (reviewedBy) e obrigatoria.');
  }

  const updated = await options.repo.updateSevereReviewDecision({
    reviewId: options.reviewId,
    status: options.decision,
    reviewedBy: options.reviewedBy.trim(),
    reviewedAt: new Date().toISOString(),
    reviewNotes: options.reviewNotes.trim(),
  });

  if (!updated || updated.batchId !== options.batchId) {
    throw new Error(
      `Item de revisao ${options.reviewId} nao encontrado no lote ${options.batchId}.`,
    );
  }

  const allItems = await options.repo.listSevereReviewByBatch(options.batchId);
  const pendingRemaining = allItems.filter((i) => i.status === 'pendente').length;

  const batch =
    pendingRemaining === 0
      ? await options.repo.updateStagingBatchStatus(
          options.batchId,
          'pronto_para_publicacao',
        )
      : (await options.repo.getStagingBatch(options.batchId))!;

  return { item: updated, batch, pendingRemaining };
}
