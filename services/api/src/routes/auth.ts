import { createHash, randomUUID } from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import type { ApiEnv } from '../config/env.js';
import { getPlanPolicy, serializePlanPolicy } from '../domain/plans.js';
import type { ApiRepository, UserRecord } from '../repositories/types.js';
import { authenticateRequest } from '../security/authGuard.js';
import { signJwt } from '../security/jwt.js';
import { hashPassword, verifyPassword } from '../security/password.js';

export interface AuthRouteDeps {
  env: ApiEnv;
  repo: ApiRepository | null;
}

function serializeUser(user: UserRecord) {
  const policy = getPlanPolicy(user.plano);
  return {
    id: user.id,
    nome: user.nome,
    email: user.email,
    plano: serializePlanPolicy(policy),
    criado_em: user.createdAt,
  };
}

function isValidEmail(email: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
}

export async function registerAuthRoutes(
  app: FastifyInstance,
  deps: AuthRouteDeps,
): Promise<void> {
  app.post('/auth/cadastro', async (request, reply) => {
    if (!deps.repo) {
      return reply.code(503).send({
        codigo: 'BANCO_NAO_CONFIGURADO',
        erro: 'Banco de dados nao configurado (defina DATABASE_URL).',
      });
    }
    if (!deps.env.jwtSecret) {
      return reply.code(503).send({
        codigo: 'JWT_NAO_CONFIGURADO',
        erro: 'Variavel de ambiente JWT_SECRET nao configurada (Regra 7).',
      });
    }

    const body = (request.body ?? {}) as Record<string, unknown>;
    const nome = typeof body.nome === 'string' ? body.nome.trim() : '';
    const email =
      typeof body.email === 'string' ? body.email.trim().toLowerCase() : '';
    const senha = typeof body.senha === 'string' ? body.senha : '';

    if (nome.length < 2) {
      return reply.code(400).send({
        codigo: 'VALIDACAO',
        erro: 'Nome deve ter pelo menos 2 caracteres.',
      });
    }
    if (!isValidEmail(email)) {
      return reply.code(400).send({
        codigo: 'VALIDACAO',
        erro: 'Informe um e-mail valido.',
      });
    }
    if (senha.length < 8) {
      return reply.code(400).send({
        codigo: 'VALIDACAO',
        erro: 'Senha deve ter pelo menos 8 caracteres.',
      });
    }

    const existing = await deps.repo.findUserByEmail(email);
    if (existing) {
      return reply.code(409).send({
        codigo: 'EMAIL_JA_CADASTRADO',
        erro: 'Ja existe uma conta cadastrada com este e-mail.',
      });
    }

    const senhaHash = await hashPassword(senha);
    const user = await deps.repo.createUser({
      id: randomUUID(),
      nome,
      email,
      senhaHash,
      // Contas novas sempre iniciam no plano gratuito (sem auto-escalonamento)
      plano: 'gratuito',
    });

    let consentimento = null;
    if (body.consentimento_lgpd && typeof body.consentimento_lgpd === 'object') {
      const lgpd = body.consentimento_lgpd as Record<string, unknown>;
      if (typeof lgpd.aceito === 'boolean') {
        const termoVersao =
          typeof lgpd.termo_versao === 'string' && lgpd.termo_versao.trim()
            ? lgpd.termo_versao.trim()
            : deps.env.lgpdCurrentTermsVersion;
        const nowIso = new Date().toISOString();
        const ipHash = request.ip
          ? createHash('sha256').update(request.ip).digest('hex')
          : null;
        const userAgent =
          typeof request.headers['user-agent'] === 'string'
            ? request.headers['user-agent']
            : null;

        const saved = await deps.repo.createLgpdConsent({
          id: randomUUID(),
          userId: user.id,
          termoVersao,
          finalidade: 'tratamento_dados_saude_informativo',
          aceito: lgpd.aceito,
          aceitoEm: nowIso,
          revogadoEm: lgpd.aceito ? null : nowIso,
          ipHash,
          userAgent,
        });

        consentimento = {
          id: saved.id,
          termo_versao: saved.termoVersao,
          finalidade: saved.finalidade,
          aceito: saved.aceito,
          aceito_em: saved.aceitoEm,
          revogado_em: saved.revogadoEm,
        };
      }
    }

    const token = signJwt(
      { sub: user.id, email: user.email },
      deps.env.jwtSecret,
      deps.env.jwtExpiresInSeconds,
    );

    return reply.code(201).send({
      usuario: serializeUser(user),
      consentimento_lgpd: consentimento,
      token,
    });
  });

  app.post('/auth/login', async (request, reply) => {
    if (!deps.repo) {
      return reply.code(503).send({
        codigo: 'BANCO_NAO_CONFIGURADO',
        erro: 'Banco de dados nao configurado (defina DATABASE_URL).',
      });
    }
    if (!deps.env.jwtSecret) {
      return reply.code(503).send({
        codigo: 'JWT_NAO_CONFIGURADO',
        erro: 'Variavel de ambiente JWT_SECRET nao configurada (Regra 7).',
      });
    }

    const body = (request.body ?? {}) as Record<string, unknown>;
    const email =
      typeof body.email === 'string' ? body.email.trim().toLowerCase() : '';
    const senha = typeof body.senha === 'string' ? body.senha : '';

    if (!email || !senha) {
      return reply.code(400).send({
        codigo: 'VALIDACAO',
        erro: 'E-mail e senha sao obrigatorios.',
      });
    }

    const user = await deps.repo.findUserByEmail(email);
    if (!user || !(await verifyPassword(senha, user.senhaHash))) {
      return reply.code(401).send({
        codigo: 'CREDENCIAIS_INVALIDAS',
        erro: 'E-mail ou senha invalidos.',
      });
    }

    const token = signJwt(
      { sub: user.id, email: user.email },
      deps.env.jwtSecret,
      deps.env.jwtExpiresInSeconds,
    );

    return reply.code(200).send({
      usuario: serializeUser(user),
      token,
    });
  });

  app.get('/auth/eu', async (request, reply) => {
    const user = await authenticateRequest(request, reply, deps);
    if (!user || !deps.repo) return;

    const latestConsent = await deps.repo.getLatestLgpdConsentByUser(user.id);
    const consentimentoAtivo =
      Boolean(latestConsent) &&
      latestConsent!.aceito === true &&
      latestConsent!.revogadoEm === null &&
      latestConsent!.termoVersao === deps.env.lgpdCurrentTermsVersion;

    return reply.code(200).send({
      usuario: serializeUser(user),
      lgpd: {
        termo_versao_atual: deps.env.lgpdCurrentTermsVersion,
        consentimento_ativo: consentimentoAtivo,
        ultimo_registro: latestConsent
          ? {
              id: latestConsent.id,
              termo_versao: latestConsent.termoVersao,
              aceito: latestConsent.aceito,
              aceito_em: latestConsent.aceitoEm,
              revogado_em: latestConsent.revogadoEm,
            }
          : null,
      },
    });
  });
}
