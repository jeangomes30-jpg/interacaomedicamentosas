import {
  runScheduledCollection,
  type SourceCollectorAdapter,
} from './step1_scheduler.js';
import { stageCollectedDocuments } from './step2_staging.js';
import {
  normalizeStagedMedications,
  type NormalizationResolvers,
} from './step3_normalizer.js';
import {
  extractCandidatePairs,
  extractSpecialAttentionRules,
} from './step4_extractor.js';
import {
  validateCandidatePairs,
  validateSpecialAttentionRules,
} from './step5_validator.js';
import {
  enqueueSevereAlertsForReview,
  submitHumanReviewDecision,
} from './step6_humanReview.js';
import { publishStagedBatch } from './step7_publisher.js';
import { rollbackToVersion } from './step8_rollback.js';
import type {
  ImporterRepository,
  KnowledgeBaseSnapshot,
  SevereReviewQueueItem,
  StagingBatchRecord,
  StagingCandidatePairRecord,
  StagingNormalizedMedRecord,
  StagingSafetyRuleRecord,
} from './types.js';

export interface PipelineStagingResult {
  batch: StagingBatchRecord;
  normalizedMeds: StagingNormalizedMedRecord[];
  candidates: StagingCandidatePairRecord[];
  safetyRuleCandidates: StagingSafetyRuleRecord[];
  queuedSevereReviews: SevereReviewQueueItem[];
}

/**
 * Orquestrador dos 8 passos do pipeline de importacao:
 *   1. Coleta agendada (step1_scheduler)
 *   2. Staging obrigatorio (step2_staging)
 *   3. Normalizacao por RxNorm + registro ANVISA (step3_normalizer)
 *   4. Extracao de pares candidatos das bulas openFDA e DailyMed (step4_extractor)
 *   5. Validacao automatica + bloqueio CC BY-NC (step5_validator)
 *   6. Fila de revisao humana para alertas graves novos/alterados/removidos (step6_humanReview)
 *   7. Publicacao versionada com staging gate (step7_publisher)
 *   8. Rollback para snapshot versionado (step8_rollback)
 */
export class ImporterPipeline {
  constructor(private readonly repo: ImporterRepository) {}

  async runSteps1To6(options: {
    targetVersion: string;
    sourceName: string;
    trigger?: string;
    adapters: SourceCollectorAdapter[];
    resolvers: NormalizationResolvers;
    upsertMissingFromOfficialSources?: boolean;
  }): Promise<PipelineStagingResult> {
    // Passo 1: Coleta agendada
    const collected = await runScheduledCollection({
      adapters: options.adapters,
      trigger: options.trigger,
    });

    // Passo 2: Staging
    const { batch: stagedBatch } = await stageCollectedDocuments({
      repo: this.repo,
      targetVersion: options.targetVersion,
      sourceName: options.sourceName,
      scheduledTrigger: collected.trigger,
      documents: collected.documents,
    });

    // Passo 3: Normalizacao RxNorm + ANVISA
    const { normalizedMeds } = await normalizeStagedMedications({
      repo: this.repo,
      batchId: stagedBatch.id,
      resolvers: options.resolvers,
      upsertMissingFromOfficialSources: options.upsertMissingFromOfficialSources,
    });

    // Passo 4: Extracao de pares candidatos e regras de atencao especial das bulas (openFDA / DailyMed)
    await extractCandidatePairs({
      repo: this.repo,
      batchId: stagedBatch.id,
    });
    await extractSpecialAttentionRules({
      repo: this.repo,
      batchId: stagedBatch.id,
    });

    // Passo 5: Validacao automatica e diff contra producao
    const { candidates, removedProductionInteractions } =
      await validateCandidatePairs({
        repo: this.repo,
        batchId: stagedBatch.id,
      });
    const { safetyRuleCandidates } = await validateSpecialAttentionRules({
      repo: this.repo,
      batchId: stagedBatch.id,
    });

    // Passo 6: Enfileiramento obrigatorio de alertas graves e regras Alzheimer/TEA
    const { batch, queuedItems } = await enqueueSevereAlertsForReview({
      repo: this.repo,
      batchId: stagedBatch.id,
      removedProductionInteractions,
    });

    return {
      batch,
      normalizedMeds,
      candidates,
      safetyRuleCandidates,
      queuedSevereReviews: queuedItems,
    };
  }

  async submitReview(options: {
    batchId: string;
    reviewId: number;
    decision: 'aprovado' | 'rejeitado';
    reviewedBy: string;
    reviewNotes: string;
  }) {
    return submitHumanReviewDecision({
      repo: this.repo,
      ...options,
    });
  }

  async publish(options: {
    batchId: string;
    publishedBy: string;
    notes?: string;
  }): Promise<KnowledgeBaseSnapshot> {
    return publishStagedBatch({
      repo: this.repo,
      ...options,
    });
  }

  async rollback(options: {
    targetVersion: string;
    requestedBy: string;
    reason: string;
    rolledBackBatchId?: string;
  }) {
    return rollbackToVersion({
      repo: this.repo,
      ...options,
    });
  }
}
