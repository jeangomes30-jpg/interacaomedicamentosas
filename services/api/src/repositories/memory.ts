import type { PlanCode } from '../domain/plans.js';
import type {
  StructuredDrugInteraction,
  StructuredSafetyRule,
} from '../engine/types.js';
import type {
  ApiRepository,
  BillingChannel,
  BillingEventRecord,
  CreateMedicationListItemInput,
  EncryptedHealthProfileRecord,
  EncryptedMedicationListItemRecord,
  EncryptedMedicationListRecord,
  LgpdConsentRecord,
  MedicationRecord,
  SubscriptionRecord,
  SubscriptionStatus,
  UserRecord,
} from './types.js';

/** Seeds ficticios identicos a migration 003_seed_fictitious_medications.sql (Regra 6). */
export const FICTITIOUS_MEDICATION_SEEDS: MedicationRecord[] = [
  {
    id: 1,
    canonicalName: 'MedAlfa 500mg',
    activeIngredient: 'Alfamida Ficticia',
    synonyms: ['Alfacaps', 'Alfa-500'],
  },
  {
    id: 2,
    canonicalName: 'MedBeta 20mg',
    activeIngredient: 'Betazol Ficticio',
    synonyms: ['Betacor', 'Beta-20'],
  },
  {
    id: 3,
    canonicalName: 'MedGama 100mg',
    activeIngredient: 'Gamaprila Ficticia',
    synonyms: ['Gamapress', 'Gama-100'],
  },
  {
    id: 4,
    canonicalName: 'MedDelta 50mg',
    activeIngredient: 'Deltastatina Ficticia',
    synonyms: ['Deltalip', 'Delta-50'],
  },
  {
    id: 5,
    canonicalName: 'MedEpsilon 250mg',
    activeIngredient: 'Epsilonina Ficticia',
    synonyms: ['Epsi', 'Epsi-250'],
  },
  {
    id: 6,
    canonicalName: 'MedZeta 10mg',
    activeIngredient: 'Zetamida Ficticia',
    synonyms: ['Zetaplus', 'Zeta-10'],
  },
  {
    id: 7,
    canonicalName: 'MedEta 75mg',
    activeIngredient: 'Etacina Ficticia',
    synonyms: ['Etacard', 'Eta-75'],
  },
  {
    id: 8,
    canonicalName: 'MedTeta 40mg',
    activeIngredient: 'Tetaprazol Ficticio',
    synonyms: ['Tetagast', 'Teta-40'],
  },
  {
    id: 9,
    canonicalName: 'MedIota 300mg',
    activeIngredient: 'Iotabufeno Ficticio',
    synonyms: ['Iotador', 'Iota-300'],
  },
  {
    id: 10,
    canonicalName: 'MedKapa 5mg',
    activeIngredient: 'Kapavarina Ficticia',
    synonyms: ['Kapacoag', 'Kapa-5'],
  },
];

/** Seeds ficticios identicos a migration 004_interactions_and_safety_rules.sql (Regra 6). */
export const FICTITIOUS_INTERACTION_SEEDS: StructuredDrugInteraction[] = [
  {
    id: 1,
    medicationAId: 1, // MedAlfa 500mg
    medicationBId: 10, // MedKapa 5mg
    severity: 'grave',
    summary:
      'Alerta ficticio grave: possivel potencializacao relevante entre MedAlfa 500mg e MedKapa 5mg.',
    informativeNote:
      'Informacao educativa ficticia. Converse com um medico ou farmaceutico para avaliar a combinacao; nao interrompa ou ajuste medicamentos por conta propria.',
    sourceName: 'Base Propria InteracaoMed',
    baseVersion: '0.3.0-motor-ficticio',
    isActive: true,
  },
  {
    id: 2,
    medicationAId: 9, // MedIota 300mg
    medicationBId: 10, // MedKapa 5mg
    severity: 'grave',
    summary:
      'Alerta ficticio grave: possivel risco aumentado de sangramento ficticio na combinacao de MedIota 300mg com MedKapa 5mg.',
    informativeNote:
      'Informacao educativa ficticia. Procure orientacao medica ou farmaceutica para avaliacao segura.',
    sourceName: 'Base Propria InteracaoMed',
    baseVersion: '0.3.0-motor-ficticio',
    isActive: true,
  },
  {
    id: 3,
    medicationAId: 2, // MedBeta 20mg
    medicationBId: 3, // MedGama 100mg
    severity: 'moderada',
    summary:
      'Alerta ficticio moderado: possivel efeito aditivo na pressao arterial ficticia entre MedBeta 20mg e MedGama 100mg.',
    informativeNote:
      'Informacao educativa ficticia. Recomenda-se acompanhamento profissional conforme orientacao medica.',
    sourceName: 'Base Propria InteracaoMed',
    baseVersion: '0.3.0-motor-ficticio',
    isActive: true,
  },
  {
    id: 4,
    medicationAId: 4, // MedDelta 50mg
    medicationBId: 8, // MedTeta 40mg
    severity: 'moderada',
    summary:
      'Alerta ficticio moderado: possivel alteracao na absorcao ficticia entre MedDelta 50mg e MedTeta 40mg.',
    informativeNote:
      'Informacao educativa ficticia. Consulte um profissional de saude para orientacoes sobre horarios e acompanhamento.',
    sourceName: 'Base Propria InteracaoMed',
    baseVersion: '0.3.0-motor-ficticio',
    isActive: true,
  },
  {
    id: 5,
    medicationAId: 5, // MedEpsilon 250mg
    medicationBId: 6, // MedZeta 10mg
    severity: 'leve',
    summary:
      'Alerta ficticio leve: possivel desconforto leve reportado em dados ficticios entre MedEpsilon 250mg e MedZeta 10mg.',
    informativeNote:
      'Informacao educativa ficticia. Caso perceba sintomas incomuns, converse com um profissional de saude.',
    sourceName: 'Base Propria InteracaoMed',
    baseVersion: '0.3.0-motor-ficticio',
    isActive: true,
  },
];

export const FICTITIOUS_SAFETY_RULE_SEEDS: StructuredSafetyRule[] = [
  {
    id: 1,
    medicationId: 1, // MedAlfa 500mg
    ruleType: 'alergia',
    severity: 'grave',
    minAge: null,
    maxAge: null,
    matchValue: 'sulfamida ficticia',
    summary:
      'Alerta ficticio de alergia: MedAlfa 500mg pertence a classe ficticia associada a sulfamida ficticia.',
    informativeNote:
      'Informacao educativa ficticia. Informe suas alergias ao medico ou farmaceutico antes de utilizar este medicamento.',
    sourceName: 'Base Propria InteracaoMed',
    baseVersion: '0.3.0-motor-ficticio',
    isActive: true,
  },
  {
    id: 2,
    medicationId: 2, // MedBeta 20mg
    ruleType: 'idade',
    severity: 'grave',
    minAge: null,
    maxAge: 12,
    matchValue: null,
    summary:
      'Alerta ficticio de idade: restricao etaria ficticia registrada para MedBeta 20mg em menores de 13 anos.',
    informativeNote:
      'Informacao educativa ficticia. Consulte um pediatra ou medico responsavel para avaliacao adequada.',
    sourceName: 'Base Propria InteracaoMed',
    baseVersion: '0.3.0-motor-ficticio',
    isActive: true,
  },
  {
    id: 3,
    medicationId: 9, // MedIota 300mg
    ruleType: 'idade',
    severity: 'moderada',
    minAge: 65,
    maxAge: null,
    matchValue: null,
    summary:
      'Alerta ficticio de idade: atencao adicional registrada para MedIota 300mg em pessoas com 65 anos ou mais.',
    informativeNote:
      'Informacao educativa ficticia. Converse com um profissional de saude sobre acompanhamento adequado.',
    sourceName: 'Base Propria InteracaoMed',
    baseVersion: '0.3.0-motor-ficticio',
    isActive: true,
  },
  {
    id: 4,
    medicationId: 4, // MedDelta 50mg
    ruleType: 'gestacao',
    severity: 'grave',
    minAge: null,
    maxAge: null,
    matchValue: 'gestante',
    summary:
      'Alerta ficticio de gestacao: MedDelta 50mg possui alerta grave registrado na base ficticia durante a gestacao.',
    informativeNote:
      'Informacao educativa ficticia. Procure orientacao medica obstetrica antes de qualquer decisao.',
    sourceName: 'Base Propria InteracaoMed',
    baseVersion: '0.3.0-motor-ficticio',
    isActive: true,
  },
  {
    id: 5,
    medicationId: 6, // MedZeta 10mg
    ruleType: 'gestacao',
    severity: 'moderada',
    minAge: null,
    maxAge: null,
    matchValue: 'ambos',
    summary:
      'Alerta ficticio de gestacao/lactacao: MedZeta 10mg requer avaliacao profissional durante gestacao ou lactacao.',
    informativeNote:
      'Informacao educativa ficticia. Converse com um medico ou farmaceutico.',
    sourceName: 'Base Propria InteracaoMed',
    baseVersion: '0.3.0-motor-ficticio',
    isActive: true,
  },
  {
    id: 6,
    medicationId: 3, // MedGama 100mg
    ruleType: 'rim',
    severity: 'grave',
    minAge: null,
    maxAge: null,
    matchValue: 'renal',
    summary:
      'Alerta ficticio renal: MedGama 100mg possui alerta registrado para perfis com condicao renal declarada.',
    informativeNote:
      'Informacao educativa ficticia. Converse com seu medico para avaliar a funcao renal e o acompanhamento necessario.',
    sourceName: 'Base Propria InteracaoMed',
    baseVersion: '0.3.0-motor-ficticio',
    isActive: true,
  },
  {
    id: 7,
    medicationId: 4, // MedDelta 50mg
    ruleType: 'figado',
    severity: 'moderada',
    minAge: null,
    maxAge: null,
    matchValue: 'hepatica',
    summary:
      'Alerta ficticio hepatico: MedDelta 50mg possui alerta registrado para perfis com condicao hepatica declarada.',
    informativeNote:
      'Informacao educativa ficticia. Converse com seu medico para avaliacao hepatica adequada.',
    sourceName: 'Base Propria InteracaoMed',
    baseVersion: '0.3.0-motor-ficticio',
    isActive: true,
  },
];

export class InMemoryApiRepository implements ApiRepository {
  readonly users = new Map<string, UserRecord>();
  readonly consents: LgpdConsentRecord[] = [];
  readonly profiles = new Map<string, EncryptedHealthProfileRecord>();
  readonly medications = new Map<number, MedicationRecord>();
  readonly interactions: StructuredDrugInteraction[] = [];
  readonly safetyRules: StructuredSafetyRule[] = [];
  readonly medicationLists = new Map<string, EncryptedMedicationListRecord>();
  readonly subscriptions = new Map<string, SubscriptionRecord>();
  readonly billingEvents = new Map<string, BillingEventRecord>();

  constructor(
    seedMedications: MedicationRecord[] = FICTITIOUS_MEDICATION_SEEDS,
    seedInteractions: StructuredDrugInteraction[] = FICTITIOUS_INTERACTION_SEEDS,
    seedSafetyRules: StructuredSafetyRule[] = FICTITIOUS_SAFETY_RULE_SEEDS,
  ) {
    for (const med of seedMedications) {
      this.medications.set(med.id, { ...med, synonyms: [...med.synonyms] });
    }
    this.interactions.push(...seedInteractions.map((i) => ({ ...i })));
    this.safetyRules.push(...seedSafetyRules.map((r) => ({ ...r })));
  }

  async createUser(input: {
    id: string;
    nome: string;
    email: string;
    senhaHash: string;
    plano: PlanCode;
  }): Promise<UserRecord> {
    for (const existing of this.users.values()) {
      if (existing.email === input.email) {
        const err = new Error('duplicate key value violates unique constraint');
        (err as { code?: string }).code = '23505';
        throw err;
      }
    }
    const now = new Date().toISOString();
    const record: UserRecord = {
      id: input.id,
      nome: input.nome,
      email: input.email,
      senhaHash: input.senhaHash,
      plano: input.plano,
      createdAt: now,
      updatedAt: now,
    };
    this.users.set(record.id, record);
    return { ...record };
  }

  async findUserByEmail(email: string): Promise<UserRecord | null> {
    for (const user of this.users.values()) {
      if (user.email === email) return { ...user };
    }
    return null;
  }

  async findUserById(id: string): Promise<UserRecord | null> {
    const found = this.users.get(id);
    return found ? { ...found } : null;
  }

  async updateUserPlan(userId: string, plano: PlanCode): Promise<UserRecord | null> {
    const found = this.users.get(userId);
    if (!found) return null;
    found.plano = plano;
    found.updatedAt = new Date().toISOString();
    return { ...found };
  }

  async createLgpdConsent(input: {
    id: string;
    userId: string;
    termoVersao: string;
    finalidade: string;
    aceito: boolean;
    aceitoEm: string;
    revogadoEm: string | null;
    ipHash: string | null;
    userAgent: string | null;
  }): Promise<LgpdConsentRecord> {
    const record: LgpdConsentRecord = {
      ...input,
      createdAt: new Date().toISOString(),
    };
    this.consents.push(record);
    return { ...record };
  }

  async listLgpdConsentsByUser(userId: string): Promise<LgpdConsentRecord[]> {
    return this.consents
      .filter((c) => c.userId === userId)
      .sort((a, b) => b.aceitoEm.localeCompare(a.aceitoEm))
      .map((c) => ({ ...c }));
  }

  async getLatestLgpdConsentByUser(
    userId: string,
  ): Promise<LgpdConsentRecord | null> {
    const list = await this.listLgpdConsentsByUser(userId);
    return list[0] ?? null;
  }

  async countHealthProfilesByUser(userId: string): Promise<number> {
    let count = 0;
    for (const profile of this.profiles.values()) {
      if (profile.userId === userId) count += 1;
    }
    return count;
  }

  async listHealthProfilesByUser(
    userId: string,
  ): Promise<EncryptedHealthProfileRecord[]> {
    return Array.from(this.profiles.values())
      .filter((p) => p.userId === userId)
      .sort((a, b) => a.createdAt.localeCompare(b.createdAt))
      .map((p) => ({ ...p }));
  }

  async findHealthProfileByIdAndUser(
    id: string,
    userId: string,
  ): Promise<EncryptedHealthProfileRecord | null> {
    const found = this.profiles.get(id);
    if (!found || found.userId !== userId) return null;
    return { ...found };
  }

  async createHealthProfile(input: {
    id: string;
    userId: string;
    apelido: string;
    idadeEnc: string | null;
    alergiasEnc: string;
    condicoesEnc: string;
    observacoesSaudeEnc: string;
    gestanteOuLactanteEnc: string;
    responsavelCuidadorEnc: string | null;
    encryptionVersion: string;
  }): Promise<EncryptedHealthProfileRecord> {
    const now = new Date().toISOString();
    const record: EncryptedHealthProfileRecord = {
      ...input,
      createdAt: now,
      updatedAt: now,
    };
    this.profiles.set(record.id, record);
    return { ...record };
  }

  async updateHealthProfile(input: {
    id: string;
    userId: string;
    apelido: string;
    idadeEnc: string | null;
    alergiasEnc: string;
    condicoesEnc: string;
    observacoesSaudeEnc: string;
    gestanteOuLactanteEnc: string;
    responsavelCuidadorEnc: string | null;
    encryptionVersion: string;
  }): Promise<EncryptedHealthProfileRecord | null> {
    const found = this.profiles.get(input.id);
    if (!found || found.userId !== input.userId) return null;
    const updated: EncryptedHealthProfileRecord = {
      ...found,
      apelido: input.apelido,
      idadeEnc: input.idadeEnc,
      alergiasEnc: input.alergiasEnc,
      condicoesEnc: input.condicoesEnc,
      observacoesSaudeEnc: input.observacoesSaudeEnc,
      gestanteOuLactanteEnc: input.gestanteOuLactanteEnc,
      responsavelCuidadorEnc: input.responsavelCuidadorEnc,
      encryptionVersion: input.encryptionVersion,
      updatedAt: new Date().toISOString(),
    };
    this.profiles.set(updated.id, updated);
    return { ...updated };
  }

  async deleteHealthProfile(id: string, userId: string): Promise<boolean> {
    const found = this.profiles.get(id);
    if (!found || found.userId !== userId) return false;
    this.profiles.delete(id);
    for (const [listId, list] of this.medicationLists.entries()) {
      if (list.profileId === id && list.userId === userId) {
        this.medicationLists.delete(listId);
      }
    }
    return true;
  }

  async searchMedications(
    query: string,
    limit: number,
  ): Promise<MedicationRecord[]> {
    const needle = query.trim().toLowerCase();
    const all = Array.from(this.medications.values()).sort((a, b) =>
      a.canonicalName.localeCompare(b.canonicalName),
    );
    const filtered = needle
      ? all.filter(
          (m) =>
            m.canonicalName.toLowerCase().includes(needle) ||
            m.activeIngredient.toLowerCase().includes(needle) ||
            m.synonyms.some((s) => s.toLowerCase().includes(needle)),
        )
      : all;
    return filtered.slice(0, limit).map((m) => ({
      ...m,
      synonyms: [...m.synonyms],
    }));
  }

  async findMedicationsByIds(ids: number[]): Promise<MedicationRecord[]> {
    const results: MedicationRecord[] = [];
    for (const id of ids) {
      const found = this.medications.get(id);
      if (found) {
        results.push({ ...found, synonyms: [...found.synonyms] });
      }
    }
    return results;
  }

  async findActiveInteractionsForMedications(
    medicationIds: number[],
  ): Promise<StructuredDrugInteraction[]> {
    if (medicationIds.length < 2) return [];
    const idSet = new Set(medicationIds);
    return this.interactions
      .filter(
        (i) =>
          i.isActive &&
          idSet.has(i.medicationAId) &&
          idSet.has(i.medicationBId),
      )
      .map((i) => ({ ...i }));
  }

  async findActiveSafetyRulesForMedications(
    medicationIds: number[],
  ): Promise<StructuredSafetyRule[]> {
    if (medicationIds.length === 0) return [];
    const idSet = new Set(medicationIds);
    return this.safetyRules
      .filter((r) => r.isActive && idSet.has(r.medicationId))
      .map((r) => ({ ...r }));
  }

  async countMedicationListsByProfile(
    profileId: string,
    userId: string,
  ): Promise<number> {
    let count = 0;
    for (const list of this.medicationLists.values()) {
      if (list.profileId === profileId && list.userId === userId) {
        count += 1;
      }
    }
    return count;
  }

  async listMedicationListsByUser(
    userId: string,
    profileId?: string,
  ): Promise<EncryptedMedicationListRecord[]> {
    return Array.from(this.medicationLists.values())
      .filter(
        (l) => l.userId === userId && (!profileId || l.profileId === profileId),
      )
      .sort((a, b) => a.createdAt.localeCompare(b.createdAt))
      .map((l) => ({ ...l, itens: l.itens.map((i) => ({ ...i })) }));
  }

  async findMedicationListByIdAndUser(
    id: string,
    userId: string,
  ): Promise<EncryptedMedicationListRecord | null> {
    const found = this.medicationLists.get(id);
    if (!found || found.userId !== userId) return null;
    return { ...found, itens: found.itens.map((i) => ({ ...i })) };
  }

  private buildItems(
    listId: string,
    itens: CreateMedicationListItemInput[],
  ): EncryptedMedicationListItemRecord[] {
    const now = new Date().toISOString();
    return itens.map((item) => {
      const med = this.medications.get(item.medicationId);
      if (!med) {
        throw new Error(`Medicamento ${item.medicationId} nao encontrado na base propria.`);
      }
      return {
        id: item.id,
        listId,
        medicationId: item.medicationId,
        medication: { ...med, synonyms: [...med.synonyms] },
        posologiaObservacaoEnc: item.posologiaObservacaoEnc,
        createdAt: now,
      };
    });
  }

  async createMedicationList(input: {
    id: string;
    userId: string;
    profileId: string;
    nome: string;
    itens: CreateMedicationListItemInput[];
  }): Promise<EncryptedMedicationListRecord> {
    const now = new Date().toISOString();
    const record: EncryptedMedicationListRecord = {
      id: input.id,
      userId: input.userId,
      profileId: input.profileId,
      nome: input.nome,
      itens: this.buildItems(input.id, input.itens),
      createdAt: now,
      updatedAt: now,
    };
    this.medicationLists.set(record.id, record);
    return { ...record, itens: record.itens.map((i) => ({ ...i })) };
  }

  async updateMedicationList(input: {
    id: string;
    userId: string;
    nome: string;
    itens: CreateMedicationListItemInput[];
  }): Promise<EncryptedMedicationListRecord | null> {
    const found = this.medicationLists.get(input.id);
    if (!found || found.userId !== input.userId) return null;
    const updated: EncryptedMedicationListRecord = {
      ...found,
      nome: input.nome,
      itens: this.buildItems(input.id, input.itens),
      updatedAt: new Date().toISOString(),
    };
    this.medicationLists.set(updated.id, updated);
    return { ...updated, itens: updated.itens.map((i) => ({ ...i })) };
  }

  async deleteMedicationList(id: string, userId: string): Promise<boolean> {
    const found = this.medicationLists.get(id);
    if (!found || found.userId !== userId) return false;
    this.medicationLists.delete(id);
    return true;
  }

  async upsertSubscription(input: {
    id: string;
    userId: string;
    plano: PlanCode;
    status: SubscriptionStatus;
    canal: BillingChannel;
    provedor: string;
    externalSubscriptionId: string;
    currentPeriodStart: string;
    currentPeriodEnd: string;
    canceledAt: string | null;
  }): Promise<SubscriptionRecord> {
    const now = new Date().toISOString();
    const existing = this.subscriptions.get(input.externalSubscriptionId);
    const record: SubscriptionRecord = {
      id: existing?.id ?? input.id,
      userId: input.userId,
      plano: input.plano,
      status: input.status,
      canal: input.canal,
      provedor: input.provedor,
      externalSubscriptionId: input.externalSubscriptionId,
      currentPeriodStart: input.currentPeriodStart,
      currentPeriodEnd: input.currentPeriodEnd,
      canceledAt: input.canceledAt,
      createdAt: existing?.createdAt ?? now,
      updatedAt: now,
    };
    this.subscriptions.set(record.externalSubscriptionId, record);
    return { ...record };
  }

  async findSubscriptionByExternalId(
    externalSubscriptionId: string,
  ): Promise<SubscriptionRecord | null> {
    const found = this.subscriptions.get(externalSubscriptionId);
    return found ? { ...found } : null;
  }

  async listSubscriptionsByUser(userId: string): Promise<SubscriptionRecord[]> {
    return Array.from(this.subscriptions.values())
      .filter((s) => s.userId === userId)
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
      .map((s) => ({ ...s }));
  }

  async hasBillingEvent(externalEventId: string): Promise<boolean> {
    return this.billingEvents.has(externalEventId);
  }

  async recordBillingEvent(input: {
    id: string;
    externalEventId: string;
    userId: string;
    canal: BillingChannel;
    eventType: string;
    payload: Record<string, unknown>;
  }): Promise<BillingEventRecord> {
    const record: BillingEventRecord = {
      ...input,
      processedAt: new Date().toISOString(),
    };
    this.billingEvents.set(record.externalEventId, record);
    return { ...record };
  }
}
