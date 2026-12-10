import { isCommercialPublicationAllowed } from '../sources/policy.js';
import type {
  ImporterRepository,
  ProductionInteraction,
  StagingBatchRecord,
  StagingCandidatePairRecord,
  StagingSafetyRuleRecord,
} from './types.js';

const PRESCRIPTIVE_FORBIDDEN_REGEX =
  /\b(pare de tomar|interrompa o uso|interrompa o medicamento|suspenda imediatamente|suspenda o medicamento|troque o remedio|troque o medicamento|ajuste a dose por conta propria|inicie o uso|recomenda-se iniciar)\b/i;

function pairKey(a: number, b: number): string {
  return `${Math.min(a, b)}:${Math.max(a, b)}`;
}

export interface ValidationStepResult {
  batch: StagingBatchRecord;
  candidates: StagingCandidatePairRecord[];
  removedProductionInteractions: ProductionInteraction[];
}

/**
 * Passo 5: Validacao automatica.
 * - Bloqueia fontes sem permissao comercial (ex.: DrugBank aberto CC BY-NC).
 * - Valida integridade dos pares, normalizacao e ausencia de linguagem prescritiva (Regra 2).
 * - Calcula o diff em relacao a producao (novo, alterado, removido, inalterado).
 */
export async function validateCandidatePairs(options: {
  repo: ImporterRepository;
  batchId: string;
}): Promise<ValidationStepResult> {
  const candidates = await options.repo.listCandidatePairs(options.batchId);
  const activeProduction = await options.repo.listActiveProductionInteractions();

  const prodByPair = new Map<string, ProductionInteraction>();
  for (const prod of activeProduction) {
    prodByPair.set(pairKey(prod.medicationAId, prod.medicationBId), prod);
  }

  const seenValidCommercialPairs = new Set<string>();

  for (const candidate of candidates) {
    const errors: string[] = [];

    // Bloqueio rigoroso de licenca CC BY-NC (DrugBank aberto: somente pesquisa)
    if (
      !candidate.commercialUseAllowed ||
      !isCommercialPublicationAllowed(candidate.sourceKey)
    ) {
      candidate.validationStatus = 'rejeitado_licenca_nao_comercial';
      candidate.validationErrors = [
        `Fonte ${candidate.sourceKey} possui licenca ${candidate.sourceLicense} (uso exclusivo de pesquisa; proibido uso comercial/publicacao).`,
      ];
      candidate.requiresHumanReview = false;
      continue;
    }

    if (
      candidate.medicationAId === null ||
      candidate.medicationBId === null ||
      candidate.medicationAId === candidate.medicationBId
    ) {
      errors.push('Par de medicamentos nao normalizado ou invalido no catalogo.');
    }

    if (!candidate.summary.trim() || !candidate.informativeNote.trim()) {
      errors.push('Resumo e nota informativa sao obrigatorios.');
    }

    if (
      PRESCRIPTIVE_FORBIDDEN_REGEX.test(candidate.summary) ||
      PRESCRIPTIVE_FORBIDDEN_REGEX.test(candidate.informativeNote)
    ) {
      errors.push(
        'Regra 2: texto prescritivo detectado; mensagens devem ser estritamente informativas.',
      );
    }

    if (errors.length > 0) {
      candidate.validationStatus = 'invalido';
      candidate.validationErrors = errors;
      candidate.requiresHumanReview = false;
      continue;
    }

    candidate.validationStatus = 'valido';
    candidate.validationErrors = [];

    const key = pairKey(candidate.medicationAId!, candidate.medicationBId!);
    seenValidCommercialPairs.add(key);

    const existing = prodByPair.get(key);
    if (!existing) {
      candidate.changeType = 'novo';
      candidate.requiresHumanReview = candidate.severity === 'grave';
    } else if (
      existing.severity !== candidate.severity ||
      existing.summary !== candidate.summary ||
      existing.informativeNote !== candidate.informativeNote
    ) {
      candidate.changeType = 'alterado';
      candidate.requiresHumanReview =
        existing.severity === 'grave' || candidate.severity === 'grave';
    } else {
      candidate.changeType = 'inalterado';
      candidate.requiresHumanReview = false;
    }
  }

  // Detecta interacoes ativas em producao ausentes do novo lote
  const removedProductionInteractions: ProductionInteraction[] = [];
  for (const prod of activeProduction) {
    const key = pairKey(prod.medicationAId, prod.medicationBId);
    if (!seenValidCommercialPairs.has(key)) {
      removedProductionInteractions.push(prod);
    }
  }

  await options.repo.updateCandidatePairs(candidates);

  const batch = await options.repo.updateStagingBatchStatus(
    options.batchId,
    'validado',
    {
      candidatos_validos: candidates.filter(
        (c) => c.validationStatus === 'valido',
      ).length,
      candidatos_rejeitados_cc_by_nc: candidates.filter(
        (c) => c.validationStatus === 'rejeitado_licenca_nao_comercial',
      ).length,
      candidatos_invalidos: candidates.filter(
        (c) => c.validationStatus === 'invalido',
      ).length,
      removidos_detectados: removedProductionInteractions.length,
    },
  );

  return { batch, candidates, removedProductionInteractions };
}

/**
 * Passo 5 (extensao Prompt 18): Validacao automatica das regras candidatas de
 * atencao especial (Alzheimer e TEA).
 * Rejeita automaticamente qualquer candidata sem fonte oficial, sem referencia de documento,
 * sem trecho oficial, sem medicamento normalizado, de fonte CC BY-NC ou com linguagem prescritiva.
 */
export async function validateSpecialAttentionRules(options: {
  repo: ImporterRepository;
  batchId: string;
}): Promise<{
  batch: StagingBatchRecord;
  safetyRuleCandidates: StagingSafetyRuleRecord[];
}> {
  const rules = await options.repo.listSafetyRuleCandidates(options.batchId);

  for (const rule of rules) {
    const errors: string[] = [];

    if (
      !rule.commercialUseAllowed ||
      !isCommercialPublicationAllowed(rule.sourceKey)
    ) {
      rule.validationStatus = 'rejeitado_licenca_nao_comercial';
      rule.validationErrors = [
        `Fonte ${rule.sourceKey} possui licenca ${rule.sourceLicense} (uso exclusivo de pesquisa; proibido uso comercial/publicacao).`,
      ];
      rule.requiresHumanReview = false;
      continue;
    }

    if (!rule.sourceName.trim() || !rule.documentReference.trim()) {
      errors.push('Fonte oficial e referencia do documento sao obrigatorias.');
    }

    if (!rule.evidenceExcerpt.trim()) {
      errors.push('Trecho oficial da bula e obrigatorio.');
    }

    if (
      rule.medicationId === null ||
      (!rule.medicationRxcui && !rule.medicationAnvisa)
    ) {
      errors.push(
        'Medicamento nao normalizado no catalogo proprio (RxCUI/ANVISA ausentes).',
      );
    }

    if (!rule.summary.trim() || !rule.informativeNote.trim()) {
      errors.push('Resumo e nota informativa sao obrigatorios.');
    }

    if (
      PRESCRIPTIVE_FORBIDDEN_REGEX.test(rule.summary) ||
      PRESCRIPTIVE_FORBIDDEN_REGEX.test(rule.informativeNote)
    ) {
      errors.push(
        'Regra 2: linguagem prescritiva detectada; mensagens devem ser estritamente informativas.',
      );
    }

    if (errors.length > 0) {
      rule.validationStatus = 'invalido';
      rule.validationErrors = errors;
      rule.requiresHumanReview = false;
    } else {
      rule.validationStatus = 'valido';
      rule.validationErrors = [];
      // Prompt 18 / Regra 5: TODA regra de Alzheimer ou TEA exige revisao humana obrigatoria
      rule.requiresHumanReview = true;
    }
  }

  await options.repo.updateSafetyRuleCandidates(rules);

  const batch = await options.repo.updateStagingBatchStatus(
    options.batchId,
    'validado',
    {
      regras_atencao_especial_validas: rules.filter(
        (r) => r.validationStatus === 'valido',
      ).length,
      regras_atencao_especial_rejeitadas: rules.filter(
        (r) => r.validationStatus !== 'valido',
      ).length,
    },
  );

  return { batch, safetyRuleCandidates: rules };
}
