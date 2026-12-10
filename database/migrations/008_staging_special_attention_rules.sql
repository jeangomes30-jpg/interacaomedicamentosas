-- 008_staging_special_attention_rules.sql
-- Estende o staging do pipeline de importacao para armazenar regras candidatas de
-- atencao especial (Doenca de Alzheimer e TEA) com rastreabilidade completa de documento,
-- trecho oficial, licenca e fila de revisao humana obrigatoria (Regras 1, 2, 4 e 5).

CREATE TABLE IF NOT EXISTS import_staging_safety_rules (
  id UUID PRIMARY KEY,
  batch_id UUID NOT NULL REFERENCES import_staging_batches(id) ON DELETE CASCADE,
  medication_id BIGINT REFERENCES medications(id),
  medication_rxcui TEXT,
  medication_anvisa TEXT,
  medication_name TEXT NOT NULL,
  rule_type TEXT NOT NULL CHECK (rule_type IN ('alzheimer', 'tea')),
  severity TEXT NOT NULL CHECK (severity IN ('leve', 'moderada', 'grave')),
  min_age INT,
  max_age INT,
  match_value TEXT,
  summary TEXT NOT NULL,
  informative_note TEXT NOT NULL,
  source_key TEXT NOT NULL,
  source_name TEXT NOT NULL,
  source_license TEXT NOT NULL,
  commercial_use_allowed BOOLEAN NOT NULL,
  document_reference TEXT NOT NULL,
  evidence_excerpt TEXT NOT NULL,
  base_version TEXT NOT NULL,
  validation_status TEXT NOT NULL DEFAULT 'pendente' CHECK (
    validation_status IN (
      'pendente',
      'valido',
      'invalido',
      'rejeitado_licenca_nao_comercial'
    )
  ),
  validation_errors JSONB NOT NULL DEFAULT '[]'::jsonb,
  requires_human_review BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_staging_safety_rules_batch
  ON import_staging_safety_rules (batch_id);

ALTER TABLE severe_alert_review_queue
  ADD COLUMN IF NOT EXISTS safety_rule_candidate_id UUID REFERENCES import_staging_safety_rules(id) ON DELETE SET NULL;
