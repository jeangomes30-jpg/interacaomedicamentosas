import { randomUUID } from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import type { ApiEnv } from '../config/env.js';
import { getPlanPolicy } from '../domain/plans.js';
import {
  hasAlzheimerCondition,
  hasTeaCondition,
} from '../domain/specialConditions.js';
import {
  SEVERITY_RANK,
  type KnownSeverity,
  type SpecialAttentionGroup,
} from '../engine/types.js';
import type {
  ApiRepository,
  CreateMedicationListItemInput,
  EncryptedMedicationListRecord,
} from '../repositories/types.js';
import {
  authenticateRequest,
  requireActiveLgpdConsent,
} from '../security/authGuard.js';
import type { HealthFieldCipher } from '../security/encryption.js';
import { decryptProfile } from './perfisSaude.js';

export interface MedicationListRouteDeps {
  env: ApiEnv;
  repo: ApiRepository | null;
  cipher: HealthFieldCipher | null;
}

interface ParsedItemInput {
  medicationId: number;
  posologiaObservacao: string | null;
}

function itemAad(userId: string, listId: string, itemId: string): string {
  return `mli:${userId}:${listId}:${itemId}:posologia_observacao`;
}

interface ItemSpecialAttentionMeta {
  grupos: SpecialAttentionGroup[];
  gravidadeMaxima: KnownSeverity | null;
}

function serializeList(
  record: EncryptedMedicationListRecord,
  cipher: HealthFieldCipher,
  specialAttentionByMedId?: Map<number, ItemSpecialAttentionMeta>,
) {
  return {
    id: record.id,
    profile_id: record.profileId,
    nome: record.nome,
    itens: record.itens.map((item) => {
      const sa = specialAttentionByMedId?.get(item.medicationId);
      return {
        id: item.id,
        medication_id: item.medicationId,
        nome_canonico: item.medication.canonicalName,
        principio_ativo: item.medication.activeIngredient,
        sinonimos: item.medication.synonyms,
        posologia_observacao: item.posologiaObservacaoEnc
          ? cipher.decryptString(
              item.posologiaObservacaoEnc,
              itemAad(record.userId, record.id, item.id),
            )
          : null,
        atencao_especial_grupos: sa?.grupos ?? [],
        atencao_especial_gravidade_maxima: sa?.gravidadeMaxima ?? null,
        criado_em: item.createdAt,
      };
    }),
    criado_em: record.createdAt,
    atualizado_em: record.updatedAt,
  };
}

async function computeSpecialAttentionMapForLists(
  repo: ApiRepository,
  cipher: HealthFieldCipher,
  userId: string,
  lists: EncryptedMedicationListRecord[],
): Promise<Map<string, Map<number, ItemSpecialAttentionMeta>>> {
  const result = new Map<string, Map<number, ItemSpecialAttentionMeta>>();
  if (lists.length === 0) return result;

  const uniqueProfileIds = Array.from(new Set(lists.map((l) => l.profileId)));
  const profileGroups = new Map<
    string,
    { hasAlzheimer: boolean; hasTea: boolean; idade: number | null }
  >();

  for (const pid of uniqueProfileIds) {
    const enc = await repo.findHealthProfileByIdAndUser(pid, userId);
    if (!enc) continue;
    const dec = decryptProfile(enc, cipher);
    profileGroups.set(pid, {
      hasAlzheimer: hasAlzheimerCondition(dec.condicoes),
      hasTea: hasTeaCondition(dec.condicoes),
      idade: dec.idade,
    });
  }

  const allMedIds = Array.from(
    new Set(lists.flatMap((l) => l.itens.map((i) => i.medicationId))),
  );
  if (allMedIds.length === 0) return result;

  const rules = await repo.findActiveSafetyRulesForMedications(allMedIds);
  const specialRules = rules.filter(
    (r) => r.isActive && (r.ruleType === 'alzheimer' || r.ruleType === 'tea'),
  );
  if (specialRules.length === 0) return result;

  for (const list of lists) {
    const pg = profileGroups.get(list.profileId);
    if (!pg || (!pg.hasAlzheimer && !pg.hasTea)) continue;

    const mapForList = new Map<number, ItemSpecialAttentionMeta>();
    for (const item of list.itens) {
      const matching = specialRules.filter((r) => {
        if (r.medicationId !== item.medicationId) return false;
        if (r.ruleType === 'alzheimer' && !pg.hasAlzheimer) return false;
        if (r.ruleType === 'tea' && !pg.hasTea) return false;
        if (r.minAge !== null || r.maxAge !== null) {
          if (pg.idade === null) return false;
          if (r.minAge !== null && pg.idade < r.minAge) return false;
          if (r.maxAge !== null && pg.idade > r.maxAge) return false;
        }
        return true;
      });
      if (matching.length === 0) continue;

      const grupos = Array.from(
        new Set(matching.map((r) => r.ruleType as SpecialAttentionGroup)),
      );
      let maxSev: KnownSeverity = matching[0].severity;
      for (const r of matching) {
        if (SEVERITY_RANK[r.severity] < SEVERITY_RANK[maxSev]) {
          maxSev = r.severity;
        }
      }
      mapForList.set(item.medicationId, { grupos, gravidadeMaxima: maxSev });
    }
    result.set(list.id, mapForList);
  }

  return result;
}

function parseListItems(rawItens: unknown):
  | { ok: true; itens: ParsedItemInput[] }
  | { ok: false; erro: string } {
  if (!Array.isArray(rawItens)) {
    return {
      ok: false,
      erro: 'Campo itens deve ser uma lista de medicamentos da base propria.',
    };
  }

  const seen = new Set<number>();
  const parsed: ParsedItemInput[] = [];

  for (const raw of rawItens) {
    if (!raw || typeof raw !== 'object') {
      return { ok: false, erro: 'Cada item da lista deve ser um objeto valido.' };
    }
    const obj = raw as Record<string, unknown>;
    const medId = obj.medication_id;
    if (typeof medId !== 'number' || !Number.isInteger(medId) || medId <= 0) {
      return {
        ok: false,
        erro: 'Cada item deve informar medication_id inteiro positivo da base propria.',
      };
    }
    if (seen.has(medId)) {
      return {
        ok: false,
        erro: `Medicamento duplicado na lista (medication_id=${medId}).`,
      };
    }
    seen.add(medId);

    const rawNote = obj.posologia_observacao;
    if (
      rawNote !== undefined &&
      rawNote !== null &&
      typeof rawNote !== 'string'
    ) {
      return {
        ok: false,
        erro: 'Campo posologia_observacao deve ser texto ou nulo.',
      };
    }

    parsed.push({
      medicationId: medId,
      posologiaObservacao:
        typeof rawNote === 'string' && rawNote.trim() ? rawNote.trim() : null,
    });
  }

  return { ok: true, itens: parsed };
}

async function validateMedicationsInOwnBase(
  repo: ApiRepository,
  itens: ParsedItemInput[],
): Promise<number[]> {
  if (itens.length === 0) return [];
  const requestedIds = itens.map((i) => i.medicationId);
  const found = await repo.findMedicationsByIds(requestedIds);
  const foundIds = new Set(found.map((m) => m.id));
  return requestedIds.filter((id) => !foundIds.has(id));
}

function encryptItems(
  userId: string,
  listId: string,
  itens: ParsedItemInput[],
  cipher: HealthFieldCipher,
): CreateMedicationListItemInput[] {
  return itens.map((item) => {
    const itemId = randomUUID();
    return {
      id: itemId,
      medicationId: item.medicationId,
      posologiaObservacaoEnc: item.posologiaObservacao
        ? cipher.encryptString(
            item.posologiaObservacao,
            itemAad(userId, listId, itemId),
          )
        : null,
    };
  });
}

export async function registerMedicationListRoutes(
  app: FastifyInstance,
  deps: MedicationListRouteDeps,
): Promise<void> {
  const knowledgeBaseMeta = () => ({
    fonte: deps.env.knowledgeBaseSource,
    versao: deps.env.knowledgeBaseVersion,
  });

  app.get('/listas-medicamentos', async (request, reply) => {
    const user = await authenticateRequest(request, reply, deps);
    if (!user || !deps.repo) return;
    if (!deps.cipher) {
      return reply.code(503).send({
        codigo: 'CRIPTOGRAFIA_NAO_CONFIGURADA',
        erro: 'Variavel de ambiente HEALTH_ENCRYPTION_KEY nao configurada (Regra 7).',
      });
    }

    const query = (request.query ?? {}) as Record<string, unknown>;
    const profileId =
      typeof query.profile_id === 'string' && query.profile_id.trim()
        ? query.profile_id.trim()
        : undefined;

    const lists = await deps.repo.listMedicationListsByUser(user.id, profileId);
    const specialMaps = await computeSpecialAttentionMapForLists(
      deps.repo,
      deps.cipher,
      user.id,
      lists,
    );

    return reply.code(200).send({
      listas: lists.map((l) =>
        serializeList(l, deps.cipher!, specialMaps.get(l.id)),
      ),
      base_conhecimento: knowledgeBaseMeta(),
    });
  });

  app.get('/listas-medicamentos/:id', async (request, reply) => {
    const user = await authenticateRequest(request, reply, deps);
    if (!user || !deps.repo) return;
    if (!deps.cipher) {
      return reply.code(503).send({
        codigo: 'CRIPTOGRAFIA_NAO_CONFIGURADA',
        erro: 'Variavel de ambiente HEALTH_ENCRYPTION_KEY nao configurada (Regra 7).',
      });
    }

    const { id } = request.params as { id: string };
    const found = await deps.repo.findMedicationListByIdAndUser(id, user.id);
    if (!found) {
      return reply.code(404).send({
        codigo: 'LISTA_NAO_ENCONTRADA',
        erro: 'Lista de medicamentos nao encontrada.',
      });
    }

    const specialMaps = await computeSpecialAttentionMapForLists(
      deps.repo,
      deps.cipher,
      user.id,
      [found],
    );

    return reply.code(200).send({
      lista: serializeList(found, deps.cipher, specialMaps.get(found.id)),
      base_conhecimento: knowledgeBaseMeta(),
    });
  });

  app.post('/listas-medicamentos', async (request, reply) => {
    const user = await authenticateRequest(request, reply, deps);
    if (!user || !deps.repo) return;
    if (!deps.cipher) {
      return reply.code(503).send({
        codigo: 'CRIPTOGRAFIA_NAO_CONFIGURADA',
        erro: 'Variavel de ambiente HEALTH_ENCRYPTION_KEY nao configurada (Regra 7).',
      });
    }

    const consented = await requireActiveLgpdConsent(user.id, reply, deps);
    if (!consented) return;

    const body = (request.body ?? {}) as Record<string, unknown>;
    const profileId =
      typeof body.profile_id === 'string' ? body.profile_id.trim() : '';
    const nome = typeof body.nome === 'string' ? body.nome.trim() : '';

    if (!profileId) {
      return reply.code(400).send({
        codigo: 'VALIDACAO',
        erro: 'Campo profile_id e obrigatorio.',
      });
    }
    if (nome.length < 2 || nome.length > 80) {
      return reply.code(400).send({
        codigo: 'VALIDACAO',
        erro: 'Campo nome da lista deve ter entre 2 e 80 caracteres.',
      });
    }

    const parsedItems = parseListItems(body.itens ?? []);
    if (!parsedItems.ok) {
      return reply.code(400).send({
        codigo: 'VALIDACAO',
        erro: parsedItems.erro,
      });
    }

    const profile = await deps.repo.findHealthProfileByIdAndUser(
      profileId,
      user.id,
    );
    if (!profile) {
      return reply.code(404).send({
        codigo: 'PERFIL_NAO_ENCONTRADO',
        erro: 'Perfil de saude nao encontrado para o usuario autenticado.',
      });
    }

    const policy = getPlanPolicy(user.plano);
    if (parsedItems.itens.length > policy.maxMedicamentosPorLista) {
      return reply.code(403).send({
        codigo: 'LIMITE_PLANO_MEDICAMENTOS_POR_LISTA',
        erro: `Limite de medicamentos por lista atingido para o plano ${policy.nome} (${policy.maxMedicamentosPorLista}).`,
        plano: policy.codigo,
        limite: policy.maxMedicamentosPorLista,
        atual: parsedItems.itens.length,
        alertas_graves_sempre_gratuitos: policy.alertasGravesLiberados,
      });
    }

    const currentListCount = await deps.repo.countMedicationListsByProfile(
      profileId,
      user.id,
    );
    if (currentListCount >= policy.maxListasPorPerfil) {
      return reply.code(403).send({
        codigo: 'LIMITE_PLANO_LISTAS_MEDICAMENTOS',
        erro: `Limite de listas por perfil atingido para o plano ${policy.nome} (${policy.maxListasPorPerfil}).`,
        plano: policy.codigo,
        limite: policy.maxListasPorPerfil,
        atual: currentListCount,
        alertas_graves_sempre_gratuitos: policy.alertasGravesLiberados,
      });
    }

    // Regra 1: somente medicamentos presentes na base propria estruturada
    const invalidIds = await validateMedicationsInOwnBase(
      deps.repo,
      parsedItems.itens,
    );
    if (invalidIds.length > 0) {
      return reply.code(400).send({
        codigo: 'MEDICAMENTO_FORA_DA_BASE_PROPRIA',
        erro: 'A lista aceita somente medicamentos cadastrados na base propria estruturada.',
        ids_invalidos: invalidIds,
        base_conhecimento: knowledgeBaseMeta(),
      });
    }

    const listId = randomUUID();
    const created = await deps.repo.createMedicationList({
      id: listId,
      userId: user.id,
      profileId,
      nome,
      itens: encryptItems(user.id, listId, parsedItems.itens, deps.cipher),
    });

    return reply.code(201).send({
      lista: serializeList(created, deps.cipher),
      base_conhecimento: knowledgeBaseMeta(),
    });
  });

  app.put('/listas-medicamentos/:id', async (request, reply) => {
    const user = await authenticateRequest(request, reply, deps);
    if (!user || !deps.repo) return;
    if (!deps.cipher) {
      return reply.code(503).send({
        codigo: 'CRIPTOGRAFIA_NAO_CONFIGURADA',
        erro: 'Variavel de ambiente HEALTH_ENCRYPTION_KEY nao configurada (Regra 7).',
      });
    }

    const consented = await requireActiveLgpdConsent(user.id, reply, deps);
    if (!consented) return;

    const { id } = request.params as { id: string };
    const existing = await deps.repo.findMedicationListByIdAndUser(id, user.id);
    if (!existing) {
      return reply.code(404).send({
        codigo: 'LISTA_NAO_ENCONTRADA',
        erro: 'Lista de medicamentos nao encontrada.',
      });
    }

    const body = (request.body ?? {}) as Record<string, unknown>;
    const nome = typeof body.nome === 'string' ? body.nome.trim() : '';
    if (nome.length < 2 || nome.length > 80) {
      return reply.code(400).send({
        codigo: 'VALIDACAO',
        erro: 'Campo nome da lista deve ter entre 2 e 80 caracteres.',
      });
    }

    const parsedItems = parseListItems(body.itens ?? []);
    if (!parsedItems.ok) {
      return reply.code(400).send({
        codigo: 'VALIDACAO',
        erro: parsedItems.erro,
      });
    }

    const policy = getPlanPolicy(user.plano);
    if (parsedItems.itens.length > policy.maxMedicamentosPorLista) {
      return reply.code(403).send({
        codigo: 'LIMITE_PLANO_MEDICAMENTOS_POR_LISTA',
        erro: `Limite de medicamentos por lista atingido para o plano ${policy.nome} (${policy.maxMedicamentosPorLista}).`,
        plano: policy.codigo,
        limite: policy.maxMedicamentosPorLista,
        atual: parsedItems.itens.length,
        alertas_graves_sempre_gratuitos: policy.alertasGravesLiberados,
      });
    }

    const invalidIds = await validateMedicationsInOwnBase(
      deps.repo,
      parsedItems.itens,
    );
    if (invalidIds.length > 0) {
      return reply.code(400).send({
        codigo: 'MEDICAMENTO_FORA_DA_BASE_PROPRIA',
        erro: 'A lista aceita somente medicamentos cadastrados na base propria estruturada.',
        ids_invalidos: invalidIds,
        base_conhecimento: knowledgeBaseMeta(),
      });
    }

    const updated = await deps.repo.updateMedicationList({
      id,
      userId: user.id,
      nome,
      itens: encryptItems(user.id, id, parsedItems.itens, deps.cipher),
    });

    if (!updated) {
      return reply.code(404).send({
        codigo: 'LISTA_NAO_ENCONTRADA',
        erro: 'Lista de medicamentos nao encontrada.',
      });
    }

    return reply.code(200).send({
      lista: serializeList(updated, deps.cipher),
      base_conhecimento: knowledgeBaseMeta(),
    });
  });

  app.delete('/listas-medicamentos/:id', async (request, reply) => {
    const user = await authenticateRequest(request, reply, deps);
    if (!user || !deps.repo) return;

    const { id } = request.params as { id: string };
    const deleted = await deps.repo.deleteMedicationList(id, user.id);
    if (!deleted) {
      return reply.code(404).send({
        codigo: 'LISTA_NAO_ENCONTRADA',
        erro: 'Lista de medicamentos nao encontrada.',
      });
    }

    return reply.code(204).send();
  });
}
