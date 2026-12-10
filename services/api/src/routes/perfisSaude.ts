import { randomUUID } from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import type { ApiEnv } from '../config/env.js';
import { getPlanPolicy } from '../domain/plans.js';
import type {
  ApiRepository,
  EncryptedHealthProfileRecord,
} from '../repositories/types.js';
import {
  authenticateRequest,
  requireActiveLgpdConsent,
} from '../security/authGuard.js';
import {
  ENCRYPTION_VERSION,
  type HealthFieldCipher,
} from '../security/encryption.js';

export interface HealthProfileRouteDeps {
  env: ApiEnv;
  repo: ApiRepository | null;
  cipher: HealthFieldCipher | null;
}

const VALID_GESTACAO = new Set([
  'nao',
  'gestante',
  'lactante',
  'nao_informado',
]);

function fieldAad(userId: string, profileId: string, field: string): string {
  return `hp:${userId}:${profileId}:${field}`;
}

export interface DecryptedHealthProfile {
  id: string;
  apelido: string;
  idade: number | null;
  alergias: string[];
  condicoes: string[];
  observacoes_saude: string;
  gestante_ou_lactante: 'nao' | 'gestante' | 'lactante' | 'nao_informado';
  criptografia: string;
  criado_em: string;
  atualizado_em: string;
}

export function decryptProfile(
  record: EncryptedHealthProfileRecord,
  cipher: HealthFieldCipher,
): DecryptedHealthProfile {
  const idade = record.idadeEnc
    ? cipher.decryptJson<number | null>(
        record.idadeEnc,
        fieldAad(record.userId, record.id, 'idade'),
      )
    : null;

  return {
    id: record.id,
    apelido: record.apelido,
    idade,
    alergias: cipher.decryptJson<string[]>(
      record.alergiasEnc,
      fieldAad(record.userId, record.id, 'alergias'),
    ),
    condicoes: cipher.decryptJson<string[]>(
      record.condicoesEnc,
      fieldAad(record.userId, record.id, 'condicoes'),
    ),
    observacoes_saude: cipher.decryptString(
      record.observacoesSaudeEnc,
      fieldAad(record.userId, record.id, 'observacoes_saude'),
    ),
    gestante_ou_lactante: cipher.decryptString(
      record.gestanteOuLactanteEnc,
      fieldAad(record.userId, record.id, 'gestante_ou_lactante'),
    ) as 'nao' | 'gestante' | 'lactante' | 'nao_informado',
    criptografia: record.encryptionVersion,
    criado_em: record.createdAt,
    atualizado_em: record.updatedAt,
  };
}

function parseProfilePayload(body: Record<string, unknown>):
  | {
      ok: true;
      data: {
        apelido: string;
        idade: number | null;
        alergias: string[];
        condicoes: string[];
        observacoesSaude: string;
        gestanteOuLactante: string;
      };
    }
  | { ok: false; erro: string } {
  const apelido = typeof body.apelido === 'string' ? body.apelido.trim() : '';
  if (apelido.length < 2 || apelido.length > 80) {
    return {
      ok: false,
      erro: 'Campo apelido deve ter entre 2 e 80 caracteres.',
    };
  }

  let idade: number | null = null;
  if (body.idade !== undefined && body.idade !== null) {
    if (
      typeof body.idade !== 'number' ||
      !Number.isInteger(body.idade) ||
      body.idade < 0 ||
      body.idade > 130
    ) {
      return {
        ok: false,
        erro: 'Campo idade deve ser um numero inteiro entre 0 e 130 ou nulo.',
      };
    }
    idade = body.idade;
  }

  const rawAlergias = body.alergias ?? [];
  if (
    !Array.isArray(rawAlergias) ||
    !rawAlergias.every((item) => typeof item === 'string')
  ) {
    return { ok: false, erro: 'Campo alergias deve ser uma lista de textos.' };
  }

  const rawCondicoes = body.condicoes ?? [];
  if (
    !Array.isArray(rawCondicoes) ||
    !rawCondicoes.every((item) => typeof item === 'string')
  ) {
    return { ok: false, erro: 'Campo condicoes deve ser uma lista de textos.' };
  }

  const observacoesSaude =
    body.observacoes_saude === undefined
      ? ''
      : typeof body.observacoes_saude === 'string'
        ? body.observacoes_saude.trim()
        : null;
  if (observacoesSaude === null) {
    return { ok: false, erro: 'Campo observacoes_saude deve ser texto.' };
  }

  const gestanteOuLactante =
    body.gestante_ou_lactante === undefined
      ? 'nao_informado'
      : typeof body.gestante_ou_lactante === 'string'
        ? body.gestante_ou_lactante.trim()
        : '';
  if (!VALID_GESTACAO.has(gestanteOuLactante)) {
    return {
      ok: false,
      erro: 'Campo gestante_ou_lactante deve ser nao, gestante, lactante ou nao_informado.',
    };
  }

  return {
    ok: true,
    data: {
      apelido,
      idade,
      alergias: rawAlergias.map((s) => s.trim()).filter(Boolean),
      condicoes: rawCondicoes.map((s) => s.trim()).filter(Boolean),
      observacoesSaude,
      gestanteOuLactante,
    },
  };
}

export async function registerHealthProfileRoutes(
  app: FastifyInstance,
  deps: HealthProfileRouteDeps,
): Promise<void> {
  app.get('/perfis-saude', async (request, reply) => {
    const user = await authenticateRequest(request, reply, deps);
    if (!user || !deps.repo) return;
    if (!deps.cipher) {
      return reply.code(503).send({
        codigo: 'CRIPTOGRAFIA_NAO_CONFIGURADA',
        erro: 'Variavel de ambiente HEALTH_ENCRYPTION_KEY nao configurada (Regra 7).',
      });
    }

    const records = await deps.repo.listHealthProfilesByUser(user.id);
    const policy = getPlanPolicy(user.plano);

    return reply.code(200).send({
      perfis: records.map((r) => decryptProfile(r, deps.cipher!)),
      cota: {
        plano: policy.codigo,
        limite: policy.maxPerfisSaude,
        utilizado: records.length,
        alertas_graves_sempre_gratuitos: policy.alertasGravesLiberados,
      },
    });
  });

  app.get('/perfis-saude/:id', async (request, reply) => {
    const user = await authenticateRequest(request, reply, deps);
    if (!user || !deps.repo) return;
    if (!deps.cipher) {
      return reply.code(503).send({
        codigo: 'CRIPTOGRAFIA_NAO_CONFIGURADA',
        erro: 'Variavel de ambiente HEALTH_ENCRYPTION_KEY nao configurada (Regra 7).',
      });
    }

    const { id } = request.params as { id: string };
    const record = await deps.repo.findHealthProfileByIdAndUser(id, user.id);
    if (!record) {
      return reply.code(404).send({
        codigo: 'PERFIL_NAO_ENCONTRADO',
        erro: 'Perfil de saude nao encontrado.',
      });
    }

    return reply.code(200).send({
      perfil: decryptProfile(record, deps.cipher),
    });
  });

  app.post('/perfis-saude', async (request, reply) => {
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

    const parsed = parseProfilePayload(
      (request.body ?? {}) as Record<string, unknown>,
    );
    if (!parsed.ok) {
      return reply.code(400).send({ codigo: 'VALIDACAO', erro: parsed.erro });
    }

    const policy = getPlanPolicy(user.plano);
    const currentCount = await deps.repo.countHealthProfilesByUser(user.id);
    if (currentCount >= policy.maxPerfisSaude) {
      return reply.code(403).send({
        codigo: 'LIMITE_PLANO_PERFIS_SAUDE',
        erro: `Limite de perfis de saude atingido para o plano ${policy.nome} (${policy.maxPerfisSaude}).`,
        plano: policy.codigo,
        limite: policy.maxPerfisSaude,
        atual: currentCount,
        alertas_graves_sempre_gratuitos: policy.alertasGravesLiberados,
      });
    }

    const profileId = randomUUID();
    const saved = await deps.repo.createHealthProfile({
      id: profileId,
      userId: user.id,
      apelido: parsed.data.apelido,
      idadeEnc:
        parsed.data.idade !== null
          ? deps.cipher.encryptJson(
              parsed.data.idade,
              fieldAad(user.id, profileId, 'idade'),
            )
          : null,
      alergiasEnc: deps.cipher.encryptJson(
        parsed.data.alergias,
        fieldAad(user.id, profileId, 'alergias'),
      ),
      condicoesEnc: deps.cipher.encryptJson(
        parsed.data.condicoes,
        fieldAad(user.id, profileId, 'condicoes'),
      ),
      observacoesSaudeEnc: deps.cipher.encryptString(
        parsed.data.observacoesSaude,
        fieldAad(user.id, profileId, 'observacoes_saude'),
      ),
      gestanteOuLactanteEnc: deps.cipher.encryptString(
        parsed.data.gestanteOuLactante,
        fieldAad(user.id, profileId, 'gestante_ou_lactante'),
      ),
      encryptionVersion: ENCRYPTION_VERSION,
    });

    return reply.code(201).send({
      perfil: decryptProfile(saved, deps.cipher),
      cota: {
        plano: policy.codigo,
        limite: policy.maxPerfisSaude,
        utilizado: currentCount + 1,
        alertas_graves_sempre_gratuitos: policy.alertasGravesLiberados,
      },
    });
  });

  app.put('/perfis-saude/:id', async (request, reply) => {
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
    const existing = await deps.repo.findHealthProfileByIdAndUser(id, user.id);
    if (!existing) {
      return reply.code(404).send({
        codigo: 'PERFIL_NAO_ENCONTRADO',
        erro: 'Perfil de saude nao encontrado.',
      });
    }

    const parsed = parseProfilePayload(
      (request.body ?? {}) as Record<string, unknown>,
    );
    if (!parsed.ok) {
      return reply.code(400).send({ codigo: 'VALIDACAO', erro: parsed.erro });
    }

    const updated = await deps.repo.updateHealthProfile({
      id,
      userId: user.id,
      apelido: parsed.data.apelido,
      idadeEnc:
        parsed.data.idade !== null
          ? deps.cipher.encryptJson(
              parsed.data.idade,
              fieldAad(user.id, id, 'idade'),
            )
          : null,
      alergiasEnc: deps.cipher.encryptJson(
        parsed.data.alergias,
        fieldAad(user.id, id, 'alergias'),
      ),
      condicoesEnc: deps.cipher.encryptJson(
        parsed.data.condicoes,
        fieldAad(user.id, id, 'condicoes'),
      ),
      observacoesSaudeEnc: deps.cipher.encryptString(
        parsed.data.observacoesSaude,
        fieldAad(user.id, id, 'observacoes_saude'),
      ),
      gestanteOuLactanteEnc: deps.cipher.encryptString(
        parsed.data.gestanteOuLactante,
        fieldAad(user.id, id, 'gestante_ou_lactante'),
      ),
      encryptionVersion: ENCRYPTION_VERSION,
    });

    if (!updated) {
      return reply.code(404).send({
        codigo: 'PERFIL_NAO_ENCONTRADO',
        erro: 'Perfil de saude nao encontrado.',
      });
    }

    return reply.code(200).send({
      perfil: decryptProfile(updated, deps.cipher),
    });
  });

  app.delete('/perfis-saude/:id', async (request, reply) => {
    const user = await authenticateRequest(request, reply, deps);
    if (!user || !deps.repo) return;

    const { id } = request.params as { id: string };
    const deleted = await deps.repo.deleteHealthProfile(id, user.id);
    if (!deleted) {
      return reply.code(404).send({
        codigo: 'PERFIL_NAO_ENCONTRADO',
        erro: 'Perfil de saude nao encontrado.',
      });
    }

    return reply.code(204).send();
  });
}
