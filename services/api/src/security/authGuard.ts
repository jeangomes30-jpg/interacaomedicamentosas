import type { FastifyReply, FastifyRequest } from 'fastify';
import type { ApiEnv } from '../config/env.js';
import type { ApiRepository, UserRecord } from '../repositories/types.js';
import { verifyJwt } from './jwt.js';

export interface RouteAuthDeps {
  env: ApiEnv;
  repo: ApiRepository | null;
}

export async function authenticateRequest(
  request: FastifyRequest,
  reply: FastifyReply,
  deps: RouteAuthDeps,
): Promise<UserRecord | null> {
  if (!deps.repo) {
    await reply.code(503).send({
      codigo: 'BANCO_NAO_CONFIGURADO',
      erro: 'Banco de dados nao configurado (defina DATABASE_URL).',
    });
    return null;
  }

  if (!deps.env.jwtSecret) {
    await reply.code(503).send({
      codigo: 'JWT_NAO_CONFIGURADO',
      erro: 'Variavel de ambiente JWT_SECRET nao configurada (Regra 7).',
    });
    return null;
  }

  const header = request.headers.authorization;
  if (!header || !header.startsWith('Bearer ')) {
    await reply.code(401).send({
      codigo: 'NAO_AUTENTICADO',
      erro: 'Token Bearer obrigatorio no cabecalho Authorization.',
    });
    return null;
  }

  const token = header.slice('Bearer '.length).trim();
  const payload = verifyJwt(token, deps.env.jwtSecret);
  if (!payload) {
    await reply.code(401).send({
      codigo: 'TOKEN_INVALIDO',
      erro: 'Token de autenticacao invalido ou expirado.',
    });
    return null;
  }

  const user = await deps.repo.findUserById(payload.sub);
  if (!user) {
    await reply.code(401).send({
      codigo: 'USUARIO_NAO_ENCONTRADO',
      erro: 'Usuario associado ao token nao foi encontrado.',
    });
    return null;
  }

  return user;
}

export async function requireActiveLgpdConsent(
  userId: string,
  reply: FastifyReply,
  deps: RouteAuthDeps,
): Promise<boolean> {
  if (!deps.repo) {
    await reply.code(503).send({
      codigo: 'BANCO_NAO_CONFIGURADO',
      erro: 'Banco de dados nao configurado (defina DATABASE_URL).',
    });
    return false;
  }

  const latest = await deps.repo.getLatestLgpdConsentByUser(userId);
  const isActive =
    Boolean(latest) &&
    latest!.aceito === true &&
    latest!.revogadoEm === null &&
    latest!.termoVersao === deps.env.lgpdCurrentTermsVersion;

  if (!isActive) {
    await reply.code(403).send({
      codigo: 'CONSENTIMENTO_LGPD_OBRIGATORIO',
      erro: 'E necessario registrar consentimento LGPD ativo para a versao atual do termo antes de armazenar dados de saude.',
      termo_versao_atual: deps.env.lgpdCurrentTermsVersion,
    });
    return false;
  }

  return true;
}
