/**
 * Servico de importacao da base propria estruturada — InteracaoMed.
 *
 * Pipeline completo em 8 passos (REGRAS.md):
 *   1. Coleta agendada (openFDA / DailyMed; bloqueio RxNav Interactions e DrugBank Checker)
 *   2. Staging obrigatorio (nada vai ao ar sem passar pelo staging)
 *   3. Normalizacao por RxNorm (rxcui) e registro ANVISA
 *   4. Extracao de pares candidatos das bulas (openFDA e DailyMed)
 *   5. Validacao automatica (bloqueia DrugBank aberto CC BY-NC de uso comercial/producao)
 *   6. Fila de revisao humana obrigatoria para alertas graves novos/alterados/removidos
 *   7. Publicacao versionada com snapshot imutavel
 *   8. Rollback versionado com rastreabilidade humana
 */

export { ImporterPipeline } from './pipeline/orchestrator.js';
export {
  createDailyMedAdapter,
  createOpenFdaAdapter,
  extractDailyMedSection34073,
  extractDailyMedSectionByLoinc,
  runScheduledCollection,
  startImportSchedule,
} from './pipeline/step1_scheduler.js';
export { stageCollectedDocuments } from './pipeline/step2_staging.js';
export {
  createAnvisaOpenDataResolver,
  createHttpRxNormResolver,
  normalizeAnvisaRegistration,
  normalizeStagedMedications,
} from './pipeline/step3_normalizer.js';
export {
  extractCandidatePairs,
  extractSpecialAttentionRules,
} from './pipeline/step4_extractor.js';
export {
  validateCandidatePairs,
  validateSpecialAttentionRules,
} from './pipeline/step5_validator.js';
export {
  enqueueSevereAlertsForReview,
  submitHumanReviewDecision,
} from './pipeline/step6_humanReview.js';
export { publishStagedBatch } from './pipeline/step7_publisher.js';
export { rollbackToVersion } from './pipeline/step8_rollback.js';
export { InMemoryImporterRepository } from './repositories/memory.js';
export { PostgresImporterRepository } from './repositories/postgres.js';
export {
  buildSpecialAttentionPdfInput,
  generateSpecialAttentionReviewPdf,
} from './reports/specialAttentionReviewPdf.js';
export {
  assertAllowedSourceUrl,
  FORBIDDEN_ENDPOINTS,
  ForbiddenSourceError,
  isCommercialPublicationAllowed,
  NonCommercialLicenseError,
  SOURCE_REGISTRY,
  StagingGateError,
} from './sources/policy.js';
