import type { FastifyInstance } from 'fastify';
import type { ApiEnv } from '../config/env.js';
import type { DatabaseClient } from '../db/pool.js';

export interface SaudeRouteDeps {
  db: DatabaseClient;
  env: ApiEnv;
}

export async function registerSaudeRoute(
  app: FastifyInstance,
  deps: SaudeRouteDeps,
): Promise<void> {
  app.get('/saude', async (_request, reply) => {
    const dbHealth = await deps.db.checkHealth();
    const isHealthy = dbHealth.status === 'conectado';

    const payload = {
      status: isHealthy ? 'ok' : 'degradado',
      servico: 'interacaomed-api',
      timestamp: new Date().toISOString(),
      banco_de_dados: dbHealth,
      base_conhecimento: {
        fonte: deps.env.knowledgeBaseSource,
        versao: deps.env.knowledgeBaseVersion,
      },
    };

    return reply.code(isHealthy ? 200 : 503).send(payload);
  });
}
