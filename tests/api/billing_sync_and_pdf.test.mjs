import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import test from 'node:test';
import { buildApp } from '../../services/api/dist/app.js';
import {
  createDefaultMobileStoreVerifier,
  createDefaultWebBillingGateway,
  signWebhookPayload,
} from '../../services/api/dist/billing/entitlements.js';
import { loadApiEnv } from '../../services/api/dist/config/env.js';
import { InMemoryApiRepository } from '../../services/api/dist/repositories/memory.js';

async function createBillingTestServer() {
  const repo = new InMemoryApiRepository();
  const mobileWebhookSecret = randomBytes(32).toString('hex');
  const webWebhookSecret = randomBytes(32).toString('hex');
  const env = loadApiEnv({
    API_HOST: '127.0.0.1',
    API_PORT: '0',
    CORS_ORIGIN: '*',
    JWT_SECRET: randomBytes(32).toString('hex'),
    JWT_EXPIRES_IN_SECONDS: '3600',
    HEALTH_ENCRYPTION_KEY: randomBytes(32).toString('hex'),
    BILLING_MOBILE_WEBHOOK_SECRET: mobileWebhookSecret,
    BILLING_WEB_WEBHOOK_SECRET: webWebhookSecret,
    LGPD_CURRENT_TERMS_VERSION: '1.0.0',
    KNOWLEDGE_BASE_SOURCE: 'Base Propria InteracaoMed',
    KNOWLEDGE_BASE_VERSION: '0.3.0-motor-ficticio',
  });
  const app = await buildApp({
    env,
    repo,
    mobileVerifier: createDefaultMobileStoreVerifier(),
    webGateway: createDefaultWebBillingGateway(),
    db: {
      pool: null,
      async checkHealth() {
        return { configurado: true, status: 'conectado', latencia_ms: 1 };
      },
      async close() {},
    },
  });
  return { app, repo, mobileWebhookSecret, webWebhookSecret };
}

async function signupWithConsent(app, email) {
  const res = await app.inject({
    method: 'POST',
    url: '/auth/cadastro',
    payload: {
      nome: 'Usuario Ficticio Cobranca',
      email,
      senha: 'SenhaFicticia#123',
      consentimento_lgpd: { aceito: true, termo_versao: '1.0.0' },
    },
  });
  assert.equal(res.statusCode, 201);
  return res.json();
}

test('Assinar na loja Mobile (Google Play) libera imediatamente na Web com o mesmo login, incluindo relatorio PDF', async () => {
  const { app } = await createBillingTestServer();
  try {
    const { token } = await signupWithConsent(app, 'sync.mobile.web@exemplo.test');
    const auth = { authorization: `Bearer ${token}` };

    // Cria perfil + lista com par grave (MedAlfa + MedKapa) no plano gratuito
    const p1 = await app.inject({
      method: 'POST',
      url: '/perfis-saude',
      headers: auth,
      payload: {
        apelido: 'Perfil Sync 1',
        idade: 45,
        alergias: ['Sulfamida Ficticia'],
      },
    });
    assert.equal(p1.statusCode, 201);
    const profileId = p1.json().perfil.id;

    const listRes = await app.inject({
      method: 'POST',
      url: '/listas-medicamentos',
      headers: auth,
      payload: {
        profile_id: profileId,
        nome: 'Lista Ficticia PDF',
        itens: [{ medication_id: 1 }, { medication_id: 10 }, { medication_id: 2 }],
      },
    });
    assert.equal(listRes.statusCode, 201);
    const listId = listRes.json().lista.id;

    // No plano gratuito: alerta grave E LIBERADO (Regra 3), mas PDF e bloqueado pelo servidor
    const evalFree = await app.inject({
      method: 'POST',
      url: `/listas-medicamentos/${listId}/verificar-interacoes`,
      headers: auth,
    });
    assert.equal(evalFree.statusCode, 200);
    assert.equal(evalFree.json().alertas_graves_bloqueados, false);
    assert.ok(evalFree.json().resumo.graves >= 2);

    const pdfFree = await app.inject({
      method: 'POST',
      url: `/listas-medicamentos/${listId}/relatorio-pdf`,
      headers: auth,
    });
    assert.equal(pdfFree.statusCode, 403);
    assert.equal(pdfFree.json().codigo, 'RECURSO_EXIGE_PLANO_PAGO');
    assert.equal(pdfFree.json().alertas_graves_sempre_gratuitos, true);

    // Usuario assina Premium na Google Play (via mobile)
    const mobileReceipt = await app.inject({
      method: 'POST',
      url: '/assinaturas/mobile/validar-recibo',
      headers: auth,
      payload: {
        loja: 'google_play',
        produto_id: 'interacaomed_premium_mensal',
        purchase_token: 'gp_token_ficticio_1234567890',
      },
    });
    assert.equal(mobileReceipt.statusCode, 200);
    assert.equal(mobileReceipt.json().plano_efetivo.codigo, 'premium');
    assert.equal(mobileReceipt.json().sincronizado_cross_platform, true);

    // Mesma conta fazendo login na Web ja enxerga Premium e limites atualizados
    const webLogin = await app.inject({
      method: 'POST',
      url: '/auth/login',
      payload: {
        email: 'sync.mobile.web@exemplo.test',
        senha: 'SenhaFicticia#123',
      },
    });
    assert.equal(webLogin.statusCode, 200);
    assert.equal(webLogin.json().usuario.plano.codigo, 'premium');
    const webAuth = { authorization: `Bearer ${webLogin.json().token}` };

    // Agora pode criar 2o perfil e exportar relatorio em PDF na Web
    const p2 = await app.inject({
      method: 'POST',
      url: '/perfis-saude',
      headers: webAuth,
      payload: { apelido: 'Perfil Sync 2' },
    });
    assert.equal(p2.statusCode, 201);

    const pdfPaid = await app.inject({
      method: 'POST',
      url: `/listas-medicamentos/${listId}/relatorio-pdf`,
      headers: webAuth,
    });
    assert.equal(pdfPaid.statusCode, 200);
    assert.equal(pdfPaid.headers['content-type'], 'application/pdf');
    assert.ok(
      String(pdfPaid.headers['content-disposition']).includes('.pdf'),
    );

    const pdfBytes = pdfPaid.rawPayload;
    const pdfText = pdfBytes.toString('latin1');
    assert.ok(pdfText.startsWith('%PDF-1.4'));
    assert.ok(pdfText.includes('xref'));
    assert.ok(pdfText.trimEnd().endsWith('%%EOF'));
    assert.ok(pdfText.includes('AVISO INFORMATIVO OBRIGATORIO'));
    assert.ok(pdfText.includes('Base Propria InteracaoMed'));
    assert.ok(pdfText.includes('0.3.0-motor-ficticio'));
    assert.ok(pdfText.includes('[GRAVE]'));
    assert.ok(pdfText.includes('MedAlfa 500mg'));
  } finally {
    await app.close();
  }
});

test('Assinar na Web via Pix/Cartao sincroniza para o Mobile e expiracao mantem alerta grave gratuito', async () => {
  const { app, webWebhookSecret } = await createBillingTestServer();
  try {
    const { token } = await signupWithConsent(app, 'sync.web.mobile@exemplo.test');
    const auth = { authorization: `Bearer ${token}` };

    // 1. Checkout Web via Pix (Familiar)
    const pixCheckout = await app.inject({
      method: 'POST',
      url: '/assinaturas/web/checkout',
      headers: auth,
      payload: {
        plano: 'familiar',
        metodo: 'pix',
      },
    });
    assert.equal(pixCheckout.statusCode, 201);
    const pixBody = pixCheckout.json();
    assert.equal(pixBody.assinatura.status, 'pendente');
    assert.equal(pixBody.assinatura.canal, 'web_pix');
    assert.ok(pixBody.checkout.pix_copia_e_cola.includes('BR.GOV.BCB.PIX'));

    // Antes do pagamento ser confirmado, plano continua gratuito
    const statusPending = await app.inject({
      method: 'GET',
      url: '/assinaturas/status',
      headers: auth,
    });
    assert.equal(statusPending.json().plano_efetivo.codigo, 'gratuito');

    // Webhook com assinatura HMAC invalida deve ser rejeitado (401)
    const webhookPayload = {
      external_event_id: 'evt_pix_confirmado_001',
      external_subscription_id: pixBody.assinatura.external_subscription_id,
      event_type: 'pagamento_confirmado',
    };
    const badWebhook = await app.inject({
      method: 'POST',
      url: '/webhooks/cobranca/web',
      headers: { 'x-billing-signature': 'assinatura-falsa' },
      payload: webhookPayload,
    });
    assert.equal(badWebhook.statusCode, 401);

    // Webhook assinado confirma Pix -> libera Familiar em todas as plataformas
    const validSig = signWebhookPayload(
      JSON.stringify(webhookPayload),
      webWebhookSecret,
    );
    const okWebhook = await app.inject({
      method: 'POST',
      url: '/webhooks/cobranca/web',
      headers: { 'x-billing-signature': validSig },
      payload: webhookPayload,
    });
    assert.equal(okWebhook.statusCode, 200);
    assert.equal(okWebhook.json().plano_efetivo, 'familiar');

    // Replay do mesmo webhook e idempotente
    const replayWebhook = await app.inject({
      method: 'POST',
      url: '/webhooks/cobranca/web',
      headers: { 'x-billing-signature': validSig },
      payload: webhookPayload,
    });
    assert.equal(replayWebhook.statusCode, 200);
    assert.equal(replayWebhook.json().status, 'duplicado_ignorado');

    // Status sincronizado na conta (mesmo login no mobile) mostra Familiar
    const statusActive = await app.inject({
      method: 'GET',
      url: '/assinaturas/status',
      headers: auth,
    });
    assert.equal(statusActive.json().plano_efetivo.codigo, 'familiar');
    assert.equal(statusActive.json().plano_efetivo.max_perfis_saude, 6);
    assert.equal(statusActive.json().liberado_em_todas_plataformas, true);

    // 2. Checkout Web via Cartao (Profissional) retorna checkout_url
    const cardCheckout = await app.inject({
      method: 'POST',
      url: '/assinaturas/web/checkout',
      headers: auth,
      payload: {
        plano: 'profissional',
        metodo: 'cartao',
      },
    });
    assert.equal(cardCheckout.statusCode, 201);
    assert.equal(cardCheckout.json().assinatura.canal, 'web_cartao');
    assert.ok(cardCheckout.json().checkout.checkout_url.startsWith('https://'));

    // Expiracao da assinatura Familiar rebaixa para Gratuito, mas alerta grave segue liberado (Regra 3)
    const expirePayload = {
      external_event_id: 'evt_pix_expirado_002',
      external_subscription_id: pixBody.assinatura.external_subscription_id,
      event_type: 'assinatura_expirada',
    };
    const expireRes = await app.inject({
      method: 'POST',
      url: '/webhooks/cobranca/web',
      headers: {
        'x-billing-signature': signWebhookPayload(
          JSON.stringify(expirePayload),
          webWebhookSecret,
        ),
      },
      payload: expirePayload,
    });
    assert.equal(expireRes.statusCode, 200);
    assert.equal(expireRes.json().plano_efetivo, 'gratuito');

    // Confirma que alerta grave segue acessivel apos rebaixamento para gratuito
    const p = await app.inject({
      method: 'POST',
      url: '/perfis-saude',
      headers: auth,
      payload: { apelido: 'Perfil Pos Expiracao' },
    });
    const l = await app.inject({
      method: 'POST',
      url: '/listas-medicamentos',
      headers: auth,
      payload: {
        profile_id: p.json().perfil.id,
        nome: 'Lista Grave Gratuito',
        itens: [{ medication_id: 1 }, { medication_id: 10 }],
      },
    });
    const evalAfterDowngrade = await app.inject({
      method: 'POST',
      url: `/listas-medicamentos/${l.json().lista.id}/verificar-interacoes`,
      headers: auth,
    });
    assert.equal(evalAfterDowngrade.statusCode, 200);
    assert.equal(evalAfterDowngrade.json().plano, 'gratuito');
    assert.equal(evalAfterDowngrade.json().alertas_graves_bloqueados, false);
    assert.equal(evalAfterDowngrade.json().resumo.graves, 1);
  } finally {
    await app.close();
  }
});
