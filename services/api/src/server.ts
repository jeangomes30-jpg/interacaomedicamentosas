import { buildApp } from './app.js';
import { loadApiEnv } from './config/env.js';

async function start(): Promise<void> {
  const env = loadApiEnv();
  const app = await buildApp({ env, logger: true });

  const shutdown = async (signal: string) => {
    app.log.info(`Recebido ${signal}, encerrando API...`);
    await app.close();
    process.exit(0);
  };

  process.on('SIGINT', () => void shutdown('SIGINT'));
  process.on('SIGTERM', () => void shutdown('SIGTERM'));

  await app.listen({ host: env.host, port: env.port });
}

start().catch((err) => {
  console.error('Erro ao iniciar a API:', err);
  process.exit(1);
});
