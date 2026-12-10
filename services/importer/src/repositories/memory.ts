import type {
  BatchStatus,
  CatalogMedication,
  ImporterRepository,
  KnowledgeBaseSnapshot,
  ProductionInteraction,
  SevereReviewAction,
  SevereReviewQueueItem,
  Severity,
  StagingBatchRecord,
  StagingCandidatePairRecord,
  StagingDocumentRecord,
  StagingNormalizedMedRecord,
  StagingSafetyRuleRecord,
} from '../pipeline/types.js';

export class InMemoryImporterRepository implements ImporterRepository {
  readonly medications = new Map<number, CatalogMedication>();
  readonly productionInteractions = new Map<string, ProductionInteraction>();
  readonly batches = new Map<string, StagingBatchRecord>();
  readonly stagingDocuments = new Map<string, StagingDocumentRecord[]>();
  readonly normalizedMeds = new Map<string, StagingNormalizedMedRecord[]>();
  readonly candidatePairs = new Map<string, StagingCandidatePairRecord[]>();
  readonly safetyRuleCandidates = new Map<string, StagingSafetyRuleRecord[]>();
  readonly reviewQueue = new Map<number, SevereReviewQueueItem>();
  readonly snapshots = new Map<string, KnowledgeBaseSnapshot>();
  readonly versions: Array<{
    sourceName: string;
    version: string;
    isActive: boolean;
    notes: string;
  }> = [];

  private nextInteractionId = 100;
  private nextReviewId = 1;

  constructor(options?: {
    medications?: CatalogMedication[];
    productionInteractions?: ProductionInteraction[];
    initialVersion?: { sourceName: string; version: string };
  }) {
    for (const med of options?.medications ?? []) {
      this.medications.set(med.id, { ...med, synonyms: [...med.synonyms] });
    }
    for (const inter of options?.productionInteractions ?? []) {
      this.productionInteractions.set(
        this.pairKey(inter.medicationAId, inter.medicationBId),
        { ...inter },
      );
      if (inter.id >= this.nextInteractionId) {
        this.nextInteractionId = inter.id + 1;
      }
    }
    if (options?.initialVersion) {
      this.versions.push({
        sourceName: options.initialVersion.sourceName,
        version: options.initialVersion.version,
        isActive: true,
        notes: 'Versao inicial',
      });
    }
  }

  private pairKey(a: number, b: number): string {
    return `${Math.min(a, b)}:${Math.max(a, b)}`;
  }

  async listMedications(): Promise<CatalogMedication[]> {
    return Array.from(this.medications.values()).map((m) => ({
      ...m,
      synonyms: [...m.synonyms],
    }));
  }

  async upsertCatalogMedication(input: {
    canonicalName: string;
    activeIngredient: string;
    synonyms: string[];
    rxcui: string | null;
    anvisaRegistration: string | null;
  }): Promise<CatalogMedication> {
    const existing = Array.from(this.medications.values()).find(
      (m) =>
        m.canonicalName.toLowerCase() === input.canonicalName.toLowerCase() ||
        (input.rxcui !== null && m.rxcui === input.rxcui),
    );
    if (existing) {
      existing.rxcui = input.rxcui ?? existing.rxcui;
      existing.anvisaRegistration =
        input.anvisaRegistration ?? existing.anvisaRegistration;
      existing.synonyms = Array.from(
        new Set([...existing.synonyms, ...input.synonyms]),
      );
      return { ...existing, synonyms: [...existing.synonyms] };
    }
    const nextId =
      Array.from(this.medications.keys()).reduce((max, id) => Math.max(max, id), 0) +
      1;
    const created: CatalogMedication = {
      id: nextId,
      canonicalName: input.canonicalName,
      activeIngredient: input.activeIngredient,
      synonyms: [...input.synonyms],
      rxcui: input.rxcui,
      anvisaRegistration: input.anvisaRegistration,
    };
    this.medications.set(nextId, created);
    return { ...created, synonyms: [...created.synonyms] };
  }

  async updateMedicationIdentifiers(
    medicationId: number,
    rxcui: string | null,
    anvisaRegistration: string | null,
  ): Promise<void> {
    const med = this.medications.get(medicationId);
    if (!med) return;
    if (rxcui) med.rxcui = rxcui;
    if (anvisaRegistration) med.anvisaRegistration = anvisaRegistration;
  }

  async listActiveProductionInteractions(): Promise<ProductionInteraction[]> {
    return Array.from(this.productionInteractions.values())
      .filter((i) => i.isActive)
      .map((i) => ({ ...i }));
  }

  async getActiveKnowledgeBaseVersion(): Promise<{
    sourceName: string;
    version: string;
  } | null> {
    const active = this.versions.find((v) => v.isActive);
    return active
      ? { sourceName: active.sourceName, version: active.version }
      : null;
  }

  async createStagingBatch(input: {
    id: string;
    targetVersion: string;
    sourceName: string;
    scheduledTrigger: string;
  }): Promise<StagingBatchRecord> {
    const record: StagingBatchRecord = {
      id: input.id,
      targetVersion: input.targetVersion,
      sourceName: input.sourceName,
      status: 'coletado',
      scheduledTrigger: input.scheduledTrigger,
      stats: {},
      createdAt: new Date().toISOString(),
      publishedAt: null,
      rolledBackAt: null,
    };
    this.batches.set(record.id, record);
    return { ...record };
  }

  async getStagingBatch(batchId: string): Promise<StagingBatchRecord | null> {
    const found = this.batches.get(batchId);
    return found ? { ...found, stats: { ...found.stats } } : null;
  }

  async updateStagingBatchStatus(
    batchId: string,
    status: BatchStatus,
    stats?: Record<string, number>,
  ): Promise<StagingBatchRecord> {
    const found = this.batches.get(batchId);
    if (!found) {
      throw new Error(`Lote de staging nao encontrado: ${batchId}`);
    }
    found.status = status;
    if (stats) {
      found.stats = { ...found.stats, ...stats };
    }
    if (status === 'publicado') {
      found.publishedAt = new Date().toISOString();
    }
    if (status === 'revertido') {
      found.rolledBackAt = new Date().toISOString();
    }
    return { ...found, stats: { ...found.stats } };
  }

  async saveStagingDocuments(docs: StagingDocumentRecord[]): Promise<void> {
    for (const doc of docs) {
      const list = this.stagingDocuments.get(doc.batchId) ?? [];
      list.push({ ...doc });
      this.stagingDocuments.set(doc.batchId, list);
    }
  }

  async listStagingDocuments(batchId: string): Promise<StagingDocumentRecord[]> {
    return (this.stagingDocuments.get(batchId) ?? []).map((d) => ({ ...d }));
  }

  async saveNormalizedMeds(meds: StagingNormalizedMedRecord[]): Promise<void> {
    if (meds.length === 0) return;
    const batchId = meds[0].batchId;
    this.normalizedMeds.set(
      batchId,
      meds.map((m) => ({ ...m })),
    );
  }

  async listNormalizedMeds(
    batchId: string,
  ): Promise<StagingNormalizedMedRecord[]> {
    return (this.normalizedMeds.get(batchId) ?? []).map((m) => ({ ...m }));
  }

  async saveCandidatePairs(pairs: StagingCandidatePairRecord[]): Promise<void> {
    if (pairs.length === 0) return;
    const batchId = pairs[0].batchId;
    this.candidatePairs.set(
      batchId,
      pairs.map((p) => ({ ...p, validationErrors: [...p.validationErrors] })),
    );
  }

  async updateCandidatePairs(pairs: StagingCandidatePairRecord[]): Promise<void> {
    await this.saveCandidatePairs(pairs);
  }

  async listCandidatePairs(
    batchId: string,
  ): Promise<StagingCandidatePairRecord[]> {
    return (this.candidatePairs.get(batchId) ?? []).map((p) => ({
      ...p,
      validationErrors: [...p.validationErrors],
    }));
  }

  async saveSafetyRuleCandidates(
    rules: StagingSafetyRuleRecord[],
  ): Promise<void> {
    if (rules.length === 0) return;
    const batchId = rules[0].batchId;
    this.safetyRuleCandidates.set(
      batchId,
      rules.map((r) => ({ ...r, validationErrors: [...r.validationErrors] })),
    );
  }

  async updateSafetyRuleCandidates(
    rules: StagingSafetyRuleRecord[],
  ): Promise<void> {
    await this.saveSafetyRuleCandidates(rules);
  }

  async listSafetyRuleCandidates(
    batchId: string,
  ): Promise<StagingSafetyRuleRecord[]> {
    return (this.safetyRuleCandidates.get(batchId) ?? []).map((r) => ({
      ...r,
      validationErrors: [...r.validationErrors],
    }));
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
    const id = this.nextReviewId++;
    const item: SevereReviewQueueItem = {
      id,
      batchId: input.batchId,
      interactionId: input.interactionId,
      candidateId: input.candidateId,
      safetyRuleCandidateId: input.safetyRuleCandidateId ?? null,
      proposedAction: input.proposedAction,
      proposedSeverity: input.proposedSeverity,
      sourceBatch: input.sourceBatch,
      status: 'pendente',
      reviewedBy: null,
      reviewedAt: null,
      reviewNotes: null,
      payload: { ...input.payload },
      createdAt: new Date().toISOString(),
    };
    this.reviewQueue.set(id, item);
    return { ...item };
  }

  async listSevereReviewByBatch(
    batchId: string,
  ): Promise<SevereReviewQueueItem[]> {
    return Array.from(this.reviewQueue.values())
      .filter((r) => r.batchId === batchId)
      .sort((a, b) => a.id - b.id)
      .map((r) => ({ ...r, payload: { ...r.payload } }));
  }

  async updateSevereReviewDecision(input: {
    reviewId: number;
    status: 'aprovado' | 'rejeitado';
    reviewedBy: string;
    reviewedAt: string;
    reviewNotes: string;
  }): Promise<SevereReviewQueueItem | null> {
    const found = this.reviewQueue.get(input.reviewId);
    if (!found) return null;
    found.status = input.status;
    found.reviewedBy = input.reviewedBy;
    found.reviewedAt = input.reviewedAt;
    found.reviewNotes = input.reviewNotes;
    return { ...found, payload: { ...found.payload } };
  }

  async saveSnapshot(snapshot: KnowledgeBaseSnapshot): Promise<void> {
    this.snapshots.set(snapshot.version, {
      ...snapshot,
      interactions: snapshot.interactions.map((i) => ({ ...i })),
    });
  }

  async getSnapshot(version: string): Promise<KnowledgeBaseSnapshot | null> {
    const found = this.snapshots.get(version);
    if (!found) return null;
    return {
      ...found,
      interactions: found.interactions.map((i) => ({ ...i })),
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
    // Regra 5 (guard em nivel de persistencia): impedir remocao de grave sem revisao humana
    const nextKeys = new Set(
      input.nextInteractions
        .filter((i) => i.isActive)
        .map((i) => this.pairKey(i.medicationAId, i.medicationBId)),
    );

    for (const [key, existing] of this.productionInteractions.entries()) {
      if (existing.isActive && existing.severity === 'grave') {
        const replacement = input.nextInteractions.find(
          (i) => this.pairKey(i.medicationAId, i.medicationBId) === key,
        );
        const removedOrDowngraded =
          !nextKeys.has(key) ||
          !replacement ||
          !replacement.isActive ||
          replacement.severity !== 'grave';
        if (
          removedOrDowngraded &&
          (!replacement?.humanReviewedBy || !replacement?.humanReviewedAt)
        ) {
          throw new Error(
            'Regra 5: bloqueada remocao ou rebaixamento de alerta grave sem revisao humana.',
          );
        }
      }
    }

    this.productionInteractions.clear();
    const persisted: ProductionInteraction[] = [];
    for (const item of input.nextInteractions) {
      const id = item.id ?? this.nextInteractionId++;
      const record: ProductionInteraction = {
        ...item,
        id,
      };
      this.productionInteractions.set(
        this.pairKey(record.medicationAId, record.medicationBId),
        record,
      );
      persisted.push({ ...record });
    }

    for (const v of this.versions) {
      v.isActive = false;
    }
    this.versions.push({
      sourceName: input.sourceName,
      version: input.targetVersion,
      isActive: true,
      notes: input.notes,
    });

    const snapshot: KnowledgeBaseSnapshot = {
      version: input.targetVersion,
      batchId: input.batchId,
      sourceName: input.sourceName,
      interactions: persisted.filter((i) => i.isActive),
      publishedBy: input.publishedBy,
      publishedAt: new Date().toISOString(),
    };
    await this.saveSnapshot(snapshot);
    await this.updateStagingBatchStatus(input.batchId, 'publicado');
    return snapshot;
  }

  async restoreSnapshotState(input: {
    snapshot: KnowledgeBaseSnapshot;
    requestedBy: string;
    reason: string;
  }): Promise<void> {
    const now = new Date().toISOString();
    // Marca interacoes ativas atuais como inativas com auditoria humana de rollback (Regra 5)
    for (const existing of this.productionInteractions.values()) {
      existing.isActive = false;
      existing.humanReviewedBy = input.requestedBy;
      existing.humanReviewedAt = now;
    }

    this.productionInteractions.clear();
    for (const item of input.snapshot.interactions) {
      this.productionInteractions.set(
        this.pairKey(item.medicationAId, item.medicationBId),
        { ...item, isActive: true },
      );
    }

    for (const v of this.versions) {
      v.isActive = v.version === input.snapshot.version;
    }
    if (!this.versions.some((v) => v.version === input.snapshot.version)) {
      this.versions.push({
        sourceName: input.snapshot.sourceName,
        version: input.snapshot.version,
        isActive: true,
        notes: `Rollback para ${input.snapshot.version} por ${input.requestedBy}: ${input.reason}`,
      });
    }
  }
}
