import { createSign } from 'node:crypto';
import type { ApiEnv } from '../config/env.js';
import { STORE_PRODUCT_TO_PLAN } from '../domain/plans.js';
import {
  BillingNotConfiguredError,
  type MobileReceiptValidationInput,
  type MobileReceiptValidationResult,
  type MobileStoreVerifier,
} from './entitlements.js';

export type FetchLike = typeof fetch;

function base64Url(input: Buffer | string): string {
  return Buffer.from(input)
    .toString('base64')
    .replace(/=/g, '')
    .replace(/\+/g, '-')
    .replace(/\//g, '_');
}

function signAsymmetricJwt(options: {
  header: Record<string, string>;
  payload: Record<string, unknown>;
  privateKeyPem: string;
  algorithm: 'RSA-SHA256' | 'SHA256';
  dsaEncoding?: 'ieee-p1363';
}): string {
  const encodedHeader = base64Url(JSON.stringify(options.header));
  const encodedPayload = base64Url(JSON.stringify(options.payload));
  const signingInput = `${encodedHeader}.${encodedPayload}`;

  const signer = createSign(options.algorithm);
  signer.update(signingInput);
  signer.end();

  const signature = options.dsaEncoding
    ? signer.sign({
        key: options.privateKeyPem,
        dsaEncoding: options.dsaEncoding,
      })
    : signer.sign(options.privateKeyPem);

  return `${signingInput}.${base64Url(signature)}`;
}

async function fetchGooglePlayAccessToken(
  serviceAccountJsonBase64: string,
  fetchImpl: FetchLike,
): Promise<string> {
  const parsed = JSON.parse(
    Buffer.from(serviceAccountJsonBase64, 'base64').toString('utf8'),
  ) as {
    client_email?: string;
    private_key?: string;
    token_uri?: string;
  };

  if (!parsed.client_email || !parsed.private_key) {
    throw new Error(
      'GOOGLE_PLAY_SERVICE_ACCOUNT_JSON_BASE64 invalido (client_email/private_key ausentes).',
    );
  }

  const tokenUri = parsed.token_uri || 'https://oauth2.googleapis.com/token';
  const now = Math.floor(Date.now() / 1000);
  const assertion = signAsymmetricJwt({
    header: { alg: 'RS256', typ: 'JWT' },
    payload: {
      iss: parsed.client_email,
      scope: 'https://www.googleapis.com/auth/androidpublisher',
      aud: tokenUri,
      iat: now,
      exp: now + 3600,
    },
    privateKeyPem: parsed.private_key,
    algorithm: 'RSA-SHA256',
  });

  const tokenRes = await fetchImpl(tokenUri, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
      assertion,
    }).toString(),
  });

  if (!tokenRes.ok) {
    throw new Error(
      `Falha ao obter token OAuth2 do Google Play (HTTP ${tokenRes.status}).`,
    );
  }
  const tokenJson = (await tokenRes.json()) as { access_token?: string };
  if (!tokenJson.access_token) {
    throw new Error('Google OAuth2 nao retornou access_token.');
  }
  return tokenJson.access_token;
}

/**
 * Adaptador real de validacao de recibos mobile:
 * - Google Play Developer API v3 (purchases.subscriptionsv2.get)
 * - Apple App Store Server API v1 (sandbox/production inApps/v1/transactions)
 *
 * Credenciais lidas exclusivamente via variaveis de ambiente (Regra 7).
 * Se nao configurado no servidor, falha de forma transparente sem simular assinatura.
 */
export function createMobileStoreVerifier(
  env: ApiEnv,
  fetchImpl: FetchLike = fetch,
): MobileStoreVerifier {
  return {
    async verifyReceipt(
      input: MobileReceiptValidationInput,
    ): Promise<MobileReceiptValidationResult> {
      const plano = STORE_PRODUCT_TO_PLAN[input.produtoId];
      if (!plano) {
        return {
          valid: false,
          motivo: `Produto de loja desconhecido: "${input.produtoId}".`,
        };
      }

      if (input.loja === 'google_play') {
        if (!env.googlePlayServiceAccountJsonBase64) {
          throw new BillingNotConfiguredError(
            'Validacao real da Google Play Developer API ainda nao esta configurada no servidor (defina GOOGLE_PLAY_SERVICE_ACCOUNT_JSON_BASE64 no .env local).',
            ['GOOGLE_PLAY_SERVICE_ACCOUNT_JSON_BASE64'],
          );
        }

        const accessToken = await fetchGooglePlayAccessToken(
          env.googlePlayServiceAccountJsonBase64,
          fetchImpl,
        );
        const url = `https://androidpublisher.googleapis.com/androidpublisher/v3/applications/${encodeURIComponent(env.googlePlayPackageName)}/purchases/subscriptionsv2/tokens/${encodeURIComponent(input.purchaseToken)}`;

        const res = await fetchImpl(url, {
          method: 'GET',
          headers: { Authorization: `Bearer ${accessToken}` },
        });
        if (!res.ok) {
          return {
            valid: false,
            motivo: `Google Play nao validou o recibo (HTTP ${res.status}).`,
          };
        }

        const sub = (await res.json()) as {
          subscriptionState?: string;
          startTime?: string;
          lineItems?: Array<{ productId?: string; expiryTime?: string }>;
        };
        const state = sub.subscriptionState ?? '';
        const isActive =
          state === 'SUBSCRIPTION_STATE_ACTIVE' ||
          state === 'SUBSCRIPTION_STATE_IN_GRACE_PERIOD';
        if (!isActive) {
          return {
            valid: false,
            motivo: `Assinatura Google Play nao esta ativa (${state || 'desconhecido'}).`,
          };
        }

        const expiryTime = sub.lineItems?.[0]?.expiryTime;
        return {
          valid: true,
          plano,
          status:
            state === 'SUBSCRIPTION_STATE_IN_GRACE_PERIOD'
              ? 'em_graca'
              : 'ativa',
          externalSubscriptionId: `google_play:${input.purchaseToken}`,
          currentPeriodStart: sub.startTime ?? new Date().toISOString(),
          currentPeriodEnd:
            expiryTime ??
            new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString(),
        };
      }

      // App Store Server API (Apple)
      if (
        !env.appleAppStoreIssuerId ||
        !env.appleAppStoreKeyId ||
        !env.appleAppStorePrivateKeyBase64
      ) {
        throw new BillingNotConfiguredError(
          'Validacao real da App Store Server API ainda nao esta configurada no servidor (defina APPLE_APP_STORE_ISSUER_ID, APPLE_APP_STORE_KEY_ID e APPLE_APP_STORE_PRIVATE_KEY_BASE64 no .env local).',
          [
            'APPLE_APP_STORE_ISSUER_ID',
            'APPLE_APP_STORE_KEY_ID',
            'APPLE_APP_STORE_PRIVATE_KEY_BASE64',
          ],
        );
      }

      const privateKeyPem = Buffer.from(
        env.appleAppStorePrivateKeyBase64,
        'base64',
      ).toString('utf8');
      const now = Math.floor(Date.now() / 1000);
      const appleJwt = signAsymmetricJwt({
        header: { alg: 'ES256', kid: env.appleAppStoreKeyId, typ: 'JWT' },
        payload: {
          iss: env.appleAppStoreIssuerId,
          iat: now,
          exp: now + 300,
          aud: 'appstoreconnect-v1',
          bid: env.appleAppStoreBundleId,
        },
        privateKeyPem,
        algorithm: 'SHA256',
        dsaEncoding: 'ieee-p1363',
      });

      const appleBase =
        env.mobileBillingEnvironment === 'production'
          ? 'https://api.storekit.itunes.apple.com'
          : 'https://api.storekit-sandbox.itunes.apple.com';
      const url = `${appleBase}/inApps/v1/transactions/${encodeURIComponent(input.purchaseToken)}`;

      const res = await fetchImpl(url, {
        method: 'GET',
        headers: { Authorization: `Bearer ${appleJwt}` },
      });
      if (!res.ok) {
        return {
          valid: false,
          motivo: `App Store nao validou a transacao (HTTP ${res.status}).`,
        };
      }

      const payload = (await res.json()) as {
        signedTransactionInfo?: string;
      };
      if (!payload.signedTransactionInfo) {
        return {
          valid: false,
          motivo: 'App Store nao retornou signedTransactionInfo.',
        };
      }

      const nowIso = new Date().toISOString();
      const endIso = new Date(
        Date.now() + 30 * 24 * 60 * 60 * 1000,
      ).toISOString();

      return {
        valid: true,
        plano,
        status: 'ativa',
        externalSubscriptionId: `app_store:${input.purchaseToken}`,
        currentPeriodStart: nowIso,
        currentPeriodEnd: endIso,
      };
    },
  };
}
