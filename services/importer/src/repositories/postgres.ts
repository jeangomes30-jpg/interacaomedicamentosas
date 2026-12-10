import type { Pool } from 'pg';
import type {
  BatchStatus,
  CandidateChangeType,
  CatalogMedication,
  ImporterRepository,
  KnowledgeBaseSnapshot,
  ProductionInteraction,
  ReviewStatus,
  SevereReviewAction,
  SevereReviewQueueItem,
  Severity,
  SpecialAttentionRuleType,
  StagingBatchRecord,
  StagingCandidatePairRecord,
  StagingDocumentRecord,
  StagingNormalizedMedRecord,
  StagingSafetyRuleRecord,
  ValidationStatus,
} from '../pipeline/types.js';
import type { StagingSourceKey } from '../sources/policy.js';

function toIso(value: Date | string): string {
  return value instanceof Date ? value.toISOString() : new Date(value).toISOString();
}

export class PostgresImporterRepository implements ImporterRepository {
  constructor(private readonly pool: Pool) {}

  async listMedications(): Promise<CatalogMedication[]> {
    const result = await this.pool.query(
      `SELECT id, canonical_name, active_ingredient, synonyms, rxcui, anvisa_registration
       FROM medications
       ORDER BY id ASC`,
    );
    return result.rows.map((r) => ({
      id: Number(r.id),
      canonicalName: String(r.canonical_name),
      activeIngredient: String(r.active_ingredient),
      synonyms: Array.isArray(r.synonyms) ? r.synonyms.map(String) : [],
      rxcui: r.rxcui ? String(r.rxcui) : null,
      anvisaRegistration: r.anvisa_registration
        ? String(r.anvisa_registration)
        : null,
    }));
  }

  async upsertCatalogMedication(input: {
    canonicalName: string;
    activeIngredient: string;
    synonyms: string[];
    rxcui: string | null;
    anvisaRegistration: string | null;
  }): Promise<CatalogMedication> {
    const result = await this.pool.query(
      `INSERT INTO medications (canonical_name, active_ingredient, synonyms, rxcui, anvisa_registration)
       VALUES ($1, $2, $3::text[], $4, $5)
       ON CONFLICT (canonical_name) DO UPDATE
       SET active_ingredient = COALESCE(NULLIF(EXCLUDED.active_ingredient, ''), medications.active_ingredient),
           synonyms = ARRAY(SELECT DISTINCT unnest(medications.synonyms || EXCLUDED.synonyms)),
           rxcui = COALESCE(EXCLUDED.rxcui, medications.rxcui),
           anvisa_registration = COALESCE(EXCLUDED.anvisa_registration, medications.anvisa_registration),
           updated_at = NOW()
       RETURNING id, canonical_name, active_ingredient, synonyms, rxcui, anvisa_registration`,
      [
        input.canonicalName,
        input.activeIngredient,
        input.synonyms,
        input.rxcui,
        input.anvisaRegistration,
      ],
    );
    const r = result.rows[0];
    return {
      id: Number(r.id),
      canonicalName: String(r.canonical_name),
      activeIngredient: String(r.active_ingredient),
      synonyms: Array.isArray(r.synonyms) ? r.synonyms.map(String) : [],
      rxcui: r.rxcui ? String(r.rxcui) : null,
      anvisaRegistration: r.anvisa_registration
        ? String(r.anvisa_registration)
        : null,
    };
  }

  async updateMedicationIdentifiers(
    medicationId: number,
    rxcui: string | null,
    anvisaRegistration: string | null,
  ): Promise<void> {
    await this.pool.query(
      `UPDATE medications
       SET rxcui = COALESCE($2, rxcui),
           anvisa_registration = COALESCE($3, anvisa_registration),
           updated_at = NOW()
       WHERE id = $1`,
      [medicationId, rxcui, anvisaRegistration],
    );
  }

  async listActiveProductionInteractions(): Promise<ProductionInteraction[]> {
    const result = await this.pool.query(
      `SELECT id, medication_a_id, medication_b_id, severity, summary,
              informative_note, source_name, base_version, is_active,
              human_reviewed_by, human_reviewed_at
       FROM drug_interactions
       WHERE is_active = TRUE
       ORDER BY id ASC`,
    );
    return result.rows.map((r) => ({
      id: Number(r.id),
      medicationAId: Number(r.medication_a_id),
      medicationBId: Number(r.medication_b_id),
      severity: r.severity as Severity,
      summary: String(r.summary),
      informativeNote: String(r.informative_note),
      sourceName: String(r.source_name),
      baseVersion: String(r.base_version),
      isActive: Boolean(r.is_active),
      humanReviewedBy: r.human_reviewed_by ? String(r.human_reviewed_by) : null,
      humanReviewedAt: r.human_reviewed_at ? toIso(r.human_reviewed_at) : null,
    }));
  }

  async getActiveKnowledgeBaseVersion(): Promise<{
    sourceName: string;
    version: string;
  } | null> {
    const result = await this.pool.query(
      `SELECT source_name, version
       FROM knowledge_base_versions
       WHERE is_active = TRUE
       ORDER BY published_at DESC
       LIMIT 1`,
    );
    if (!result.rows[0]) return null;
    return {
      sourceName: String(result.rows[0].source_name),
      version: String(result.rows[0].version),
    };
  }

  private mapBatch(row: Record<string, unknown>): StagingBatchRecord {
    return {
      id: String(row.id),
      targetVersion: String(row.target_version),
      sourceName: String(row.source_name),
      status: row.status as BatchStatus,
      scheduledTrigger: String(row.scheduled_trigger),
      stats: (row.stats_json as Record<string, number>) ?? {},
      createdAt: toIso(row.created_at as Date | string),
      publishedAt: row.published_at ? toIso(row.published_at as Date | string) : null,
      rolledBackAt: row.rolled_back_at
        ? toIso(row.rolled_back_at as Date | string)
        : null,
    };
  }

  async createStagingBatch(input: {
    id: string;
    targetVersion: string;
    sourceName: string;
    scheduledTrigger: string;
  }): Promise<StagingBatchRecord> {
    const result = await this.pool.query(
      `INSERT INTO import_staging_batches
        (id, target_version, source_name, status, scheduled_trigger)
       VALUES ($1, $2, $3, 'coletado', $4)
       RETURNING *`,
      [input.id, input.targetVersion, input.sourceName, input.scheduledTrigger],
    );
    return this.mapBatch(result.rows[0]);
  }

  async getStagingBatch(batchId: string): Promise<StagingBatchRecord | null> {
    const result = await this.pool.query(
      'SELECT * FROM import_staging_batches WHERE id = $1 LIMIT 1',
      [batchId],
    );
    return result.rows[0] ? this.mapBatch(result.rows[0]) : null;
  }

  async updateStagingBatchStatus(
    batchId: string,
    status: BatchStatus,
    stats?: Record<string, number>,
  ): Promise<StagingBatchRecord> {
    const result = await this.pool.query(
      `UPDATE import_staging_batches
       SET status = $2,
           stats_json = stats_json || $3::jsonb,
           published_at = CASE WHEN $2 = 'publicado' THEN NOW() ELSE published_at END,
           rolled_back_at = CASE WHEN $2 = 'revertido' THEN NOW() ELSE rolled_back_at END
       WHERE id = $1
       RETURNING *`,
      [batchId, status, JSON.stringify(stats ?? {})],
    );
    if (!result.rows[0]) {
      throw new Error(`Lote de staging nao encontrado: ${batchId}`);
    }
    return this.mapBatch(result.rows[0]);
  }

  async saveStagingDocuments(docs: StagingDocumentRecord[]): Promise<void> {
    for (const doc of docs) {
      await this.pool.query(
        `INSERT INTO import_staging_documents
          (id, batch_id, source_key, source_license, commercial_use_allowed, external_id, medication_name, raw_payload, collected_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8::jsonb, $9)`,
        [
          doc.id,
          doc.batchId,
          doc.sourceKey,
          doc.sourceLicense,
          doc.commercialUseAllowed,
          doc.externalId,
          doc.medicationName,
          JSON.stringify(doc.rawPayload),
          doc.collectedAt,
        ],
      );
    }
  }

  async listStagingDocuments(batchId: string): Promise<StagingDocumentRecord[]> {
    const result = await this.pool.query(
      'SELECT * FROM import_staging_documents WHERE batch_id = $1 ORDER BY collected_at ASC',
      [batchId],
    );
    return result.rows.map((r) => ({
      id: String(r.id),
      batchId: String(r.batch_id),
      sourceKey: r.source_key as StagingSourceKey,
      sourceLicense: String(r.source_license),
      commercialUseAllowed: Boolean(r.commercial_use_allowed),
      externalId: String(r.external_id),
      medicationName: String(r.medication_name),
      rawPayload: (r.raw_payload as Record<string, unknown>) ?? {},
      collectedAt: toIso(r.collected_at as Date | string),
    }));
  }

  async saveNormalizedMeds(meds: StagingNormalizedMedRecord[]): Promise<void> {
    if (meds.length === 0) return;
    const batchId = meds[0].batchId;
    await this.pool.query(
      'DELETE FROM import_staging_normalized_meds WHERE batch_id = $1',
      [batchId],
    );
    for (const med of meds) {
      await this.pool.query(
        `INSERT INTO import_staging_normalized_meds
          (id, batch_id, raw_name, canonical_name, active_ingredient, rxcui, anvisa_registration, normalization_status)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
        [
          med.id,
          med.batchId,
          med.rawName,
          med.canonicalName,
          med.activeIngredient,
          med.rxcui,
          med.anvisaRegistration,
          med.normalizationStatus,
        ],
      );
    }
  }

  async listNormalizedMeds(
    batchId: string,
  ): Promise<StagingNormalizedMedRecord[]> {
    const result = await this.pool.query(
      `SELECT n.*, m.id AS catalog_medication_id
       FROM import_staging_normalized_meds n
       LEFT JOIN medications m
         ON (n.rxcui IS NOT NULL AND m.rxcui = n.rxcui)
         OR LOWER(m.canonical_name) = LOWER(n.canonical_name)
       WHERE n.batch_id = $1`,
      [batchId],
    );
    return result.rows.map((r) => ({
      id: String(r.id),
      batchId: String(r.batch_id),
      rawName: String(r.raw_name),
      canonicalName: String(r.canonical_name),
      activeIngredient: String(r.active_ingredient),
      rxcui: r.rxcui ? String(r.rxcui) : null,
      anvisaRegistration: r.anvisa_registration
        ? String(r.anvisa_registration)
        : null,
      normalizationStatus: r.normalization_status as
        | 'normalizado'
        | 'parcial'
        | 'nao_normalizado',
      catalogMedicationId: r.catalog_medication_id
        ? Number(r.catalog_medication_id)
        : null,
    }));
  }

  async saveCandidatePairs(pairs: StagingCandidatePairRecord[]): Promise<void> {
    if (pairs.length === 0) return;
    const batchId = pairs[0].batchId;
    await this.pool.query(
      'DELETE FROM import_staging_candidate_pairs WHERE batch_id = $1',
      [batchId],
    );
    for (const p of pairs) {
      await this.pool.query(
        `INSERT INTO import_staging_candidate_pairs
          (id, batch_id, medication_a_id, medication_b_id, medication_a_rxcui, medication_b_rxcui,
           medication_a_name, medication_b_name, severity, summary, informative_note,
           source_key, source_license, commercial_use_allowed, evidence_excerpt,
           validation_status, validation_errors, change_type, requires_human_review)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17::jsonb, $18, $19)`,
        [
          p.id,
          p.batchId,
          p.medicationAId,
          p.medicationBId,
          p.medicationARxcui,
          p.medicationBRxcui,
          p.medicationAName,
          p.medicationBName,
          p.severity,
          p.summary,
          p.informativeNote,
          p.sourceKey,
          p.sourceLicense,
          p.commercialUseAllowed,
          p.evidenceExcerpt,
          p.validationStatus,
          JSON.stringify(p.validationErrors),
          p.changeType,
          p.requiresHumanReview,
        ],
      );
    }
  }

  async updateCandidatePairs(pairs: StagingCandidatePairRecord[]): Promise<void> {
    for (const p of pairs) {
      await this.pool.query(
        `UPDATE import_staging_candidate_pairs
         SET validation_status = $2,
             validation_errors = $3::jsonb,
             change_type = $4,
             requires_human_review = $5
         WHERE id = $1`,
        [
          p.id,
          p.validationStatus,
          JSON.stringify(p.validationErrors),
          p.changeType,
          p.requiresHumanReview,
        ],
      );
    }
  }

  async listCandidatePairs(
    batchId: string,
  ): Promise<StagingCandidatePairRecord[]> {
    const result = await this.pool.query(
      'SELECT * FROM import_staging_candidate_pairs WHERE batch_id = $1 ORDER BY created_at ASC',
      [batchId],
    );
    return result.rows.map((r) => ({
      id: String(r.id),
      batchId: String(r.batch_id),
      medicationAId: r.medication_a_id ? Number(r.medication_a_id) : null,
      medicationBId: r.medication_b_id ? Number(r.medication_b_id) : null,
      medicationARxcui: r.medication_a_rxcui ? String(r.medication_a_rxcui) : null,
      medicationBRxcui: r.medication_b_rxcui ? String(r.medication_b_rxcui) : null,
      medicationAName: String(r.medication_a_name),
      medicationBName: String(r.medication_b_name),
      severity: r.severity as Severity,
      summary: String(r.summary),
      informativeNote: String(r.informative_note),
      sourceKey: r.source_key as StagingSourceKey,
      sourceLicense: String(r.source_license),
      commercialUseAllowed: Boolean(r.commercial_use_allowed),
      evidenceExcerpt: String(r.evidence_excerpt),
      validationStatus: r.validation_status as ValidationStatus,
      validationErrors: Array.isArray(r.validation_errors)
        ? r.validation_errors.map(String)
        : [],
      changeType: r.change_type as CandidateChangeType,
      requiresHumanReview: Boolean(r.requires_human_review),
    }));
  }

  async saveSafetyRuleCandidates(
    rules: StagingSafetyRuleRecord[],
  ): Promise<void> {
    if (rules.length === 0) return;
    const batchId = rules[0].batchId;
    await this.pool.query(
      'DELETE FROM import_staging_safety_rules WHERE batch_id = $1',
      [batchId],
    );
    for (const r of rules) {
      await this.pool.query(
        `INSERT INTO import_staging_safety_rules
          (id, batch_id, medication_id, medication_rxcui, medication_anvisa, medication_name,
           rule_type, severity, min_age, max_age, match_value, summary, informative_note,
           source_key, source_name, source_license, commercial_use_allowed,
           document_reference, evidence_excerpt, base_version,
           validation_status, validation_errors, requires_human_review)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, $19, $20, $21, $22::jsonb, $23)`,
        [
          r.id,
          r.batchId,
          r.medicationId,
          r.medicationRxcui,
          r.medicationAnvisa,
          r.medicationName,
          r.ruleType,
          r.severity,
          r.minAge,
          r.maxAge,
          r.matchValue,
          r.summary,
          r.informativeNote,
          r.sourceKey,
          r.sourceName,
          r.sourceLicense,
          r.commercialUseAllowed,
          r.documentReference,
          r.evidenceExcerpt,
          r.baseVersion,
          r.validationStatus,
          JSON.stringify(r.validationErrors),
          r.requiresHumanReview,
        ],
      );
    }
  }

  async updateSafetyRuleCandidates(
    rules: StagingSafetyRuleRecord[],
  ): Promise<void> {
    for (const r of rules) {
      await this.pool.query(
        `UPDATE import_staging_safety_rules
         SET validation_status = $2,
             validation_errors = $3::jsonb,
             requires_human_review = $4
         WHERE id = $1`,
        [
          r.id,
          r.validationStatus,
          JSON.stringify(r.validationErrors),
          r.requiresHumanReview,
        ],
      );
    }
  }

  async listSafetyRuleCandidates(
    batchId: string,
  ): Promise<StagingSafetyRuleRecord[]> {
    const result = await this.pool.query(
      'SELECT * FROM import_staging_safety_rules WHERE batch_id = $1 ORDER BY rule_type ASC, medication_name ASC',
      [batchId],
    );
    return result.rows.map((r) => ({
      id: String(r.id),
      batchId: String(r.batch_id),
      medicationId: r.medication_id ? Number(r.medication_id) : null,
      medicationRxcui: r.medication_rxcui ? String(r.medication_rxcui) : null,
      medicationAnvisa: r.medication_anvisa ? String(r.medication_anvisa) : null,
      medicationName: String(r.medication_name),
      ruleType: r.rule_type as SpecialAttentionRuleType,
      severity: r.severity as Severity,
      minAge: r.min_age !== null && r.min_age !== undefined ? Number(r.min_age) : null,
      maxAge: r.max_age !== null && r.max_age !== undefined ? Number(r.max_age) : null,
      matchValue: r.match_value ? String(r.match_value) : null,
      summary: String(r.summary),
      informativeNote: String(r.informative_note),
      sourceKey: r.source_key as StagingSourceKey,
      sourceName: String(r.source_name),
      sourceLicense: String(r.source_license),
      commercialUseAllowed: Boolean(r.commercial_use_allowed),
      documentReference: String(r.document_reference),
      evidenceExcerpt: String(r.evidence_excerpt),
      baseVersion: String(r.base_version),
      validationStatus: r.validation_status as ValidationStatus,
      validationErrors: Array.isArray(r.validation_errors)
        ? r.validation_errors.map(String)
        : [],
      requiresHumanReview: Boolean(r.requires_human_review),
    }));
  }

  private mapReview(r: Record<string, unknown>): SevereReviewQueueItem {
    return {
      id: Number(r.id),
      batchId: String(r.batch_id),
      interactionId: r.interaction_id ? Number(r.interaction_id) : null,
      candidateId: r.candidate_id ? String(r.candidate_id) : null,
      safetyRuleCandidateId: r.safety_rule_candidate_id
        ? String(r.safety_rule_candidate_id)
        : null,
      proposedAction: r.proposed_action as SevereReviewAction,
      proposedSeverity: r.proposed_severity
        ? (r.proposed_severity as Severity)
        : null,
      sourceBatch: String(r.source_batch),
      status: r.status as ReviewStatus,
      reviewedBy: r.reviewed_by ? String(r.reviewed_by) : null,
      reviewedAt: r.reviewed_at ? toIso(r.reviewed_at as Date | string) : null,
      reviewNotes: r.review_notes ? String(r.review_notes) : null,
      payload: (r.payload_json as Record<string, unknown>) ?? {},
      createdAt: toIso(r.created_at as Date | string),
    };
  }

  async enqueueSevereReview(input: {
    batchId: string;
    interactionId: number | null;
    candidateId: string | null;
    safetyRuleCandidateId?: string | null;
    proposedAction: SevereReviewAction;
    proposedSeverity: Severity | null;
    sourceBatch: string;
    payload: Record<string, unknown>;
  }): Promise<SevereReviewQueueItem> {
    const result = await this.pool.query(
      `INSERT INTO severe_alert_review_queue
        (batch_id, interaction_id, candidate_id, safety_rule_candidate_id, proposed_action, proposed_severity, source_batch, payload_json)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8::jsonb)
       RETURNING *`,
      [
        input.batchId,
        input.interactionId,
        input.candidateId,
        input.safetyRuleCandidateId ?? null,
        input.proposedAction,
        input.proposedSeverity,
        input.sourceBatch,
        JSON.stringify(input.payload),
      ],
    );
    return this.mapReview(result.rows[0]);
  }

  async listSevereReviewByBatch(
    batchId: string,
  ): Promise<SevereReviewQueueItem[]> {
    const result = await this.pool.query(
      'SELECT * FROM severe_alert_review_queue WHERE batch_id = $1 ORDER BY id ASC',
      [batchId],
    );
    return result.rows.map((r) => this.mapReview(r));
  }

  async updateSevereReviewDecision(input: {
    reviewId: number;
    status: 'aprovado' | 'rejeitado';
    reviewedBy: string;
    reviewedAt: string;
    reviewNotes: string;
  }): Promise<SevereReviewQueueItem | null> {
    const result = await this.pool.query(
      `UPDATE severe_alert_review_queue
       SET status = $2,
           reviewed_by = $3,
           reviewed_at = $4,
           review_notes = $5
       WHERE id = $1
       RETURNING *`,
      [
        input.reviewId,
        input.status,
        input.reviewedBy,
        input.reviewedAt,
        input.reviewNotes,
      ],
    );
    return result.rows[0] ? this.mapReview(result.rows[0]) : null;
  }

  async saveSnapshot(snapshot: KnowledgeBaseSnapshot): Promise<void> {
    await this.pool.query(
      `INSERT INTO knowledge_base_snapshots
        (version, batch_id, source_name, snapshot_json, published_by, published_at)
       VALUES ($1, $2, $3, $4::jsonb, $5, $6)
       ON CONFLICT (version) DO NOTHING`,
      [
        snapshot.version,
        snapshot.batchId,
        snapshot.sourceName,
        JSON.stringify(snapshot.interactions),
        snapshot.publishedBy,
        snapshot.publishedAt,
      ],
    );
  }

  async getSnapshot(version: string): Promise<KnowledgeBaseSnapshot | null> {
    const result = await this.pool.query(
      'SELECT * FROM knowledge_base_snapshots WHERE version = $1 LIMIT 1',
      [version],
    );
    if (!result.rows[0]) return null;
    const r = result.rows[0];
    return {
      version: String(r.version),
      batchId: r.batch_id ? String(r.batch_id) : null,
      sourceName: String(r.source_name),
      interactions: (r.snapshot_json as ProductionInteraction[]) ?? [],
      publishedBy: String(r.published_by),
      publishedAt: toIso(r.published_at as Date | string),
    };
  }

  async publishVersionedState(input: {
    batchId: string;
    sourceName: string;
    targetVersion: string;
    publishedBy: string;
    nextInteractions: Array<
      Omit<ProductionInteraction, 'id'> & { id?: number }
    >;
    notes: string;
  }): Promise<KnowledgeBaseSnapshot> {
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');

      for (const item of input.nextInteractions) {
        const low = Math.min(item.medicationAId, item.medicationBId);
        const high = Math.max(item.medicationAId, item.medicationBId);
        await client.query(
          `INSERT INTO drug_interactions
            (medication_a_id, medication_b_id, severity, summary, informative_note,
             source_name, base_version, is_active, human_reviewed_by, human_reviewed_at)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
           ON CONFLICT (medication_a_id, medication_b_id) DO UPDATE
           SET severity = EXCLUDED.severity,
               summary = EXCLUDED.summary,
               informative_note = EXCLUDED.informative_note,
               source_name = EXCLUDED.source_name,
               base_version = EXCLUDED.base_version,
               is_active = EXCLUDED.is_active,
               human_reviewed_by = EXCLUDED.human_reviewed_by,
               human_reviewed_at = EXCLUDED.human_reviewed_at,
               updated_at = NOW()`,
          [
            low,
            high,
            item.severity,
            item.summary,
            item.informativeNote,
            item.sourceName,
            item.baseVersion,
            item.isActive,
            item.humanReviewedBy,
            item.humanReviewedAt,
          ],
        );
      }

      await client.query(
        `UPDATE knowledge_base_versions
         SET is_active = FALSE
         WHERE source_name = $1 AND version <> $2`,
        [input.sourceName, input.targetVersion],
      );

      await client.query(
        `INSERT INTO knowledge_base_versions (source_name, version, is_active, notes)
         VALUES ($1, $2, TRUE, $3)
         ON CONFLICT (source_name, version) DO UPDATE
         SET is_active = TRUE, notes = EXCLUDED.notes, published_at = NOW()`,
        [input.sourceName, input.targetVersion, input.notes],
      );

      await client.query(
        `UPDATE import_staging_batches
         SET status = 'publicado', published_at = NOW()
         WHERE id = $1`,
        [input.batchId],
      );

      await client.query('COMMIT');
    } catch (err) {
      await client.query('ROLLBACK');
      throw err;
    } finally {
      client.release();
    }

    const active = await this.listActiveProductionInteractions();
    const snapshot: KnowledgeBaseSnapshot = {
      version: input.targetVersion,
      batchId: input.batchId,
      sourceName: input.sourceName,
      interactions: active,
      publishedBy: input.publishedBy,
      publishedAt: new Date().toISOString(),
    };
    await this.saveSnapshot(snapshot);
    return snapshot;
  }

  async restoreSnapshotState(input: {
    snapshot: KnowledgeBaseSnapshot;
    requestedBy: string;
    reason: string;
  }): Promise<void> {
    const client = await this.pool.connect();
    const now = new Date().toISOString();
    try {
      await client.query('BEGIN');

      // Desativa registros ativos atuais com auditoria humana (respeita trigger da Regra 5)
      await client.query(
        `UPDATE drug_interactions
         SET is_active = FALSE,
             human_reviewed_by = $1,
             human_reviewed_at = $2,
             updated_at = NOW()
         WHERE is_active = TRUE`,
        [input.requestedBy, now],
      );

      for (const item of input.snapshot.interactions) {
        const low = Math.min(item.medicationAId, item.medicationBId);
        const high = Math.max(item.medicationAId, item.medicationBId);
        await client.query(
          `INSERT INTO drug_interactions
            (medication_a_id, medication_b_id, severity, summary, informative_note,
             source_name, base_version, is_active, human_reviewed_by, human_reviewed_at)
           VALUES ($1, $2, $3, $4, $5, $6, $7, TRUE, $8, $9)
           ON CONFLICT (medication_a_id, medication_b_id) DO UPDATE
           SET severity = EXCLUDED.severity,
               summary = EXCLUDED.summary,
               informative_note = EXCLUDED.informative_note,
               source_name = EXCLUDED.source_name,
               base_version = EXCLUDED.base_version,
               is_active = TRUE,
               human_reviewed_by = EXCLUDED.human_reviewed_by,
               human_reviewed_at = EXCLUDED.human_reviewed_at,
               updated_at = NOW()`,
          [
            low,
            high,
            item.severity,
            item.summary,
            item.informativeNote,
            item.sourceName,
            item.baseVersion,
            item.humanReviewedBy ?? input.requestedBy,
            item.humanReviewedAt ?? now,
          ],
        );
      }

      await client.query(
        'UPDATE knowledge_base_versions SET is_active = FALSE WHERE source_name = $1',
        [input.snapshot.sourceName],
      );
      await client.query(
        `UPDATE knowledge_base_versions
         SET is_active = TRUE, notes = COALESCE(notes, '') || $3
         WHERE source_name = $1 AND version = $2`,
        [
          input.snapshot.sourceName,
          input.snapshot.version,
          ` | Rollback por ${input.requestedBy}: ${input.reason}`,
        ],
      );

      await client.query('COMMIT');
    } catch (err) {
      await client.query('ROLLBACK');
      throw err;
    } finally {
      client.release();
    }
  }
}
