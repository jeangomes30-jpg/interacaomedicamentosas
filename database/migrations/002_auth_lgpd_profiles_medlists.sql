-- 002_auth_lgpd_profiles_medlists.sql
-- Tabelas de autenticacao, consentimento LGPD, perfis de saude (criptografados em repouso)
-- e listas de medicamentos vinculadas exclusivamente a tabela medications (base propria).

CREATE TABLE IF NOT EXISTS users (
  id UUID PRIMARY KEY,
  nome TEXT NOT NULL,
  email TEXT NOT NULL UNIQUE,
  senha_hash TEXT NOT NULL,
  plano TEXT NOT NULL DEFAULT 'gratuito' CHECK (plano IN ('gratuito', 'plus', 'familia')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS lgpd_consents (
  id UUID PRIMARY KEY,
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  termo_versao TEXT NOT NULL,
  finalidade TEXT NOT NULL DEFAULT 'tratamento_dados_saude_informativo',
  aceito BOOLEAN NOT NULL,
  aceito_em TIMESTAMPTZ NOT NULL,
  revogado_em TIMESTAMPTZ,
  ip_hash TEXT,
  user_agent TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_lgpd_consents_user_date
  ON lgpd_consents (user_id, aceito_em DESC);

-- Todos os campos sensiveis de saude sao armazenados exclusivamente criptografados (AES-256-GCM)
CREATE TABLE IF NOT EXISTS health_profiles (
  id UUID PRIMARY KEY,
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  apelido TEXT NOT NULL,
  alergias_enc TEXT NOT NULL,
  condicoes_enc TEXT NOT NULL,
  observacoes_saude_enc TEXT NOT NULL,
  gestante_ou_lactante_enc TEXT NOT NULL,
  encryption_version TEXT NOT NULL DEFAULT 'aes-256-gcm-v1',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_health_profiles_user
  ON health_profiles (user_id);

CREATE TABLE IF NOT EXISTS medication_lists (
  id UUID PRIMARY KEY,
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  profile_id UUID NOT NULL REFERENCES health_profiles(id) ON DELETE CASCADE,
  nome TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_medication_lists_user_profile
  ON medication_lists (user_id, profile_id);

-- FK para medications(id) garante que apenas medicamentos da base propria possam ser adicionados
CREATE TABLE IF NOT EXISTS medication_list_items (
  id UUID PRIMARY KEY,
  list_id UUID NOT NULL REFERENCES medication_lists(id) ON DELETE CASCADE,
  medication_id BIGINT NOT NULL REFERENCES medications(id),
  posologia_observacao_enc TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (list_id, medication_id)
);

CREATE INDEX IF NOT EXISTS idx_medications_canonical_lower
  ON medications (LOWER(canonical_name));

CREATE INDEX IF NOT EXISTS idx_medications_ingredient_lower
  ON medications (LOWER(active_ingredient));
