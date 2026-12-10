import type { ApiEnv } from '../config/env.js';
import type { PaidPlanCode } from '../domain/plans.js';
import {
  BillingNotConfiguredError,
  type WebBillingGateway,
  type WebCheckoutInput,
  type WebCheckoutResult,
} from './entitlements.js';

export type FetchLike = typeof fetch;

const ASAAS_BASE_URLS = {
  sandbox: 'https://api-sandbox.asaas.com/v3',
  production: 'https://api.asaas.com/v3',
} as const;

function planPriceBrl(env: ApiEnv, plano: PaidPlanCode): number {
  switch (plano) {
    case 'premium':
      return env.asaasPricePremiumBrl;
    case 'familiar':
      return env.asaasPriceFamiliarBrl;
    case 'profissional':
      return env.asaasPriceProfissionalBrl;
  }
}

function formatIsoDate(date: Date): string {
  return date.toISOString().slice(0, 10);
}

/**
 * Normaliza eventos nativos de webhook do Asaas (PAYMENT_RECEIVED, PAYMENT_CONFIRMED,
 * PAYMENT_OVERDUE, PAYMENT_DELETED, PAYMENT_REFUNDED, SUBSCRIPTION_DELETED) para
 * o formato canonico ja utilizado por POST /webhooks/cobranca/web.
 */
export function normalizeAsaasWebhookBody(
  body: Record<string, unknown>,
): {
  externalEventId: string;
  externalSubscriptionId: string;
  eventType: string;
} | null {
  if (typeof body.event !== 'string') return null;

  const payment = (body.payment as Record<string, unknown> | undefined) ?? {};
  const subscription =
    (body.subscription as Record<string, unknown> | undefined) ?? {};

  const asaasEvent = body.event.trim().toUpperCase();
  const paymentId =
    typeof payment.id === 'string'
      ? payment.id.trim()
      : typeof subscription.id === 'string'
        ? subscription.id.trim()
        : '';

  if (!paymentId) return null;

  const externalEventId =
    typeof body.id === 'string' && body.id.trim()
      ? body.id.trim()
      : `asaas:${asaasEvent}:${paymentId}`;

  let mappedType: string | null = null;
  switch (asaasEvent) {
    case 'PAYMENT_RECEIVED':
    case 'PAYMENT_CONFIRMED':
      mappedType = 'pagamento_confirmado';
      break;
    case 'PAYMENT_OVERDUE':
      mappedType = 'assinatura_em_graca';
      break;
    case 'PAYMENT_DELETED':
    case 'PAYMENT_REFUNDED':
    case 'SUBSCRIPTION_DELETED':
      mappedType = 'assinatura_expirada';
      break;
    default:
      return null;
  }

  return {
    externalEventId,
    externalSubscriptionId: `asaas:${paymentId}`,
    eventType: mappedType,
  };
}

/**
 * Adaptador real do gateway Web Asaas (Cartao e Pix) usando a API v3 oficial.
 * Padrao seguro: ambiente sandbox (https://api-sandbox.asaas.com/v3).
 * Credenciais lidas exclusivamente de variaveis de ambiente (Regra 7).
 */
export function createAsaasWebBillingGateway(
  env: ApiEnv,
  fetchImpl: FetchLike = fetch,
): WebBillingGateway {
  return {
    async createCheckout(input: WebCheckoutInput): Promise<WebCheckoutResult> {
      if (!env.asaasApiKey) {
        throw new BillingNotConfiguredError(
          'Gateway web Asaas ainda nao esta configurado no servidor (defina ASAAS_API_KEY no .env local). Nenhuma cobranca foi iniciada.',
          ['ASAAS_API_KEY'],
        );
      }

      const baseUrl = ASAAS_BASE_URLS[env.asaasEnvironment];
      const headers = {
        'Content-Type': 'application/json',
        access_token: env.asaasApiKey,
      };

      // 1. Busca ou cria cliente no Asaas pelo e-mail da conta
      const searchUrl = `${baseUrl}/customers?email=${encodeURIComponent(input.email)}`;
      const searchRes = await fetchImpl(searchUrl, { method: 'GET', headers });
      if (!searchRes.ok) {
        throw new Error(
          `Asaas falhou ao consultar cliente (HTTP ${searchRes.status}).`,
        );
      }
      const searchJson = (await searchRes.json()) as {
        data?: Array<{ id?: string }>;
      };

      let customerId = searchJson.data?.[0]?.id;
      if (!customerId) {
        const createCustomerRes = await fetchImpl(`${baseUrl}/customers`, {
          method: 'POST',
          headers,
          body: JSON.stringify({
            name: input.email.split('@')[0],
            email: input.email,
            externalReference: `interacaomed:${input.userId}`,
          }),
        });
        if (!createCustomerRes.ok) {
          throw new Error(
            `Asaas falhou ao registrar cliente (HTTP ${createCustomerRes.status}).`,
          );
        }
        const createdCustomer = (await createCustomerRes.json()) as {
          id?: string;
        };
        customerId = createdCustomer.id;
      }

      if (!customerId) {
        throw new Error('Asaas nao retornou customer id valido.');
      }

      // 2. Cria cobranca (PIX ou CREDIT_CARD)
      const now = new Date();
      const dueDate = new Date(now.getTime() + 2 * 24 * 60 * 60 * 1000);
      const periodEnd = new Date(now.getTime() + 30 * 24 * 60 * 60 * 1000);
      const billingType = input.metodo === 'pix' ? 'PIX' : 'CREDIT_CARD';

      const paymentRes = await fetchImpl(`${baseUrl}/payments`, {
        method: 'POST',
        headers,
        body: JSON.stringify({
          customer: customerId,
          billingType,
          value: planPriceBrl(env, input.plano),
          dueDate: formatIsoDate(dueDate),
          description: `InteracaoMed Plano ${input.plano} (${env.asaasEnvironment})`,
          externalReference: `interacaomed:${input.userId}:${input.plano}`,
        }),
      });
      if (!paymentRes.ok) {
        throw new Error(
          `Asaas falhou ao criar cobranca ${billingType} (HTTP ${paymentRes.status}).`,
        );
      }

      const payment = (await paymentRes.json()) as {
        id?: string;
        invoiceUrl?: string;
      };
      if (!payment.id) {
        throw new Error('Asaas nao retornou id da cobranca.');
      }

      let pixCopiaECola: string | null = null;
      let pixExpiraEm: string | null = null;
      let checkoutUrl: string | null = payment.invoiceUrl ?? null;

      if (input.metodo === 'pix') {
        const qrRes = await fetchImpl(
          `${baseUrl}/payments/${encodeURIComponent(payment.id)}/pixQrCode`,
          { method: 'GET', headers },
        );
        if (!qrRes.ok) {
          throw new Error(
            `Asaas falhou ao obter QR Code Pix (HTTP ${qrRes.status}).`,
          );
        }
        const qr = (await qrRes.json()) as {
          payload?: string;
          expirationDate?: string;
        };
        pixCopiaECola = qr.payload ?? null;
        pixExpiraEm = qr.expirationDate ?? null;
        checkoutUrl = null;
      }

      return {
        externalSubscriptionId: `asaas:${payment.id}`,
        provedor: `asaas_${env.asaasEnvironment}`,
        canal: input.metodo === 'pix' ? 'web_pix' : 'web_cartao',
        checkoutUrl,
        pixCopiaECola,
        pixExpiraEm,
        currentPeriodStart: now.toISOString(),
        currentPeriodEnd: periodEnd.toISOString(),
      };
    },
  };
}
