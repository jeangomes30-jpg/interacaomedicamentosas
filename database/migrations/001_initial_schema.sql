-- 001_initial_schema.sql
-- Estrutura inicial da base propria de interacoes medicamentosas.
-- Alinhado com REGRAS.md:
--   Regra 1: base propria estruturada como fonte exclusiva
--   Regra 4: rastreabilidade de fonte e versao da base
--   Regra 5: trava contra remocao automatica de alerta grave sem revisao humana

CREATE TABLE IF NOT EXISTS knowledge_base_versions (
  id BIGSERIAL PRIMARY KEY,
  source_name TEXT NOT NULL,
  version TEXT NOT NULL,
  published_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  is_active BOOLEAN NOT NULL DEFAULT FALSE,
  notes TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (source_name, version)
);

CREATE TABLE IF NOT EXISTS medications (
  id BIGSERIAL PRIMARY KEY,
  canonical_name TEXT NOT NULL UNIQUE,
  active_ingredient TEXT NOT NULL,
  synonyms TEXT[] NOT NULL DEFAULT '{}',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS drug_interactions (
  id BIGSERIAL PRIMARY KEY,
  medication_a_id BIGINT NOT NULL REFERENCES medications(id),
  medication_b_id BIGINT NOT NULL REFERENCES medications(id),
  severity TEXT NOT NULL CHECK (severity IN ('leve', 'moderada', 'grave')),
  summary TEXT NOT NULL,
  informative_note TEXT NOT NULL,
  source_name TEXT NOT NULL,
  base_version TEXT NOT NULL,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  human_reviewed_by TEXT,
  human_reviewed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CHECK (medication_a_id < medication_b_id),
  UNIQUE (medication_a_id, medication_b_id)
);

-- Fila de revisao humana para qualquer tentativa automatica de alterar ou remover alerta grave (Regra 5)
CREATE TABLE IF NOT EXISTS severe_alert_review_queue (
  id BIGSERIAL PRIMARY KEY,
  interaction_id BIGINT NOT NULL REFERENCES drug_interactions(id),
  proposed_action TEXT NOT NULL CHECK (proposed_action IN ('desativar', 'rebaixar_gravidade', 'remover')),
  proposed_severity TEXT,
  source_batch TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pendente' CHECK (status IN ('pendente', 'aprovado', 'rejeitado')),
  reviewed_by TEXT,
  reviewed_at TIMESTAMPTZ,
  review_notes TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Protecao em nivel de banco contra remocao ou desativacao automatica de alertas graves sem revisao humana
CREATE OR REPLACE FUNCTION prevent_auto_remove_severe_interaction()
RETURNS TRIGGER AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    IF OLD.severity = 'grave' THEN
      RAISE EXCEPTION 'Regra 5: exclusao direta de alerta grave bloqueada; requer processo com revisao humana.';
    END IF;
    RETURN OLD;
  END IF;

  IF TG_OP = 'UPDATE' AND OLD.severity = 'grave' THEN
    IF (NEW.is_active = FALSE OR NEW.severity <> 'grave')
       AND (NEW.human_reviewed_by IS NULL OR NEW.human_reviewed_at IS NULL) THEN
      RAISE EXCEPTION 'Regra 5: alerta grave nao pode ser desativado ou rebaixado automaticamente sem revisao humana.';
    END IF;
  END IF;

  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_prevent_auto_remove_severe_interaction ON drug_interactions;

CREATE TRIGGER trg_prevent_auto_remove_severe_interaction
BEFORE UPDATE OR DELETE ON drug_interactions
FOR EACH ROW
EXECUTE FUNCTION prevent_auto_remove_severe_interaction();
