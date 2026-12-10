import cors from '@fastify/cors';
import Fastify, { type FastifyInstance } from 'fastify';
import type {
  MobileStoreVerifier,
  WebBillingGateway,
} from './billing/entitlements.js';
import { loadApiEnv, type ApiEnv } from './config/env.js';
import { createDatabaseClient, type DatabaseClient } from './db/pool.js';
import { PostgresApiRepository } from './repositories/postgres.js';
import type { ApiRepository } from './repositories/types.js';
import { registerBillingRoutes } from './routes/assinaturas.js';
import { registerAuthRoutes } from './routes/auth.js';
import { registerInteractionRoutes } from './routes/interacoes.js';
import { registerLgpdRoutes } from './routes/lgpd.js';
import { registerMedicationListRoutes } from './routes/listasMedicamentos.js';
import { registerMedicationRoutes } from './routes/medicamentos.js';
import { registerHealthProfileRoutes } from './routes/perfisSaude.js';
import { registerSaudeRoute } from './routes/saude.js';
import { HealthFieldCipher } from './security/encryption.js';

export interface BuildAppOptions {
  env?: ApiEnv;
  db?: DatabaseClient;
  repo?: ApiRepository | null;
  mobileVerifier?: MobileStoreVerifier;
  webGateway?: WebBillingGateway;
  logger?: boolean;
}

export async function buildApp(
  options: BuildAppOptions = {},
): Promise<FastifyInstance> {
  const env = options.env ?? loadApiEnv();
  const db = options.db ?? createDatabaseClient(env);
  const repo =
    options.repo !== undefined
      ? options.repo
      : db.pool
        ? new PostgresApiRepository(db.pool)
        : null;
  const cipher = env.healthEncryptionKey
    ? new HealthFieldCipher(env.healthEncryptionKey)
    : null;

  const app = Fastify({
    logger: options.logger ?? false,
  });

  await app.register(cors, {
    origin: env.corsOrigin === '*' ? true : env.corsOrigin.split(','),
  });

  await registerSaudeRoute(app, { db, env });
  await registerAuthRoutes(app, { env, repo });
  await registerLgpdRoutes(app, { env, repo });
  await registerBillingRoutes(app, {
    env,
    repo,
    mobileVerifier: options.mobileVerifier,
    webGateway: options.webGateway,
  });
  await registerHealthProfileRoutes(app, { env, repo, cipher });
  await registerMedicationRoutes(app, { env, repo });
  await registerMedicationListRoutes(app, { env, repo, cipher });
  await registerInteractionRoutes(app, { env, repo, cipher });

  app.addHook('onClose', async () => {
    await db.close();
  });

  return app;
}
