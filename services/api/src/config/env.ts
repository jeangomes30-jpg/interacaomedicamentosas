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

export interface ApiEnv {
  host: string;
  port: number;
  corsOrigin: string;
  databaseUrl: string | null;
  databaseSsl: boolean;
  jwtSecret: string | null;
  jwtExpiresInSeconds: number;
  healthEncryptionKey: string | null;
  billingMobileWebhookSecret: string | null;
  billingWebWebhookSecret: string | null;
  billingWebCheckoutBaseUrl: string;
  lgpdCurrentTermsVersion: string;
  knowledgeBaseSource: string;
  knowledgeBaseVersion: string;
}

export function loadApiEnv(raw: NodeJS.ProcessEnv = process.env): ApiEnv {
  const rawPort = raw.API_PORT ?? raw.PORT ?? '3333';
  const parsedPort = Number.parseInt(rawPort, 10);

  if (Number.isNaN(parsedPort) || parsedPort < 0 || parsedPort > 65535) {
    throw new Error(`API_PORT invalida: "${rawPort}"`);
  }

  const rawJwtExp = raw.JWT_EXPIRES_IN_SECONDS ?? '86400';
  const jwtExpiresInSeconds = Number.parseInt(rawJwtExp, 10);
  if (Number.isNaN(jwtExpiresInSeconds) || jwtExpiresInSeconds <= 0) {
    throw new Error(`JWT_EXPIRES_IN_SECONDS invalido: "${rawJwtExp}"`);
  }

  const databaseUrl = raw.DATABASE_URL?.trim() || null;
  const databaseSsl =
    raw.DATABASE_SSL !== undefined
      ? raw.DATABASE_SSL.toLowerCase() === 'true'
      : Boolean(databaseUrl && /sslmode=require/i.test(databaseUrl));

  // Regra 7: segredos exclusivamente em variaveis de ambiente, sem fallback hardcoded
  const jwtSecret = raw.JWT_SECRET?.trim() || null;
  const healthEncryptionKey = raw.HEALTH_ENCRYPTION_KEY?.trim() || null;
  const billingMobileWebhookSecret =
    raw.BILLING_MOBILE_WEBHOOK_SECRET?.trim() || null;
  const billingWebWebhookSecret =
    raw.BILLING_WEB_WEBHOOK_SECRET?.trim() || null;

  return {
    host: raw.API_HOST?.trim() || '0.0.0.0',
    port: parsedPort,
    corsOrigin: raw.CORS_ORIGIN?.trim() || '*',
    databaseUrl,
    databaseSsl,
    jwtSecret,
    jwtExpiresInSeconds,
    healthEncryptionKey,
    billingMobileWebhookSecret,
    billingWebWebhookSecret,
    billingWebCheckoutBaseUrl:
      raw.BILLING_WEB_CHECKOUT_BASE_URL?.trim() ||
      'https://pagamento.exemplo.ficticio/checkout',
    lgpdCurrentTermsVersion: raw.LGPD_CURRENT_TERMS_VERSION?.trim() || '1.0.0',
    knowledgeBaseSource:
      raw.KNOWLEDGE_BASE_SOURCE?.trim() || 'Base Propria InteracaoMed',
    knowledgeBaseVersion:
      raw.KNOWLEDGE_BASE_VERSION?.trim() || '0.3.0-motor-ficticio',
  };
}
