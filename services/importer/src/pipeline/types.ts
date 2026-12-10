import type { StagingSourceKey } from '../sources/policy.js';

export type Severity = 'leve' | 'moderada' | 'grave';
export type SpecialAttentionRuleType = 'alzheimer' | 'tea';

export interface OfficialLabelSections {
  boxedWarning?: string;
  warningsAndCautions?: string;
  geriatricUse?: string;
  pediatricUse?: string;
  indicationsAndUsage?: string;
}

export type BatchStatus =
  | 'coletado'
  | 'staged'
  | 'normalizado'
  | 'candidatos_extraidos'
  | 'validado'
  | 'aguardando_revisao_humana'
  | 'pronto_para_publicacao'
  | 'publicado'
  | 'revertido'
  | 'falhou';

export type ValidationStatus =
  | 'pendente'
  | 'valido'
  | 'invalido'
  | 'rejeitado_licenca_nao_comercial';

export type CandidateChangeType = 'novo' | 'alterado' | 'removido' | 'inalterado';

export type SevereReviewAction =
  | 'novo'
  | 'alterar'
  | 'desativar'
  | 'rebaixar_gravidade'
  | 'remover';

export type ReviewStatus = 'pendente' | 'aprovado' | 'rejeitado';

export interface CatalogMedication {
  id: number;
  canonicalName: string;
  activeIngredient: string;
  synonyms: string[];
  rxcui: string | null;
  anvisaRegistration: string | null;
}

export interface ProductionInteraction {
  id: number;
  medicationAId: number;
  medicationBId: number;
  severity: Severity;
  summary: string;
  informativeNote: string;
  sourceName: string;
  baseVersion: string;
  isActive: boolean;
  humanReviewedBy: string | null;
  humanReviewedAt: string | null;
}

export interface RawCollectedDocument {
  sourceKey: StagingSourceKey;
  sourceUrl: string;
  externalId: string;
  medicationName: string;
  activeIngredient?: string;
  anvisaRegistration?: string;
  synonyms?: string[];
  documentReference?: string;
  labelSections?: OfficialLabelSections;
  /** Secao drug_interactions (openFDA) ou SPL 34073-7 (DailyMed) ou nota de pesquisa */
  drugInteractionsText: string;
  rawPayload: Record<string, unknown>;
}

export interface StagingBatchRecord {
  id: string;
  targetVersion: string;
  sourceName: string;
  status: BatchStatus;
  scheduledTrigger: string;
  stats: Record<string, number>;
  createdAt: string;
  publishedAt: string | null;
  rolledBackAt: string | null;
}

export interface StagingDocumentRecord {
  id: string;
  batchId: string;
  sourceKey: StagingSourceKey;
  sourceLicense: string;
  commercialUseAllowed: boolean;
  externalId: string;
  medicationName: string;
  rawPayload: Record<string, unknown>;
  collectedAt: string;
}

export interface StagingNormalizedMedRecord {
  id: string;
  batchId: string;
  rawName: string;
  canonicalName: string;
  activeIngredient: string;
  rxcui: string | null;
  anvisaRegistration: string | null;
  normalizationStatus: 'normalizado' | 'parcial' | 'nao_normalizado';
  catalogMedicationId: number | null;
}

export interface StagingCandidatePairRecord {
  id: string;
  batchId: string;
  medicationAId: number | null;
  medicationBId: number | null;
  medicationARxcui: string | null;
  medicationBRxcui: string | null;
  medicationAName: string;
  medicationBName: string;
  severity: Severity;
  summary: string;
  informativeNote: string;
  sourceKey: StagingSourceKey;
  sourceLicense: string;
  commercialUseAllowed: boolean;
  evidenceExcerpt: string;
  validationStatus: ValidationStatus;
  validationErrors: string[];
  changeType: CandidateChangeType;
  requiresHumanReview: boolean;
}

export interface StagingSafetyRuleRecord {
  id: string;
  batchId: string;
  medicationId: number | null;
  medicationRxcui: string | null;
  medicationAnvisa: string | null;
  medicationName: string;
  ruleType: SpecialAttentionRuleType;
  severity: Severity;
  minAge: number | null;
  maxAge: number | null;
  matchValue: string | null;
  summary: string;
  informativeNote: string;
  sourceKey: StagingSourceKey;
  sourceName: string;
  sourceLicense: string;
  commercialUseAllowed: boolean;
  documentReference: string;
  evidenceExcerpt: string;
  baseVersion: string;
  validationStatus: ValidationStatus;
  validationErrors: string[];
  requiresHumanReview: boolean;
}

export interface SevereReviewQueueItem {
  id: number;
  batchId: string;
  interactionId: number | null;
  candidateId: string | null;
  safetyRuleCandidateId?: string | null;
  proposedAction: SevereReviewAction;
  proposedSeverity: Severity | null;
  sourceBatch: string;
  status: ReviewStatus;
  reviewedBy: string | null;
  reviewedAt: string | null;
  reviewNotes: string | null;
  payload: Record<string, unknown>;
  createdAt: string;
}

export interface KnowledgeBaseSnapshot {
  version: string;
  batchId: string | null;
  sourceName: string;
  interactions: ProductionInteraction[];
  publishedBy: string;
  publishedAt: string;
}

export interface ImporterRepository {
  // Catalog & Production
  listMedications(): Promise<CatalogMedication[]>;
  upsertCatalogMedication(input: {
    canonicalName: string;
    activeIngredient: string;
    synonyms: string[];
    rxcui: string | null;
    anvisaRegistration: string | null;
  }): Promise<CatalogMedication>;
  updateMedicationIdentifiers(
    medicationId: number,
    rxcui: string | null,
    anvisaRegistration: string | null,
  ): Promise<void>;
  listActiveProductionInteractions(): Promise<ProductionInteraction[]>;
  getActiveKnowledgeBaseVersion(): Promise<{
    sourceName: string;
    version: string;
  } | null>;

  // Staging Batches & Artifacts
  createStagingBatch(input: {
    id: string;
    targetVersion: string;
    sourceName: string;
    scheduledTrigger: string;
  }): Promise<StagingBatchRecord>;
  getStagingBatch(batchId: string): Promise<StagingBatchRecord | null>;
  updateStagingBatchStatus(
    batchId: string,
    status: BatchStatus,
    stats?: Record<string, number>,
  ): Promise<StagingBatchRecord>;

  saveStagingDocuments(docs: StagingDocumentRecord[]): Promise<void>;
  listStagingDocuments(batchId: string): Promise<StagingDocumentRecord[]>;

  saveNormalizedMeds(meds: StagingNormalizedMedRecord[]): Promise<void>;
  listNormalizedMeds(batchId: string): Promise<StagingNormalizedMedRecord[]>;

  saveCandidatePairs(pairs: StagingCandidatePairRecord[]): Promise<void>;
  updateCandidatePairs(pairs: StagingCandidatePairRecord[]): Promise<void>;
  listCandidatePairs(batchId: string): Promise<StagingCandidatePairRecord[]>;

  saveSafetyRuleCandidates(rules: StagingSafetyRuleRecord[]): Promise<void>;
  updateSafetyRuleCandidates(rules: StagingSafetyRuleRecord[]): Promise<void>;
  listSafetyRuleCandidates(batchId: string): Promise<StagingSafetyRuleRecord[]>;

  // Severe Alert Human Review Queue (Regra 5)
  enqueueSevereReview(input: {
    batchId: string;
    interactionId: number | null;
    candidateId: string | null;
    safetyRuleCandidateId?: string | null;
    proposedAction: SevereReviewAction;
    proposedSeverity: Severity | null;
    sourceBatch: string;
    payload: Record<string, unknown>;
  }): Promise<SevereReviewQueueItem>;
  listSevereReviewByBatch(batchId: string): Promise<SevereReviewQueueItem[]>;
  updateSevereReviewDecision(input: {
    reviewId: number;
    status: 'aprovado' | 'rejeitado';
    reviewedBy: string;
    reviewedAt: string;
    reviewNotes: string;
  }): Promise<SevereReviewQueueItem | null>;

  // Snapshots, Publication & Rollback
  saveSnapshot(snapshot: KnowledgeBaseSnapshot): Promise<void>;
  getSnapshot(version: string): Promise<KnowledgeBaseSnapshot | null>;
  publishVersionedState(input: {
    batchId: string;
    sourceName: string;
    targetVersion: string;
    publishedBy: string;
    nextInteractions: Array<
      Omit<ProductionInteraction, 'id'> & { id?: number }
    >;
    notes: string;
  }): Promise<KnowledgeBaseSnapshot>;
  restoreSnapshotState(input: {
    snapshot: KnowledgeBaseSnapshot;
    requestedBy: string;
    reason: string;
  }): Promise<void>;
}
