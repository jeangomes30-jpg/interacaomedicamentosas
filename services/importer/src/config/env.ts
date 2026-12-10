import { existsSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';

const __dirname = dirname(fileURLToPath(import.meta.url));
const serviceEnvPath = resolve(__dirname, '../../.env');
const rootEnvPath = resolve(__dirname, '../../../../.env');

if (existsSync(rootEnvPath)) {
  dotenv.config({ path: rootEnvPath });
}
if (existsSync(serviceEnvPath)) {
  dotenv.config({ path: serviceEnvPath, override: true });
}

export interface ImporterEnv {
  databaseUrl: string;
  databaseSsl: boolean;
}

export function loadImporterEnv(raw: NodeJS.ProcessEnv = process.env): ImporterEnv {
  const databaseUrl = raw.DATABASE_URL?.trim();
  if (!databaseUrl) {
    throw new Error(
      'Variavel de ambiente DATABASE_URL obrigatoria para o importer (Regra 7 de REGRAS.md).',
    );
  }

  const databaseSsl =
    raw.DATABASE_SSL !== undefined
      ? raw.DATABASE_SSL.toLowerCase() === 'true'
      : /sslmode=require/i.test(databaseUrl);

  return { databaseUrl, databaseSsl };
}
