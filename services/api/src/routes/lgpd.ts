import { createHash, randomUUID } from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import type { ApiEnv } from '../config/env.js';
import type { ApiRepository, LgpdConsentRecord } from '../repositories/types.js';
import { authenticateRequest } from '../security/authGuard.js';

export interface LgpdRouteDeps {
  env: ApiEnv;
  repo: ApiRepository | null;
}

function serializeConsent(record: LgpdConsentRecord) {
  return {
    id: record.id,
    termo_versao: record.termoVersao,
    finalidade: record.finalidade,
    aceito: record.aceito,
    aceito_em: record.aceitoEm,
    revogado_em: record.revogadoEm,
  };
}

export async function registerLgpdRoutes(
  app: FastifyInstance,
  deps: LgpdRouteDeps,
): Promise<void> {
  app.post('/lgpd/consentimentos', async (request, reply) => {
    const user = await authenticateRequest(request, reply, deps);
    if (!user || !deps.repo) return;

    const body = (request.body ?? {}) as Record<string, unknown>;
    const termoVersao =
      typeof body.termo_versao === 'string' ? body.termo_versao.trim() : '';
    const aceito = body.aceito;
    const finalidade =
      typeof body.finalidade === 'string' && body.finalidade.trim()
        ? body.finalidade.trim()
        : 'tratamento_dados_saude_informativo';

    if (!termoVersao) {
      return reply.code(400).send({
        codigo: 'VALIDACAO',
        erro: 'Campo termo_versao e obrigatorio.',
      });
    }
    if (typeof aceito !== 'boolean') {
      return reply.code(400).send({
        codigo: 'VALIDACAO',
        erro: 'Campo aceito deve ser booleano (true ou false).',
      });
    }

    const nowIso = new Date().toISOString();
    const ipHash = request.ip
      ? createHash('sha256').update(request.ip).digest('hex')
      : null;
    const userAgent =
      typeof request.headers['user-agent'] === 'string'
        ? request.headers['user-agent']
        : null;

    const record = await deps.repo.createLgpdConsent({
      id: randomUUID(),
      userId: user.id,
      termoVersao,
      finalidade,
      aceito,
      aceitoEm: nowIso,
      revogadoEm: aceito ? null : nowIso,
      ipHash,
      userAgent,
    });

    return reply.code(201).send({
      consentimento: serializeConsent(record),
      termo_versao_atual: deps.env.lgpdCurrentTermsVersion,
    });
  });

  app.get('/lgpd/consentimentos', async (request, reply) => {
    const user = await authenticateRequest(request, reply, deps);
    if (!user || !deps.repo) return;

    const history = await deps.repo.listLgpdConsentsByUser(user.id);
    const latest = history[0] ?? null;
    const ativo =
      Boolean(latest) &&
      latest!.aceito === true &&
      latest!.revogadoEm === null &&
      latest!.termoVersao === deps.env.lgpdCurrentTermsVersion;

    return reply.code(200).send({
      termo_versao_atual: deps.env.lgpdCurrentTermsVersion,
      ativo,
      ultimo_consentimento: latest ? serializeConsent(latest) : null,
      historico: history.map(serializeConsent),
    });
  });
}
