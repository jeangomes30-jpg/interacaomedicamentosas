-- 006_plans_billing_and_subscriptions.sql
-- Atualiza os 4 planos oficiais (gratuito, premium, familiar, profissional)
-- e cria tabelas para cobranca em duas vias (lojas mobile + gateway web cartao/Pix)
-- com sincronizacao unificada de status/entitlement por usuario no backend.

-- 1. Normaliza valores legados (se existirem) antes de atualizar a constraint de planos
UPDATE users SET plano = 'premium' WHERE plano = 'plus';
UPDATE users SET plano = 'familiar' WHERE plano = 'familia';

ALTER TABLE users
  DROP CONSTRAINT IF EXISTS users_plano_check;

ALTER TABLE users
  ADD CONSTRAINT users_plano_check
  CHECK (plano IN ('gratuito', 'premium', 'familiar', 'profissional'));

-- 2. Assinaturas unificadas entre plataformas (mesmo user_id libera mobile e web)
CREATE TABLE IF NOT EXISTS subscriptions (
  id UUID PRIMARY KEY,
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  plano TEXT NOT NULL CHECK (plano IN ('gratuito', 'premium', 'familiar', 'profissional')),
  status TEXT NOT NULL CHECK (status IN ('pendente', 'ativa', 'em_graca', 'cancelada', 'expirada')),
  canal TEXT NOT NULL CHECK (canal IN ('google_play', 'app_store', 'web_cartao', 'web_pix')),
  provedor TEXT NOT NULL,
  external_subscription_id TEXT NOT NULL UNIQUE,
  current_period_start TIMESTAMPTZ NOT NULL,
  current_period_end TIMESTAMPTZ NOT NULL,
  canceled_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_subscriptions_user_status
  ON subscriptions (user_id, status);

-- 3. Registro idempotente e auditavel de eventos de cobranca (webhooks/recibos)
CREATE TABLE IF NOT EXISTS billing_events (
  id UUID PRIMARY KEY,
  external_event_id TEXT NOT NULL UNIQUE,
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  canal TEXT NOT NULL CHECK (canal IN ('google_play', 'app_store', 'web_cartao', 'web_pix')),
  event_type TEXT NOT NULL,
  payload_json JSONB NOT NULL DEFAULT '{}'::jsonb,
  processed_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_billing_events_user
  ON billing_events (user_id, processed_at DESC);
