import type { Pool } from 'pg';
import type { PlanCode } from '../domain/plans.js';
import type {
  KnownSeverity,
  SafetyRuleType,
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

function toIso(value: Date | string): string {
  return value instanceof Date ? value.toISOString() : new Date(value).toISOString();
}

function mapUser(row: Record<string, unknown>): UserRecord {
  return {
    id: String(row.id),
    nome: String(row.nome),
    email: String(row.email),
    senhaHash: String(row.senha_hash),
    plano: row.plano as PlanCode,
    createdAt: toIso(row.created_at as Date | string),
    updatedAt: toIso(row.updated_at as Date | string),
  };
}

function mapConsent(row: Record<string, unknown>): LgpdConsentRecord {
  return {
    id: String(row.id),
    userId: String(row.user_id),
    termoVersao: String(row.termo_versao),
    finalidade: String(row.finalidade),
    aceito: Boolean(row.aceito),
    aceitoEm: toIso(row.aceito_em as Date | string),
    revogadoEm: row.revogado_em ? toIso(row.revogado_em as Date | string) : null,
    ipHash: row.ip_hash ? String(row.ip_hash) : null,
    userAgent: row.user_agent ? String(row.user_agent) : null,
    createdAt: toIso(row.created_at as Date | string),
  };
}

function mapProfile(row: Record<string, unknown>): EncryptedHealthProfileRecord {
  return {
    id: String(row.id),
    userId: String(row.user_id),
    apelido: String(row.apelido),
    idadeEnc: row.idade_enc ? String(row.idade_enc) : null,
    alergiasEnc: String(row.alergias_enc),
    condicoesEnc: String(row.condicoes_enc),
    observacoesSaudeEnc: String(row.observacoes_saude_enc),
    gestanteOuLactanteEnc: String(row.gestante_ou_lactante_enc),
    responsavelCuidadorEnc: row.responsavel_cuidador_enc
      ? String(row.responsavel_cuidador_enc)
      : null,
    encryptionVersion: String(row.encryption_version),
    createdAt: toIso(row.created_at as Date | string),
    updatedAt: toIso(row.updated_at as Date | string),
  };
}

function mapMedication(row: Record<string, unknown>): MedicationRecord {
  return {
    id: Number(row.id),
    canonicalName: String(row.canonical_name),
    activeIngredient: String(row.active_ingredient),
    synonyms: Array.isArray(row.synonyms) ? row.synonyms.map(String) : [],
  };
}

export class PostgresApiRepository implements ApiRepository {
  constructor(private readonly pool: Pool) {}

  async createUser(input: {
    id: string;
    nome: string;
    email: string;
    senhaHash: string;
    plano: PlanCode;
  }): Promise<UserRecord> {
    const result = await this.pool.query(
      `INSERT INTO users (id, nome, email, senha_hash, plano)
       VALUES ($1, $2, $3, $4, $5)
       RETURNING *`,
      [input.id, input.nome, input.email, input.senhaHash, input.plano],
    );
    return mapUser(result.rows[0]);
  }

  async findUserByEmail(email: string): Promise<UserRecord | null> {
    const result = await this.pool.query(
      'SELECT * FROM users WHERE email = $1 LIMIT 1',
      [email],
    );
    return result.rows[0] ? mapUser(result.rows[0]) : null;
  }

  async findUserById(id: string): Promise<UserRecord | null> {
    const result = await this.pool.query(
      'SELECT * FROM users WHERE id = $1 LIMIT 1',
      [id],
    );
    return result.rows[0] ? mapUser(result.rows[0]) : null;
  }

  async updateUserPlan(userId: string, plano: PlanCode): Promise<UserRecord | null> {
    const result = await this.pool.query(
      `UPDATE users
       SET plano = $2, updated_at = NOW()
       WHERE id = $1
       RETURNING *`,
      [userId, plano],
    );
    return result.rows[0] ? mapUser(result.rows[0]) : null;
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
    const result = await this.pool.query(
      `INSERT INTO lgpd_consents
        (id, user_id, termo_versao, finalidade, aceito, aceito_em, revogado_em, ip_hash, user_agent)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
       RETURNING *`,
      [
        input.id,
        input.userId,
        input.termoVersao,
        input.finalidade,
        input.aceito,
        input.aceitoEm,
        input.revogadoEm,
        input.ipHash,
        input.userAgent,
      ],
    );
    return mapConsent(result.rows[0]);
  }

  async listLgpdConsentsByUser(userId: string): Promise<LgpdConsentRecord[]> {
    const result = await this.pool.query(
      `SELECT * FROM lgpd_consents
       WHERE user_id = $1
       ORDER BY aceito_em DESC, created_at DESC`,
      [userId],
    );
    return result.rows.map(mapConsent);
  }

  async getLatestLgpdConsentByUser(
    userId: string,
  ): Promise<LgpdConsentRecord | null> {
    const result = await this.pool.query(
      `SELECT * FROM lgpd_consents
       WHERE user_id = $1
       ORDER BY aceito_em DESC, created_at DESC
       LIMIT 1`,
      [userId],
    );
    return result.rows[0] ? mapConsent(result.rows[0]) : null;
  }

  async countHealthProfilesByUser(userId: string): Promise<number> {
    const result = await this.pool.query<{ total: string }>(
      'SELECT COUNT(*)::text AS total FROM health_profiles WHERE user_id = $1',
      [userId],
    );
    return Number.parseInt(result.rows[0]?.total ?? '0', 10);
  }

  async listHealthProfilesByUser(
    userId: string,
  ): Promise<EncryptedHealthProfileRecord[]> {
    const result = await this.pool.query(
      `SELECT * FROM health_profiles
       WHERE user_id = $1
       ORDER BY created_at ASC`,
      [userId],
    );
    return result.rows.map(mapProfile);
  }

  async findHealthProfileByIdAndUser(
    id: string,
    userId: string,
  ): Promise<EncryptedHealthProfileRecord | null> {
    const result = await this.pool.query(
      'SELECT * FROM health_profiles WHERE id = $1 AND user_id = $2 LIMIT 1',
      [id, userId],
    );
    return result.rows[0] ? mapProfile(result.rows[0]) : null;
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
    const result = await this.pool.query(
      `INSERT INTO health_profiles
        (id, user_id, apelido, idade_enc, alergias_enc, condicoes_enc, observacoes_saude_enc, gestante_ou_lactante_enc, responsavel_cuidador_enc, encryption_version)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
       RETURNING *`,
      [
        input.id,
        input.userId,
        input.apelido,
        input.idadeEnc,
        input.alergiasEnc,
        input.condicoesEnc,
        input.observacoesSaudeEnc,
        input.gestanteOuLactanteEnc,
        input.responsavelCuidadorEnc,
        input.encryptionVersion,
      ],
    );
    return mapProfile(result.rows[0]);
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
    const result = await this.pool.query(
      `UPDATE health_profiles
       SET apelido = $3,
           idade_enc = $4,
           alergias_enc = $5,
           condicoes_enc = $6,
           observacoes_saude_enc = $7,
           gestante_ou_lactante_enc = $8,
           responsavel_cuidador_enc = $9,
           encryption_version = $10,
           updated_at = NOW()
       WHERE id = $1 AND user_id = $2
       RETURNING *`,
      [
        input.id,
        input.userId,
        input.apelido,
        input.idadeEnc,
        input.alergiasEnc,
        input.condicoesEnc,
        input.observacoesSaudeEnc,
        input.gestanteOuLactanteEnc,
        input.responsavelCuidadorEnc,
        input.encryptionVersion,
      ],
    );
    return result.rows[0] ? mapProfile(result.rows[0]) : null;
  }

  async deleteHealthProfile(id: string, userId: string): Promise<boolean> {
    const result = await this.pool.query(
      'DELETE FROM health_profiles WHERE id = $1 AND user_id = $2',
      [id, userId],
    );
    return (result.rowCount ?? 0) > 0;
  }

  async searchMedications(
    query: string,
    limit: number,
  ): Promise<MedicationRecord[]> {
    const trimmed = query.trim();
    if (!trimmed) {
      const result = await this.pool.query(
        'SELECT id, canonical_name, active_ingredient, synonyms FROM medications ORDER BY canonical_name ASC LIMIT $1',
        [limit],
      );
      return result.rows.map(mapMedication);
    }

    const pattern = `%${trimmed}%`;
    const result = await this.pool.query(
      `SELECT id, canonical_name, active_ingredient, synonyms
       FROM medications
       WHERE canonical_name ILIKE $1
          OR active_ingredient ILIKE $1
          OR EXISTS (
            SELECT 1 FROM unnest(synonyms) AS syn WHERE syn ILIKE $1
          )
       ORDER BY canonical_name ASC
       LIMIT $2`,
      [pattern, limit],
    );
    return result.rows.map(mapMedication);
  }

  async findMedicationsByIds(ids: number[]): Promise<MedicationRecord[]> {
    if (ids.length === 0) return [];
    const result = await this.pool.query(
      `SELECT id, canonical_name, active_ingredient, synonyms
       FROM medications
       WHERE id = ANY($1::bigint[])
       ORDER BY canonical_name ASC`,
      [ids],
    );
    return result.rows.map(mapMedication);
  }

  async findActiveInteractionsForMedications(
    medicationIds: number[],
  ): Promise<StructuredDrugInteraction[]> {
    if (medicationIds.length < 2) return [];
    const result = await this.pool.query(
      `SELECT id, medication_a_id, medication_b_id, severity, summary,
              informative_note, source_name, base_version, is_active
       FROM drug_interactions
       WHERE is_active = TRUE
         AND medication_a_id = ANY($1::bigint[])
         AND medication_b_id = ANY($1::bigint[])`,
      [medicationIds],
    );
    return result.rows.map((row) => ({
      id: Number(row.id),
      medicationAId: Number(row.medication_a_id),
      medicationBId: Number(row.medication_b_id),
      severity: row.severity as KnownSeverity,
      summary: String(row.summary),
      informativeNote: String(row.informative_note),
      sourceName: String(row.source_name),
      baseVersion: String(row.base_version),
      isActive: Boolean(row.is_active),
    }));
  }

  async findActiveSafetyRulesForMedications(
    medicationIds: number[],
  ): Promise<StructuredSafetyRule[]> {
    if (medicationIds.length === 0) return [];
    const result = await this.pool.query(
      `SELECT id, medication_id, rule_type, severity, min_age, max_age,
              match_value, summary, informative_note, source_name, base_version, is_active
       FROM medication_safety_rules
       WHERE is_active = TRUE
         AND medication_id = ANY($1::bigint[])`,
      [medicationIds],
    );
    return result.rows.map((row) => ({
      id: Number(row.id),
      medicationId: Number(row.medication_id),
      ruleType: row.rule_type as SafetyRuleType,
      severity: row.severity as KnownSeverity,
      minAge: row.min_age === null ? null : Number(row.min_age),
      maxAge: row.max_age === null ? null : Number(row.max_age),
      matchValue: row.match_value === null ? null : String(row.match_value),
      summary: String(row.summary),
      informativeNote: String(row.informative_note),
      sourceName: String(row.source_name),
      baseVersion: String(row.base_version),
      isActive: Boolean(row.is_active),
    }));
  }

  async countMedicationListsByProfile(
    profileId: string,
    userId: string,
  ): Promise<number> {
    const result = await this.pool.query<{ total: string }>(
      `SELECT COUNT(*)::text AS total
       FROM medication_lists
       WHERE profile_id = $1 AND user_id = $2`,
      [profileId, userId],
    );
    return Number.parseInt(result.rows[0]?.total ?? '0', 10);
  }

  private async hydrateLists(
    listRows: Record<string, unknown>[],
  ): Promise<EncryptedMedicationListRecord[]> {
    if (listRows.length === 0) return [];

    const listIds = listRows.map((r) => String(r.id));
    const itemsResult = await this.pool.query(
      `SELECT i.id, i.list_id, i.medication_id, i.posologia_observacao_enc, i.created_at,
              m.canonical_name, m.active_ingredient, m.synonyms
       FROM medication_list_items i
       INNER JOIN medications m ON m.id = i.medication_id
       WHERE i.list_id = ANY($1::uuid[])
       ORDER BY i.created_at ASC`,
      [listIds],
    );

    const itemsByList = new Map<string, EncryptedMedicationListItemRecord[]>();
    for (const row of itemsResult.rows) {
      const listId = String(row.list_id);
      const list = itemsByList.get(listId) ?? [];
      list.push({
        id: String(row.id),
        listId,
        medicationId: Number(row.medication_id),
        medication: {
          id: Number(row.medication_id),
          canonicalName: String(row.canonical_name),
          activeIngredient: String(row.active_ingredient),
          synonyms: Array.isArray(row.synonyms) ? row.synonyms.map(String) : [],
        },
        posologiaObservacaoEnc: row.posologia_observacao_enc
          ? String(row.posologia_observacao_enc)
          : null,
        createdAt: toIso(row.created_at as Date | string),
      });
      itemsByList.set(listId, list);
    }

    return listRows.map((row) => {
      const id = String(row.id);
      return {
        id,
        userId: String(row.user_id),
        profileId: String(row.profile_id),
        nome: String(row.nome),
        itens: itemsByList.get(id) ?? [],
        createdAt: toIso(row.created_at as Date | string),
        updatedAt: toIso(row.updated_at as Date | string),
      };
    });
  }

  async listMedicationListsByUser(
    userId: string,
    profileId?: string,
  ): Promise<EncryptedMedicationListRecord[]> {
    const result = profileId
      ? await this.pool.query(
          `SELECT * FROM medication_lists
           WHERE user_id = $1 AND profile_id = $2
           ORDER BY created_at ASC`,
          [userId, profileId],
        )
      : await this.pool.query(
          `SELECT * FROM medication_lists
           WHERE user_id = $1
           ORDER BY created_at ASC`,
          [userId],
        );
    return this.hydrateLists(result.rows);
  }

  async findMedicationListByIdAndUser(
    id: string,
    userId: string,
  ): Promise<EncryptedMedicationListRecord | null> {
    const result = await this.pool.query(
      'SELECT * FROM medication_lists WHERE id = $1 AND user_id = $2 LIMIT 1',
      [id, userId],
    );
    if (!result.rows[0]) return null;
    const hydrated = await this.hydrateLists(result.rows);
    return hydrated[0] ?? null;
  }

  async createMedicationList(input: {
    id: string;
    userId: string;
    profileId: string;
    nome: string;
    itens: CreateMedicationListItemInput[];
  }): Promise<EncryptedMedicationListRecord> {
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      await client.query(
        `INSERT INTO medication_lists (id, user_id, profile_id, nome)
         VALUES ($1, $2, $3, $4)`,
        [input.id, input.userId, input.profileId, input.nome],
      );

      for (const item of input.itens) {
        await client.query(
          `INSERT INTO medication_list_items (id, list_id, medication_id, posologia_observacao_enc)
           VALUES ($1, $2, $3, $4)`,
          [item.id, input.id, item.medicationId, item.posologiaObservacaoEnc],
        );
      }

      await client.query('COMMIT');
    } catch (err) {
      await client.query('ROLLBACK');
      throw err;
    } finally {
      client.release();
    }

    const created = await this.findMedicationListByIdAndUser(
      input.id,
      input.userId,
    );
    if (!created) {
      throw new Error('Falha ao carregar lista de medicamentos recem-criada.');
    }
    return created;
  }

  async updateMedicationList(input: {
    id: string;
    userId: string;
    nome: string;
    itens: CreateMedicationListItemInput[];
  }): Promise<EncryptedMedicationListRecord | null> {
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      const updated = await client.query(
        `UPDATE medication_lists
         SET nome = $3, updated_at = NOW()
         WHERE id = $1 AND user_id = $2
         RETURNING id`,
        [input.id, input.userId, input.nome],
      );
      if (!updated.rows[0]) {
        await client.query('ROLLBACK');
        return null;
      }

      await client.query(
        'DELETE FROM medication_list_items WHERE list_id = $1',
        [input.id],
      );

      for (const item of input.itens) {
        await client.query(
          `INSERT INTO medication_list_items (id, list_id, medication_id, posologia_observacao_enc)
           VALUES ($1, $2, $3, $4)`,
          [item.id, input.id, item.medicationId, item.posologiaObservacaoEnc],
        );
      }

      await client.query('COMMIT');
    } catch (err) {
      await client.query('ROLLBACK');
      throw err;
    } finally {
      client.release();
    }

    return this.findMedicationListByIdAndUser(input.id, input.userId);
  }

  async deleteMedicationList(id: string, userId: string): Promise<boolean> {
    const result = await this.pool.query(
      'DELETE FROM medication_lists WHERE id = $1 AND user_id = $2',
      [id, userId],
    );
    return (result.rowCount ?? 0) > 0;
  }

  private mapSubscription(row: Record<string, unknown>): SubscriptionRecord {
    return {
      id: String(row.id),
      userId: String(row.user_id),
      plano: row.plano as PlanCode,
      status: row.status as SubscriptionStatus,
      canal: row.canal as BillingChannel,
      provedor: String(row.provedor),
      externalSubscriptionId: String(row.external_subscription_id),
      currentPeriodStart: toIso(row.current_period_start as Date | string),
      currentPeriodEnd: toIso(row.current_period_end as Date | string),
      canceledAt: row.canceled_at ? toIso(row.canceled_at as Date | string) : null,
      createdAt: toIso(row.created_at as Date | string),
      updatedAt: toIso(row.updated_at as Date | string),
    };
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
    const result = await this.pool.query(
      `INSERT INTO subscriptions
        (id, user_id, plano, status, canal, provedor, external_subscription_id,
         current_period_start, current_period_end, canceled_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
       ON CONFLICT (external_subscription_id) DO UPDATE
       SET plano = EXCLUDED.plano,
           status = EXCLUDED.status,
           canal = EXCLUDED.canal,
           provedor = EXCLUDED.provedor,
           current_period_start = EXCLUDED.current_period_start,
           current_period_end = EXCLUDED.current_period_end,
           canceled_at = EXCLUDED.canceled_at,
           updated_at = NOW()
       RETURNING *`,
      [
        input.id,
        input.userId,
        input.plano,
        input.status,
        input.canal,
        input.provedor,
        input.externalSubscriptionId,
        input.currentPeriodStart,
        input.currentPeriodEnd,
        input.canceledAt,
      ],
    );
    return this.mapSubscription(result.rows[0]);
  }

  async findSubscriptionByExternalId(
    externalSubscriptionId: string,
  ): Promise<SubscriptionRecord | null> {
    const result = await this.pool.query(
      'SELECT * FROM subscriptions WHERE external_subscription_id = $1 LIMIT 1',
      [externalSubscriptionId],
    );
    return result.rows[0] ? this.mapSubscription(result.rows[0]) : null;
  }

  async listSubscriptionsByUser(userId: string): Promise<SubscriptionRecord[]> {
    const result = await this.pool.query(
      'SELECT * FROM subscriptions WHERE user_id = $1 ORDER BY updated_at DESC',
      [userId],
    );
    return result.rows.map((r) => this.mapSubscription(r));
  }

  async hasBillingEvent(externalEventId: string): Promise<boolean> {
    const result = await this.pool.query(
      'SELECT 1 FROM billing_events WHERE external_event_id = $1 LIMIT 1',
      [externalEventId],
    );
    return (result.rowCount ?? 0) > 0;
  }

  async recordBillingEvent(input: {
    id: string;
    externalEventId: string;
    userId: string;
    canal: BillingChannel;
    eventType: string;
    payload: Record<string, unknown>;
  }): Promise<BillingEventRecord> {
    const result = await this.pool.query(
      `INSERT INTO billing_events
        (id, external_event_id, user_id, canal, event_type, payload_json)
       VALUES ($1, $2, $3, $4, $5, $6::jsonb)
       RETURNING *`,
      [
        input.id,
        input.externalEventId,
        input.userId,
        input.canal,
        input.eventType,
        JSON.stringify(input.payload),
      ],
    );
    const row = result.rows[0];
    return {
      id: String(row.id),
      externalEventId: String(row.external_event_id),
      userId: String(row.user_id),
      canal: row.canal as BillingChannel,
      eventType: String(row.event_type),
      payload: (row.payload_json as Record<string, unknown>) ?? {},
      processedAt: toIso(row.processed_at as Date | string),
    };
  }
}
