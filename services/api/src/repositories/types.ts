import type { PlanCode } from '../domain/plans.js';
import type {
  StructuredDrugInteraction,
  StructuredSafetyRule,
} from '../engine/types.js';

export interface UserRecord {
  id: string;
  nome: string;
  email: string;
  senhaHash: string;
  plano: PlanCode;
  createdAt: string;
  updatedAt: string;
}

export interface LgpdConsentRecord {
  id: string;
  userId: string;
  termoVersao: string;
  finalidade: string;
  aceito: boolean;
  aceitoEm: string;
  revogadoEm: string | null;
  ipHash: string | null;
  userAgent: string | null;
  createdAt: string;
}

/**
 * Campos sensiveis de saude trafegam para a camada de persistencia
 * EXCLUSIVAMENTE criptografados (AES-256-GCM).
 */
export interface EncryptedHealthProfileRecord {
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
  createdAt: string;
  updatedAt: string;
}

export interface MedicationRecord {
  id: number;
  canonicalName: string;
  activeIngredient: string;
  synonyms: string[];
}

export interface EncryptedMedicationListItemRecord {
  id: string;
  listId: string;
  medicationId: number;
  medication: MedicationRecord;
  posologiaObservacaoEnc: string | null;
  createdAt: string;
}

export interface EncryptedMedicationListRecord {
  id: string;
  userId: string;
  profileId: string;
  nome: string;
  itens: EncryptedMedicationListItemRecord[];
  createdAt: string;
  updatedAt: string;
}

export interface CreateMedicationListItemInput {
  id: string;
  medicationId: number;
  posologiaObservacaoEnc: string | null;
}

export type BillingChannel =
  | 'google_play'
  | 'app_store'
  | 'web_cartao'
  | 'web_pix';

export type SubscriptionStatus =
  | 'pendente'
  | 'ativa'
  | 'em_graca'
  | 'cancelada'
  | 'expirada';

export interface SubscriptionRecord {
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
  createdAt: string;
  updatedAt: string;
}

export interface BillingEventRecord {
  id: string;
  externalEventId: string;
  userId: string;
  canal: BillingChannel;
  eventType: string;
  payload: Record<string, unknown>;
  processedAt: string;
}

export interface ApiRepository {
  // Users
  createUser(input: {
    id: string;
    nome: string;
    email: string;
    senhaHash: string;
    plano: PlanCode;
  }): Promise<UserRecord>;
  findUserByEmail(email: string): Promise<UserRecord | null>;
  findUserById(id: string): Promise<UserRecord | null>;
  updateUserPlan(userId: string, plano: PlanCode): Promise<UserRecord | null>;

  // LGPD Consents
  createLgpdConsent(input: {
    id: string;
    userId: string;
    termoVersao: string;
    finalidade: string;
    aceito: boolean;
    aceitoEm: string;
    revogadoEm: string | null;
    ipHash: string | null;
    userAgent: string | null;
  }): Promise<LgpdConsentRecord>;
  listLgpdConsentsByUser(userId: string): Promise<LgpdConsentRecord[]>;
  getLatestLgpdConsentByUser(userId: string): Promise<LgpdConsentRecord | null>;

  // Health Profiles (encrypted at rest)
  countHealthProfilesByUser(userId: string): Promise<number>;
  listHealthProfilesByUser(userId: string): Promise<EncryptedHealthProfileRecord[]>;
  findHealthProfileByIdAndUser(
    id: string,
    userId: string,
  ): Promise<EncryptedHealthProfileRecord | null>;
  createHealthProfile(input: {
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
  }): Promise<EncryptedHealthProfileRecord>;
  updateHealthProfile(input: {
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
  }): Promise<EncryptedHealthProfileRecord | null>;
  deleteHealthProfile(id: string, userId: string): Promise<boolean>;

  // Own structured Medications catalog
  searchMedications(query: string, limit: number): Promise<MedicationRecord[]>;
  findMedicationsByIds(ids: number[]): Promise<MedicationRecord[]>;

  // Own structured Interactions and Profile Safety Rules
  findActiveInteractionsForMedications(
    medicationIds: number[],
  ): Promise<StructuredDrugInteraction[]>;
  findActiveSafetyRulesForMedications(
    medicationIds: number[],
  ): Promise<StructuredSafetyRule[]>;

  // Medication Lists
  countMedicationListsByProfile(profileId: string, userId: string): Promise<number>;
  listMedicationListsByUser(
    userId: string,
    profileId?: string,
  ): Promise<EncryptedMedicationListRecord[]>;
  findMedicationListByIdAndUser(
    id: string,
    userId: string,
  ): Promise<EncryptedMedicationListRecord | null>;
  createMedicationList(input: {
    id: string;
    userId: string;
    profileId: string;
    nome: string;
    itens: CreateMedicationListItemInput[];
  }): Promise<EncryptedMedicationListRecord>;
  updateMedicationList(input: {
    id: string;
    userId: string;
    nome: string;
    itens: CreateMedicationListItemInput[];
  }): Promise<EncryptedMedicationListRecord | null>;
  deleteMedicationList(id: string, userId: string): Promise<boolean>;

  // Subscriptions & Billing Events (two-way mobile/web sync)
  upsertSubscription(input: {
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
  }): Promise<SubscriptionRecord>;
  findSubscriptionByExternalId(
    externalSubscriptionId: string,
  ): Promise<SubscriptionRecord | null>;
  listSubscriptionsByUser(userId: string): Promise<SubscriptionRecord[]>;
  hasBillingEvent(externalEventId: string): Promise<boolean>;
  recordBillingEvent(input: {
    id: string;
    externalEventId: string;
    userId: string;
    canal: BillingChannel;
    eventType: string;
    payload: Record<string, unknown>;
  }): Promise<BillingEventRecord>;
}
