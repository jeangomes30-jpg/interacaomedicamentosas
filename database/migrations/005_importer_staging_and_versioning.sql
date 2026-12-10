-- 005_importer_staging_and_versioning.sql
-- Estrutura completa do pipeline de importacao em 8 passos:
-- staging obrigatorio, normalizacao RxNorm + registro ANVISA, extracao openFDA/DailyMed,
-- validacao automatica, fila de revisao humana para alertas graves (novos/alterados/removidos),
-- publicacao versionada e snapshots para rollback.

-- 1. Identificadores normalizados na tabela medications (RxNorm + ANVISA)
ALTER TABLE medications
  ADD COLUMN IF NOT EXISTS rxcui TEXT,
  ADD COLUMN IF NOT EXISTS anvisa_registration TEXT;

CREATE INDEX IF NOT EXISTS idx_medications_rxcui
  ON medications (rxcui)
  WHERE rxcui IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_medications_anvisa_registration
  ON medications (anvisa_registration)
  WHERE anvisa_registration IS NOT NULL;

-- 2. Tabelas de staging (nada vai ao ar sem passar pelo staging)
CREATE TABLE IF NOT EXISTS import_staging_batches (
  id UUID PRIMARY KEY,
  target_version TEXT NOT NULL UNIQUE,
  source_name TEXT NOT NULL,
  status TEXT NOT NULL CHECK (
    status IN (
      'coletado',
      'staged',
      'normalizado',
      'candidatos_extraidos',
      'validado',
      'aguardando_revisao_humana',
      'pronto_para_publicacao',
      'publicado',
      'revertido',
      'falhou'
    )
  ),
  scheduled_trigger TEXT NOT NULL DEFAULT 'manual',
  stats_json JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  published_at TIMESTAMPTZ,
  rolled_back_at TIMESTAMPTZ
);

CREATE TABLE IF NOT EXISTS import_staging_documents (
  id UUID PRIMARY KEY,
  batch_id UUID NOT NULL REFERENCES import_staging_batches(id) ON DELETE CASCADE,
  source_key TEXT NOT NULL CHECK (
    source_key IN ('openfda_label', 'dailymed_spl', 'drugbank_open')
  ),
  source_license TEXT NOT NULL,
  commercial_use_allowed BOOLEAN NOT NULL,
  external_id TEXT NOT NULL,
  medication_name TEXT NOT NULL,
  raw_payload JSONB NOT NULL,
  collected_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_staging_documents_batch
  ON import_staging_documents (batch_id);

CREATE TABLE IF NOT EXISTS import_staging_normalized_meds (
  id UUID PRIMARY KEY,
  batch_id UUID NOT NULL REFERENCES import_staging_batches(id) ON DELETE CASCADE,
  raw_name TEXT NOT NULL,
  canonical_name TEXT NOT NULL,
  active_ingredient TEXT NOT NULL,
  rxcui TEXT,
  anvisa_registration TEXT,
  normalization_status TEXT NOT NULL CHECK (
    normalization_status IN ('normalizado', 'parcial', 'nao_normalizado')
  ),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_staging_normalized_meds_batch
  ON import_staging_normalized_meds (batch_id);

CREATE TABLE IF NOT EXISTS import_staging_candidate_pairs (
  id UUID PRIMARY KEY,
  batch_id UUID NOT NULL REFERENCES import_staging_batches(id) ON DELETE CASCADE,
  medication_a_id BIGINT REFERENCES medications(id),
  medication_b_id BIGINT REFERENCES medications(id),
  medication_a_rxcui TEXT,
  medication_b_rxcui TEXT,
  medication_a_name TEXT NOT NULL,
  medication_b_name TEXT NOT NULL,
  severity TEXT NOT NULL CHECK (severity IN ('leve', 'moderada', 'grave')),
  summary TEXT NOT NULL,
  informative_note TEXT NOT NULL,
  source_key TEXT NOT NULL,
  source_license TEXT NOT NULL,
  commercial_use_allowed BOOLEAN NOT NULL,
  evidence_excerpt TEXT NOT NULL,
  validation_status TEXT NOT NULL DEFAULT 'pendente' CHECK (
    validation_status IN (
      'pendente',
      'valido',
      'invalido',
      'rejeitado_licenca_nao_comercial'
    )
  ),
  validation_errors JSONB NOT NULL DEFAULT '[]'::jsonb,
  change_type TEXT NOT NULL DEFAULT 'novo' CHECK (
    change_type IN ('novo', 'alterado', 'removido', 'inalterado')
  ),
  requires_human_review BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_staging_candidates_batch
  ON import_staging_candidate_pairs (batch_id);

-- 3. Evolucao da fila de revisao humana (Regra 5) para cobrir alertas graves novos, alterados e removidos
ALTER TABLE severe_alert_review_queue
  ALTER COLUMN interaction_id DROP NOT NULL;

ALTER TABLE severe_alert_review_queue
  ADD COLUMN IF NOT EXISTS batch_id UUID REFERENCES import_staging_batches(id) ON DELETE CASCADE,
  ADD COLUMN IF NOT EXISTS candidate_id UUID REFERENCES import_staging_candidate_pairs(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS payload_json JSONB NOT NULL DEFAULT '{}'::jsonb;

ALTER TABLE severe_alert_review_queue
  DROP CONSTRAINT IF EXISTS severe_alert_review_queue_proposed_action_check;

ALTER TABLE severe_alert_review_queue
  ADD CONSTRAINT severe_alert_review_queue_proposed_action_check
  CHECK (
    proposed_action IN (
      'novo',
      'alterar',
      'desativar',
      'rebaixar_gravidade',
      'remover'
    )
  );

-- 4. Snapshots versionados imutaveis para auditoria e rollback seguro
CREATE TABLE IF NOT EXISTS knowledge_base_snapshots (
  version TEXT PRIMARY KEY,
  batch_id UUID REFERENCES import_staging_batches(id),
  source_name TEXT NOT NULL,
  snapshot_json JSONB NOT NULL,
  published_by TEXT NOT NULL,
  published_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
