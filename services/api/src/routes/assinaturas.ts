import { randomUUID, timingSafeEqual } from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import {
  createAsaasWebBillingGateway,
  normalizeAsaasWebhookBody,
} from '../billing/asaasGateway.js';
import {
  BillingNotConfiguredError,
  syncUserEntitlement,
  verifyWebhookSignature,
  type MobileStoreVerifier,
  type WebBillingGateway,
} from '../billing/entitlements.js';
import { createMobileStoreVerifier } from '../billing/mobileStores.js';
import type { ApiEnv } from '../config/env.js';
import {
  getPlanPolicy,
  isPaidPlanCode,
  PLAN_POLICIES,
  serializePlanPolicy,
  STORE_PRODUCT_TO_PLAN,
} from '../domain/plans.js';
import type {
  ApiRepository,
  BillingChannel,
  SubscriptionRecord,
  SubscriptionStatus,
} from '../repositories/types.js';
import { authenticateRequest } from '../security/authGuard.js';

export interface BillingRouteDeps {
  env: ApiEnv;
  repo: ApiRepository | null;
  mobileVerifier?: MobileStoreVerifier;
  webGateway?: WebBillingGateway;
}

function serializeSubscription(sub: SubscriptionRecord) {
  return {
    id: sub.id,
    plano: sub.plano,
    status: sub.status,
    canal: sub.canal,
    provedor: sub.provedor,
    external_subscription_id: sub.externalSubscriptionId,
    periodo_inicio: sub.currentPeriodStart,
    periodo_fim: sub.currentPeriodEnd,
    cancelada_em: sub.canceledAt,
    atualizada_em: sub.updatedAt,
  };
}

function mapWebhookEventToStatus(eventType: string): SubscriptionStatus | null {
  switch (eventType) {
    case 'pagamento_confirmado':
    case 'assinatura_ativada':
    case 'assinatura_renovada':
      return 'ativa';
    case 'assinatura_em_graca':
      return 'em_graca';
    case 'assinatura_cancelada':
      return 'cancelada';
    case 'assinatura_expirada':
      return 'expirada';
    default:
      return null;
  }
}

export async function registerBillingRoutes(
  app: FastifyInstance,
  deps: BillingRouteDeps,
): Promise<void> {
  const mobileVerifier =
    deps.mobileVerifier ?? createMobileStoreVerifier(deps.env);
  const webGateway = deps.webGateway ?? createAsaasWebBillingGateway(deps.env);

  // Catalogo autoritativo de planos servido pelo backend (nunca somente no app)
  app.get('/planos', async (_request, reply) => {
    return reply.code(200).send({
      planos: [
        serializePlanPolicy(PLAN_POLICIES.gratuito),
        serializePlanPolicy(PLAN_POLICIES.premium),
        serializePlanPolicy(PLAN_POLICIES.familiar),
        serializePlanPolicy(PLAN_POLICIES.profissional),
      ],
      politica_seguranca: {
        alertas_graves_em_todos_os_planos: true,
        sincronizacao_cross_platform: true,
        canais_cobranca: ['google_play', 'app_store', 'web_cartao', 'web_pix'],
      },
    });
  });

  // Status sincronizado da assinatura para qualquer plataforma (Android, iOS, Web)
  app.get('/assinaturas/status', async (request, reply) => {
    const user = await authenticateRequest(request, reply, deps);
    if (!user || !deps.repo) return;

    const { planoEfetivo, assinaturas } = await syncUserEntitlement(
      deps.repo,
      user.id,
    );
    const policy = getPlanPolicy(planoEfetivo);

    return reply.code(200).send({
      usuario_id: user.id,
      plano_efetivo: serializePlanPolicy(policy),
      liberado_em_todas_plataformas: true,
      assinaturas: assinaturas.map(serializeSubscription),
    });
  });

  // VIA 1 (Mobile): Validacao de recibo Google Play / App Store -> sincroniza no backend
  app.post('/assinaturas/mobile/validar-recibo', async (request, reply) => {
    const user = await authenticateRequest(request, reply, deps);
    if (!user || !deps.repo) return;

    const body = (request.body ?? {}) as Record<string, unknown>;
    const loja = body.loja;
    const produtoId =
      typeof body.produto_id === 'string' ? body.produto_id.trim() : '';
    const purchaseToken =
      typeof body.purchase_token === 'string' ? body.purchase_token.trim() : '';
    const externalEventId =
      typeof body.external_event_id === 'string' && body.external_event_id.trim()
        ? body.external_event_id.trim()
        : `receipt:${String(loja)}:${purchaseToken}`;

    if (loja !== 'google_play' && loja !== 'app_store') {
      return reply.code(400).send({
        codigo: 'VALIDACAO',
        erro: 'Campo loja deve ser google_play ou app_store.',
      });
    }
    if (!produtoId || !purchaseToken) {
      return reply.code(400).send({
        codigo: 'VALIDACAO',
        erro: 'Campos produto_id e purchase_token sao obrigatorios.',
      });
    }

    let verification;
    try {
      verification = await mobileVerifier.verifyReceipt({
        loja,
        produtoId,
        purchaseToken,
      });
    } catch (err) {
      if (err instanceof BillingNotConfiguredError) {
        return reply.code(503).send({
          codigo: 'COBRANCA_NAO_CONFIGURADA',
          erro: err.message,
          variaveis_pendentes: err.missingVars,
          alertas_graves_sempre_gratuitos: true,
        });
      }
      throw err;
    }
    if (!verification.valid || !verification.plano || !verification.externalSubscriptionId) {
      return reply.code(400).send({
        codigo: 'RECIBO_MOBILE_INVALIDO',
        erro: verification.motivo ?? 'Recibo da loja nao foi validado.',
      });
    }

    const sub = await deps.repo.upsertSubscription({
      id: randomUUID(),
      userId: user.id,
      plano: verification.plano,
      status: verification.status ?? 'ativa',
      canal: loja,
      provedor: loja === 'google_play' ? 'google_play' : 'apple_app_store',
      externalSubscriptionId: verification.externalSubscriptionId,
      currentPeriodStart:
        verification.currentPeriodStart ?? new Date().toISOString(),
      currentPeriodEnd:
        verification.currentPeriodEnd ??
        new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString(),
      canceledAt: null,
    });

    if (!(await deps.repo.hasBillingEvent(externalEventId))) {
      await deps.repo.recordBillingEvent({
        id: randomUUID(),
        externalEventId,
        userId: user.id,
        canal: loja,
        eventType: 'recibo_mobile_validado',
        payload: { produtoId, plano: verification.plano, loja },
      });
    }

    const { planoEfetivo } = await syncUserEntitlement(deps.repo, user.id);

    return reply.code(200).send({
      assinatura: serializeSubscription(sub),
      plano_efetivo: serializePlanPolicy(getPlanPolicy(planoEfetivo)),
      sincronizado_cross_platform: true,
    });
  });

  // VIA 2 (Web): Inicio de checkout com Cartao ou Pix -> cria assinatura pendente
  app.post('/assinaturas/web/checkout', async (request, reply) => {
    const user = await authenticateRequest(request, reply, deps);
    if (!user || !deps.repo) return;

    const body = (request.body ?? {}) as Record<string, unknown>;
    const plano = typeof body.plano === 'string' ? body.plano.trim() : '';
    const metodo = body.metodo;

    if (!isPaidPlanCode(plano)) {
      return reply.code(400).send({
        codigo: 'VALIDACAO',
        erro: 'Campo plano deve ser premium, familiar ou profissional.',
      });
    }
    if (metodo !== 'cartao' && metodo !== 'pix') {
      return reply.code(400).send({
        codigo: 'VALIDACAO',
        erro: 'Campo metodo deve ser cartao ou pix.',
      });
    }

    let checkout;
    try {
      checkout = await webGateway.createCheckout({
        userId: user.id,
        email: user.email,
        plano,
        metodo,
        checkoutBaseUrl: deps.env.billingWebCheckoutBaseUrl,
      });
    } catch (err) {
      if (err instanceof BillingNotConfiguredError) {
        return reply.code(503).send({
          codigo: 'COBRANCA_NAO_CONFIGURADA',
          erro: err.message,
          variaveis_pendentes: err.missingVars,
          alertas_graves_sempre_gratuitos: true,
        });
      }
      throw err;
    }

    const sub = await deps.repo.upsertSubscription({
      id: randomUUID(),
      userId: user.id,
      plano,
      status: 'pendente',
      canal: checkout.canal,
      provedor: checkout.provedor,
      externalSubscriptionId: checkout.externalSubscriptionId,
      currentPeriodStart: checkout.currentPeriodStart,
      currentPeriodEnd: checkout.currentPeriodEnd,
      canceledAt: null,
    });

    return reply.code(201).send({
      assinatura: serializeSubscription(sub),
      checkout: {
        metodo,
        checkout_url: checkout.checkoutUrl,
        pix_copia_e_cola: checkout.pixCopiaECola,
        pix_expira_em: checkout.pixExpiraEm,
      },
    });
  });

  // WEBHOOK MOBILE (Google Play / App Store server notifications)
  app.post('/webhooks/cobranca/mobile', async (request, reply) => {
    if (!deps.repo) {
      return reply.code(503).send({
        codigo: 'BANCO_NAO_CONFIGURADO',
        erro: 'Banco de dados nao configurado.',
      });
    }
    if (!deps.env.billingMobileWebhookSecret) {
      return reply.code(503).send({
        codigo: 'WEBHOOK_SEGREDO_NAO_CONFIGURADO',
        erro: 'Variavel BILLING_MOBILE_WEBHOOK_SECRET nao configurada (Regra 7).',
      });
    }

    const body = (request.body ?? {}) as Record<string, unknown>;
    const rawBody = JSON.stringify(body);
    const signature = request.headers['x-billing-signature'] as string | undefined;

    if (
      !verifyWebhookSignature(
        rawBody,
        signature,
        deps.env.billingMobileWebhookSecret,
      )
    ) {
      return reply.code(401).send({
        codigo: 'ASSINATURA_WEBHOOK_INVALIDA',
        erro: 'Assinatura HMAC do webhook mobile invalida.',
      });
    }

    const externalEventId =
      typeof body.external_event_id === 'string'
        ? body.external_event_id.trim()
        : '';
    const externalSubscriptionId =
      typeof body.external_subscription_id === 'string'
        ? body.external_subscription_id.trim()
        : '';
    const eventType =
      typeof body.event_type === 'string' ? body.event_type.trim() : '';
    const loja = body.loja;

    if (
      !externalEventId ||
      !externalSubscriptionId ||
      (loja !== 'google_play' && loja !== 'app_store')
    ) {
      return reply.code(400).send({
        codigo: 'VALIDACAO',
        erro: 'Payload de webhook mobile incompleto.',
      });
    }

    if (await deps.repo.hasBillingEvent(externalEventId)) {
      return reply.code(200).send({ status: 'duplicado_ignorado' });
    }

    const nextStatus = mapWebhookEventToStatus(eventType);
    if (!nextStatus) {
      return reply.code(400).send({
        codigo: 'EVENTO_DESCONHECIDO',
        erro: `event_type nao suportado: "${eventType}".`,
      });
    }

    const existingSub = await deps.repo.findSubscriptionByExternalId(
      externalSubscriptionId,
    );
    const userId =
      existingSub?.userId ??
      (typeof body.user_id === 'string' ? body.user_id.trim() : '');
    if (!userId) {
      return reply.code(404).send({
        codigo: 'ASSINATURA_NAO_ENCONTRADA',
        erro: 'Assinatura ou user_id nao encontrado para sincronizacao.',
      });
    }

    const produtoId =
      typeof body.produto_id === 'string' ? body.produto_id.trim() : '';
    const planoFromProduct = STORE_PRODUCT_TO_PLAN[produtoId];
    const plano =
      planoFromProduct ??
      (typeof body.plano === 'string' && isPaidPlanCode(body.plano)
        ? body.plano
        : existingSub?.plano);

    if (!plano) {
      return reply.code(400).send({
        codigo: 'VALIDACAO',
        erro: 'Nao foi possivel identificar o plano no webhook mobile.',
      });
    }

    const now = new Date();
    const periodEnd =
      typeof body.periodo_fim === 'string'
        ? body.periodo_fim
        : nextStatus === 'expirada'
          ? new Date(now.getTime() - 1000).toISOString()
          : existingSub?.currentPeriodEnd ??
            new Date(now.getTime() + 30 * 24 * 60 * 60 * 1000).toISOString();

    await deps.repo.upsertSubscription({
      id: existingSub?.id ?? randomUUID(),
      userId,
      plano,
      status: nextStatus,
      canal: loja,
      provedor: loja === 'google_play' ? 'google_play' : 'apple_app_store',
      externalSubscriptionId,
      currentPeriodStart:
        existingSub?.currentPeriodStart ?? now.toISOString(),
      currentPeriodEnd: periodEnd,
      canceledAt:
        nextStatus === 'cancelada' || nextStatus === 'expirada'
          ? now.toISOString()
          : null,
    });

    await deps.repo.recordBillingEvent({
      id: randomUUID(),
      externalEventId,
      userId,
      canal: loja,
      eventType,
      payload: body,
    });

    const { planoEfetivo } = await syncUserEntitlement(deps.repo, userId);
    return reply.code(200).send({
      status: 'processado',
      plano_efetivo: planoEfetivo,
    });
  });

  // WEBHOOK WEB (Gateway de pagamento Cartao / Pix)
  app.post('/webhooks/cobranca/web', async (request, reply) => {
    if (!deps.repo) {
      return reply.code(503).send({
        codigo: 'BANCO_NAO_CONFIGURADO',
        erro: 'Banco de dados nao configurado.',
      });
    }
    if (!deps.env.billingWebWebhookSecret) {
      return reply.code(503).send({
        codigo: 'WEBHOOK_SEGREDO_NAO_CONFIGURADO',
        erro: 'Variavel BILLING_WEB_WEBHOOK_SECRET nao configurada (Regra 7).',
      });
    }

    const body = (request.body ?? {}) as Record<string, unknown>;
    const rawBody = JSON.stringify(body);
    const signature = request.headers['x-billing-signature'] as string | undefined;
    const asaasToken = request.headers['asaas-access-token'] as string | undefined;

    const validHmac = verifyWebhookSignature(
      rawBody,
      signature,
      deps.env.billingWebWebhookSecret,
    );
    const validAsaasToken = (() => {
      if (!asaasToken) return false;
      const a = Buffer.from(asaasToken.trim());
      const b = Buffer.from(deps.env.billingWebWebhookSecret);
      return a.length === b.length && timingSafeEqual(a, b);
    })();

    if (!validHmac && !validAsaasToken) {
      return reply.code(401).send({
        codigo: 'ASSINATURA_WEBHOOK_INVALIDA',
        erro: 'Assinatura HMAC ou token de autenticacao do webhook web invalido.',
      });
    }

    const normalizedAsaas = normalizeAsaasWebhookBody(body);
    const externalEventId =
      normalizedAsaas?.externalEventId ??
      (typeof body.external_event_id === 'string'
        ? body.external_event_id.trim()
        : '');
    const externalSubscriptionId =
      normalizedAsaas?.externalSubscriptionId ??
      (typeof body.external_subscription_id === 'string'
        ? body.external_subscription_id.trim()
        : '');
    const eventType =
      normalizedAsaas?.eventType ??
      (typeof body.event_type === 'string' ? body.event_type.trim() : '');

    if (!externalEventId || !externalSubscriptionId || !eventType) {
      return reply.code(400).send({
        codigo: 'VALIDACAO',
        erro: 'Payload de webhook web incompleto.',
      });
    }

    if (await deps.repo.hasBillingEvent(externalEventId)) {
      return reply.code(200).send({ status: 'duplicado_ignorado' });
    }

    const nextStatus = mapWebhookEventToStatus(eventType);
    if (!nextStatus) {
      return reply.code(400).send({
        codigo: 'EVENTO_DESCONHECIDO',
        erro: `event_type nao suportado: "${eventType}".`,
      });
    }

    const existingSub = await deps.repo.findSubscriptionByExternalId(
      externalSubscriptionId,
    );
    if (!existingSub) {
      return reply.code(404).send({
        codigo: 'ASSINATURA_NAO_ENCONTRADA',
        erro: 'Checkout/assinatura web nao encontrado.',
      });
    }

    const now = new Date();
    const canal: BillingChannel = existingSub.canal;
    const periodEnd =
      typeof body.periodo_fim === 'string'
        ? body.periodo_fim
        : nextStatus === 'expirada'
          ? new Date(now.getTime() - 1000).toISOString()
          : new Date(now.getTime() + 30 * 24 * 60 * 60 * 1000).toISOString();

    await deps.repo.upsertSubscription({
      id: existingSub.id,
      userId: existingSub.userId,
      plano: existingSub.plano,
      status: nextStatus,
      canal,
      provedor: existingSub.provedor,
      externalSubscriptionId: existingSub.externalSubscriptionId,
      currentPeriodStart: existingSub.currentPeriodStart,
      currentPeriodEnd: periodEnd,
      canceledAt:
        nextStatus === 'cancelada' || nextStatus === 'expirada'
          ? now.toISOString()
          : null,
    });

    await deps.repo.recordBillingEvent({
      id: randomUUID(),
      externalEventId,
      userId: existingSub.userId,
      canal,
      eventType,
      payload: body,
    });

    const { planoEfetivo } = await syncUserEntitlement(
      deps.repo,
      existingSub.userId,
    );

    return reply.code(200).send({
      status: 'processado',
      plano_efetivo: planoEfetivo,
    });
  });
}
