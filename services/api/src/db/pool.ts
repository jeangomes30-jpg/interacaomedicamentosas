import { Pool } from 'pg';
import type { ApiEnv } from '../config/env.js';

export type DatabaseStatus = 'conectado' | 'desconectado' | 'nao_configurado';

export interface DatabaseHealth {
  configurado: boolean;
  status: DatabaseStatus;
  latencia_ms: number | null;
  detalhe?: string;
}

export interface DatabaseClient {
  pool: Pool | null;
  checkHealth: () => Promise<DatabaseHealth>;
  close: () => Promise<void>;
}

export function createDatabaseClient(env: ApiEnv): DatabaseClient {
  if (!env.databaseUrl) {
    return {
      pool: null,
      async checkHealth(): Promise<DatabaseHealth> {
        return {
          configurado: false,
          status: 'nao_configurado',
          latencia_ms: null,
          detalhe: 'Variavel de ambiente DATABASE_URL nao definida.',
        };
      },
      async close(): Promise<void> {
        // Sem pool aberto
      },
    };
  }

  const pool = new Pool({
    connectionString: env.databaseUrl,
    ssl: env.databaseSsl ? { rejectUnauthorized: false } : undefined,
    connectionTimeoutMillis: 3000,
    idleTimeoutMillis: 10000,
    max: 5,
  });

  return {
    pool,
    async checkHealth(): Promise<DatabaseHealth> {
      const startedAt = Date.now();
      try {
        await pool.query('SELECT 1 AS ok');
        return {
          configurado: true,
          status: 'conectado',
          latencia_ms: Date.now() - startedAt,
        };
      } catch {
        // Nunca expor string de conexao ou detalhes sensiveis (Regra 7)
        return {
          configurado: true,
          status: 'desconectado',
          latencia_ms: Date.now() - startedAt,
          detalhe: 'Nao foi possivel estabelecer conexao com o PostgreSQL.',
        };
      }
    },
    async close(): Promise<void> {
      await pool.end();
    },
  };
}
