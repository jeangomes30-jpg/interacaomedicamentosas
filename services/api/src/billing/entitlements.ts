import { createHmac, randomUUID, timingSafeEqual } from 'node:crypto';
import {
  getPlanPolicy,
  STORE_PRODUCT_TO_PLAN,
  type PaidPlanCode,
  type PlanCode,
} from '../domain/plans.js';
import type {
  ApiRepository,
  SubscriptionRecord,
  SubscriptionStatus,
} from '../repositories/types.js';

export class BillingNotConfiguredError extends Error {
  constructor(
    message: string,
    readonly missingVars: string[] = [],
  ) {
    super(message);
    this.name = 'BillingNotConfiguredError';
  }
}

export interface MobileReceiptValidationInput {
  loja: 'google_play' | 'app_store';
  produtoId: string;
  purchaseToken: string;
}

export interface MobileReceiptValidationResult {
  valid: boolean;
  plano?: PaidPlanCode;
  status?: SubscriptionStatus;
  externalSubscriptionId?: string;
  currentPeriodStart?: string;
  currentPeriodEnd?: string;
  motivo?: string;
}

export interface MobileStoreVerifier {
  verifyReceipt(
    input: MobileReceiptValidationInput,
  ): Promise<MobileReceiptValidationResult>;
}

export interface WebCheckoutInput {
  userId: string;
  email: string;
  plano: PaidPlanCode;
  metodo: 'cartao' | 'pix';
  checkoutBaseUrl: string;
}

export interface WebCheckoutResult {
  externalSubscriptionId: string;
  provedor: string;
  canal: 'web_cartao' | 'web_pix';
  checkoutUrl: string | null;
  pixCopiaECola: string | null;
  pixExpiraEm: string | null;
  currentPeriodStart: string;
  currentPeriodEnd: string;
}

export interface WebBillingGateway {
  createCheckout(input: WebCheckoutInput): Promise<WebCheckoutResult>;
}

export function signWebhookPayload(rawPayload: string, secret: string): string {
  return createHmac('sha256', secret).update(rawPayload).digest('hex');
}

export function verifyWebhookSignature(
  rawPayload: string,
  signatureHeader: string | undefined,
  secret: string,
): boolean {
  if (!signatureHeader) return false;
  const cleanSig = signatureHeader.replace(/^sha256=/i, '').trim();
  const expected = signWebhookPayload(rawPayload, secret);
  const actualBuf = Buffer.from(cleanSig);
  const expectedBuf = Buffer.from(expected);
  if (actualBuf.length !== expectedBuf.length) return false;
  return timingSafeEqual(actualBuf, expectedBuf);
}

/**
 * Resolve o plano efetivo do usuario a partir de TODAS as assinaturas ativas/em_graca
 * em qualquer canal (Google Play, App Store, Web Cartao, Web Pix).
 * Assim, assinar em uma plataforma libera imediatamente na outra com o mesmo login.
 */
export function resolveEffectivePlan(
  subscriptions: SubscriptionRecord[],
  nowMs: number = Date.now(),
): PlanCode {
  let bestPlan: PlanCode = 'gratuito';
  let bestTier = getPlanPolicy('gratuito').tier;

  for (const sub of subscriptions) {
    const isEntitledStatus = sub.status === 'ativa' || sub.status === 'em_graca';
    const endMs = Date.parse(sub.currentPeriodEnd);
    if (!isEntitledStatus || Number.isNaN(endMs) || endMs <= nowMs) {
      continue;
    }

    const tier = getPlanPolicy(sub.plano).tier;
    if (tier > bestTier) {
      bestTier = tier;
      bestPlan = sub.plano;
    }
  }

  return bestPlan;
}

export async function syncUserEntitlement(
  repo: ApiRepository,
  userId: string,
  nowMs: number = Date.now(),
): Promise<{
  planoEfetivo: PlanCode;
  assinaturas: SubscriptionRecord[];
}> {
  const assinaturas = await repo.listSubscriptionsByUser(userId);
  const planoEfetivo = resolveEffectivePlan(assinaturas, nowMs);
  await repo.updateUserPlan(userId, planoEfetivo);
  return { planoEfetivo, assinaturas };
}

/**
 * Verificador padrao de recibos mobile (Google Play / App Store) preparado para
 * substituicao pelo cliente oficial da Google Play Developer API / App Store Server API.
 */
export function createDefaultMobileStoreVerifier(): MobileStoreVerifier {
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
      if (input.purchaseToken.trim().length < 12) {
        return {
          valid: false,
          motivo: 'purchase_token invalido ou incompleto.',
        };
      }

      const now = new Date();
      const end = new Date(now.getTime() + 30 * 24 * 60 * 60 * 1000);
      return {
        valid: true,
        plano,
        status: 'ativa',
        externalSubscriptionId: `${input.loja}:${input.purchaseToken.trim()}`,
        currentPeriodStart: now.toISOString(),
        currentPeriodEnd: end.toISOString(),
      };
    },
  };
}

/**
 * Gateway web padrao (Cartao / Pix) preparado para integracao com PSP real
 * (Stripe, Mercado Pago, Asaas ou Pagar.me) via variaveis de ambiente.
 */
export function createDefaultWebBillingGateway(): WebBillingGateway {
  return {
    async createCheckout(input: WebCheckoutInput): Promise<WebCheckoutResult> {
      const now = new Date();
      const periodEnd = new Date(now.getTime() + 30 * 24 * 60 * 60 * 1000);
      const externalSubscriptionId = `web_${input.metodo}_${randomUUID()}`;

      if (input.metodo === 'pix') {
        const pixExpiry = new Date(now.getTime() + 30 * 60 * 1000).toISOString();
        return {
          externalSubscriptionId,
          provedor: 'web_gateway_pix',
          canal: 'web_pix',
          checkoutUrl: null,
          pixCopiaECola: `00020126580014BR.GOV.BCB.PIX0136${externalSubscriptionId}5802BR5912INTERACAOMED6009SAO_PAULO6304FICT`,
          pixExpiraEm: pixExpiry,
          currentPeriodStart: now.toISOString(),
          currentPeriodEnd: periodEnd.toISOString(),
        };
      }

      const base = input.checkoutBaseUrl.replace(/\/$/, '');
      return {
        externalSubscriptionId,
        provedor: 'web_gateway_cartao',
        canal: 'web_cartao',
        checkoutUrl: `${base}/${externalSubscriptionId}?plano=${input.plano}`,
        pixCopiaECola: null,
        pixExpiraEm: null,
        currentPeriodStart: now.toISOString(),
        currentPeriodEnd: periodEnd.toISOString(),
      };
    },
  };
}
