import assert from 'node:assert/strict';
import { generateKeyPairSync, randomBytes } from 'node:crypto';
import test from 'node:test';
import { buildApp } from '../../services/api/dist/app.js';
import { createAsaasWebBillingGateway } from '../../services/api/dist/billing/asaasGateway.js';
import { createMobileStoreVerifier } from '../../services/api/dist/billing/mobileStores.js';
import { loadApiEnv } from '../../services/api/dist/config/env.js';
import { InMemoryApiRepository } from '../../services/api/dist/repositories/memory.js';

function createBaseEnv(overrides = {}) {
  return loadApiEnv({
    API_HOST: '127.0.0.1',
    API_PORT: '0',
    CORS_ORIGIN: '*',
    JWT_SECRET: randomBytes(32).toString('hex'),
    JWT_EXPIRES_IN_SECONDS: '3600',
    HEALTH_ENCRYPTION_KEY: randomBytes(32).toString('hex'),
    BILLING_MOBILE_WEBHOOK_SECRET: randomBytes(32).toString('hex'),
    BILLING_WEB_WEBHOOK_SECRET: randomBytes(32).toString('hex'),
    ASAAS_ENVIRONMENT: 'sandbox',
    MOBILE_BILLING_ENVIRONMENT: 'sandbox',
    LGPD_CURRENT_TERMS_VERSION: '1.0.0',
    KNOWLEDGE_BASE_SOURCE: 'Base Propria InteracaoMed',
    KNOWLEDGE_BASE_VERSION: '0.3.0-motor-ficticio',
    ...overrides,
  });
}

async function registerUser(app, email) {
  const res = await app.inject({
    method: 'POST',
    url: '/auth/cadastro',
    payload: {
      nome: 'Usuario Ficticio Sandbox',
      email,
      senha: 'SenhaFicticia#123',
      consentimento_lgpd: { aceito: true, termo_versao: '1.0.0' },
    },
  });
  assert.equal(res.statusCode, 201);
  return res.json();
}

test('Sem credenciais de cobranca no .env, API responde 503 COBRANCA_NAO_CONFIGURADA sem fingir pagamento', async () => {
  const repo = new InMemoryApiRepository();
  const env = createBaseEnv({
    ASAAS_API_KEY: '',
    GOOGLE_PLAY_SERVICE_ACCOUNT_JSON_BASE64: '',
    APPLE_APP_STORE_ISSUER_ID: '',
    APPLE_APP_STORE_KEY_ID: '',
    APPLE_APP_STORE_PRIVATE_KEY_BASE64: '',
  });
  const app = await buildApp({
    env,
    repo,
    db: {
      pool: null,
      async checkHealth() {
        return { configurado: true, status: 'conectado', latencia_ms: 1 };
      },
      async close() {},
    },
  });

  try {
    const { token } = await registerUser(app, 'unconfigured.billing@exemplo.test');
    const auth = { authorization: `Bearer ${token}` };

    const webRes = await app.inject({
      method: 'POST',
      url: '/assinaturas/web/checkout',
      headers: auth,
      payload: { plano: 'premium', metodo: 'pix' },
    });
    assert.equal(webRes.statusCode, 503);
    assert.equal(webRes.json().codigo, 'COBRANCA_NAO_CONFIGURADA');
    assert.equal(webRes.json().alertas_graves_sempre_gratuitos, true);

    const playRes = await app.inject({
      method: 'POST',
      url: '/assinaturas/mobile/validar-recibo',
      headers: auth,
      payload: {
        loja: 'google_play',
        produto_id: 'interacaomed_premium_mensal',
        purchase_token: 'gp_sandbox_token_123456',
      },
    });
    assert.equal(playRes.statusCode, 503);
    assert.equal(playRes.json().codigo, 'COBRANCA_NAO_CONFIGURADA');
  } finally {
    await app.close();
  }
});

test('Adaptador Asaas Sandbox (Pix e Cartao) + webhook nativo Asaas sincroniza plano e rebaixa na expiracao', async () => {
  const webWebhookSecret = randomBytes(32).toString('hex');
  const env = createBaseEnv({
    ASAAS_ENVIRONMENT: 'sandbox',
    ASAAS_API_KEY: 'asaas_sandbox_key_ficticia',
    BILLING_WEB_WEBHOOK_SECRET: webWebhookSecret,
  });

  const calledUrls = [];
  const fakeFetch = async (url, init = {}) => {
    const u = String(url);
    calledUrls.push(u);
    assert.ok(u.startsWith('https://api-sandbox.asaas.com/v3/'));

    if (u.includes('/customers?email=')) {
      return new Response(JSON.stringify({ data: [] }), { status: 200 });
    }
    if (u.endsWith('/customers') && init.method === 'POST') {
      return new Response(JSON.stringify({ id: 'cus_sandbox_001' }), { status: 200 });
    }
    if (u.endsWith('/payments') && init.method === 'POST') {
      const parsed = JSON.parse(String(init.body));
      if (parsed.billingType === 'PIX') {
        return new Response(
          JSON.stringify({ id: 'pay_pix_sandbox_01', invoiceUrl: 'https://sandbox.asaas.com/i/pix01' }),
          { status: 200 },
        );
      }
      return new Response(
        JSON.stringify({ id: 'pay_card_sandbox_02', invoiceUrl: 'https://sandbox.asaas.com/i/card02' }),
        { status: 200 },
      );
    }
    if (u.endsWith('/payments/pay_pix_sandbox_01/pixQrCode')) {
      return new Response(
        JSON.stringify({
          payload: '00020101021226ASAAS_SANDBOX_PIX_PAYLOAD',
          expirationDate: '2026-12-10T23:59:59.000Z',
        }),
        { status: 200 },
      );
    }
    return new Response('{}', { status: 404 });
  };

  const repo = new InMemoryApiRepository();
  const app = await buildApp({
    env,
    repo,
    webGateway: createAsaasWebBillingGateway(env, fakeFetch),
    db: {
      pool: null,
      async checkHealth() {
        return { configurado: true, status: 'conectado', latencia_ms: 1 };
      },
      async close() {},
    },
  });

  try {
    const { token } = await registerUser(app, 'asaas.sandbox@exemplo.test');
    const auth = { authorization: `Bearer ${token}` };

    // 1. Checkout Pix no Asaas Sandbox
    const pixRes = await app.inject({
      method: 'POST',
      url: '/assinaturas/web/checkout',
      headers: auth,
      payload: { plano: 'familiar', metodo: 'pix' },
    });
    assert.equal(pixRes.statusCode, 201);
    assert.equal(pixRes.json().assinatura.provedor, 'asaas_sandbox');
    assert.equal(pixRes.json().assinatura.external_subscription_id, 'asaas:pay_pix_sandbox_01');
    assert.equal(pixRes.json().checkout.pix_copia_e_cola, '00020101021226ASAAS_SANDBOX_PIX_PAYLOAD');

    // 2. Webhook nativo Asaas PAYMENT_RECEIVED com asaas-access-token libera Familiar
    const asaasWebhook = {
      id: 'evt_asaas_001',
      event: 'PAYMENT_RECEIVED',
      payment: { id: 'pay_pix_sandbox_01' },
    };
    const whRes = await app.inject({
      method: 'POST',
      url: '/webhooks/cobranca/web',
      headers: { 'asaas-access-token': webWebhookSecret },
      payload: asaasWebhook,
    });
    assert.equal(whRes.statusCode, 200);
    assert.equal(whRes.json().plano_efetivo, 'familiar');

    // Replay idempotente
    const replay = await app.inject({
      method: 'POST',
      url: '/webhooks/cobranca/web',
      headers: { 'asaas-access-token': webWebhookSecret },
      payload: asaasWebhook,
    });
    assert.equal(replay.statusCode, 200);
    assert.equal(replay.json().status, 'duplicado_ignorado');

    // 3. Checkout Cartao no Asaas Sandbox retorna invoiceUrl
    const cardRes = await app.inject({
      method: 'POST',
      url: '/assinaturas/web/checkout',
      headers: auth,
      payload: { plano: 'profissional', metodo: 'cartao' },
    });
    assert.equal(cardRes.statusCode, 201);
    assert.equal(cardRes.json().checkout.checkout_url, 'https://sandbox.asaas.com/i/card02');

    // 4. Estorno/exclusao no Asaas rebaixa para Gratuito
    const refundRes = await app.inject({
      method: 'POST',
      url: '/webhooks/cobranca/web',
      headers: { 'asaas-access-token': webWebhookSecret },
      payload: {
        id: 'evt_asaas_002',
        event: 'PAYMENT_REFUNDED',
        payment: { id: 'pay_pix_sandbox_01' },
      },
    });
    assert.equal(refundRes.statusCode, 200);
    assert.equal(refundRes.json().plano_efetivo, 'gratuito');
    assert.ok(calledUrls.length >= 4);
  } finally {
    await app.close();
  }
});

test('Adaptadores Google Play Developer API e App Store Server API (Sandbox) validam recibo e sincronizam para Web', async () => {
  const { privateKey: rsaKey } = generateKeyPairSync('rsa', {
    modulusLength: 2048,
    privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
    publicKeyEncoding: { type: 'spki', format: 'pem' },
  });
  const { privateKey: ecKey } = generateKeyPairSync('ec', {
    namedCurve: 'prime256v1',
    privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
    publicKeyEncoding: { type: 'spki', format: 'pem' },
  });

  const saBase64 = Buffer.from(
    JSON.stringify({
      client_email: 'ficticio@interacaomed.iam.gserviceaccount.com',
      private_key: rsaKey,
    }),
    'utf8',
  ).toString('base64');

  const env = createBaseEnv({
    MOBILE_BILLING_ENVIRONMENT: 'sandbox',
    GOOGLE_PLAY_SERVICE_ACCOUNT_JSON_BASE64: saBase64,
    APPLE_APP_STORE_ISSUER_ID: 'issuer-ficticio',
    APPLE_APP_STORE_KEY_ID: 'KEY1234567',
    APPLE_APP_STORE_PRIVATE_KEY_BASE64: Buffer.from(ecKey, 'utf8').toString('base64'),
  });

  const fakeFetch = async (url) => {
    const u = String(url);
    if (u === 'https://oauth2.googleapis.com/token') {
      return new Response(JSON.stringify({ access_token: 'gp_oauth_sandbox' }), {
        status: 200,
      });
    }
    if (u.includes('androidpublisher.googleapis.com')) {
      return new Response(
        JSON.stringify({
          subscriptionState: 'SUBSCRIPTION_STATE_ACTIVE',
          startTime: new Date().toISOString(),
          lineItems: [
            {
              productId: 'interacaomed_premium_mensal',
              expiryTime: new Date(Date.now() + 30 * 86400000).toISOString(),
            },
          ],
        }),
        { status: 200 },
      );
    }
    if (u.startsWith('https://api.storekit-sandbox.itunes.apple.com/inApps/v1/transactions/')) {
      return new Response(
        JSON.stringify({ signedTransactionInfo: 'jws.sandbox.ficticio' }),
        { status: 200 },
      );
    }
    return new Response('{}', { status: 404 });
  };

  const repo = new InMemoryApiRepository();
  const app = await buildApp({
    env,
    repo,
    mobileVerifier: createMobileStoreVerifier(env, fakeFetch),
    db: {
      pool: null,
      async checkHealth() {
        return { configurado: true, status: 'conectado', latencia_ms: 1 };
      },
      async close() {},
    },
  });

  try {
    const { token } = await registerUser(app, 'mobile.stores.sandbox@exemplo.test');
    const auth = { authorization: `Bearer ${token}` };

    // Google Play ativa Premium
    const gpRes = await app.inject({
      method: 'POST',
      url: '/assinaturas/mobile/validar-recibo',
      headers: auth,
      payload: {
        loja: 'google_play',
        produto_id: 'interacaomed_premium_mensal',
        purchase_token: 'gp_sandbox_token_real_001',
      },
    });
    assert.equal(gpRes.statusCode, 200);
    assert.equal(gpRes.json().plano_efetivo.codigo, 'premium');

    // App Store Sandbox ativa Familiar (tier superior prevalece no mesmo login!)
    const appleRes = await app.inject({
      method: 'POST',
      url: '/assinaturas/mobile/validar-recibo',
      headers: auth,
      payload: {
        loja: 'app_store',
        produto_id: 'interacaomed_familiar_mensal',
        purchase_token: 'apple_sandbox_tx_002',
      },
    });
    assert.equal(appleRes.statusCode, 200);
    assert.equal(appleRes.json().plano_efetivo.codigo, 'familiar');

    const status = await app.inject({
      method: 'GET',
      url: '/assinaturas/status',
      headers: auth,
    });
    assert.equal(status.json().plano_efetivo.codigo, 'familiar');
    assert.equal(status.json().liberado_em_todas_plataformas, true);
  } finally {
    await app.close();
  }
});
