-- 004_interactions_and_safety_rules.sql
-- Adiciona campo de idade criptografada no perfil de saude, tabela estruturada de
-- regras de seguranca por perfil (idade, alergia, gestacao, rim e figado) e seeds
-- estritamente ficticios na tabela drug_interactions (Regras 1, 2, 4, 5 e 6 de REGRAS.md).

ALTER TABLE health_profiles
  ADD COLUMN IF NOT EXISTS idade_enc TEXT;

CREATE TABLE IF NOT EXISTS medication_safety_rules (
  id BIGSERIAL PRIMARY KEY,
  medication_id BIGINT NOT NULL REFERENCES medications(id) ON DELETE CASCADE,
  rule_type TEXT NOT NULL CHECK (rule_type IN ('idade', 'alergia', 'gestacao', 'rim', 'figado')),
  severity TEXT NOT NULL CHECK (severity IN ('leve', 'moderada', 'grave')),
  min_age INT,
  max_age INT,
  match_value TEXT,
  summary TEXT NOT NULL,
  informative_note TEXT NOT NULL,
  source_name TEXT NOT NULL,
  base_version TEXT NOT NULL,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_safety_rules_medication
  ON medication_safety_rules (medication_id)
  WHERE is_active = TRUE;

CREATE UNIQUE INDEX IF NOT EXISTS uq_medication_safety_rules_definition
  ON medication_safety_rules (
    medication_id,
    rule_type,
    COALESCE(match_value, ''),
    COALESCE(min_age, -1),
    COALESCE(max_age, -1)
  );

-- Registra versao ativa da base propria com seeds ficticios de interacoes (Regra 4)
UPDATE knowledge_base_versions
SET is_active = FALSE
WHERE source_name = 'Base Propria InteracaoMed'
  AND version <> '0.3.0-motor-ficticio';

INSERT INTO knowledge_base_versions (source_name, version, is_active, notes)
VALUES (
  'Base Propria InteracaoMed',
  '0.3.0-motor-ficticio',
  TRUE,
  'Seeds ficticios de interacoes entre pares e regras de perfil (idade, alergia, gestacao, rim e figado).'
)
ON CONFLICT (source_name, version) DO UPDATE
SET is_active = EXCLUDED.is_active,
    notes = EXCLUDED.notes;

-- Seeds ficticios de interacoes entre pares (Regra 6: apenas dados ficticios; Regra 2: linguagem informativa)
WITH med_ids AS (
  SELECT canonical_name, id FROM medications
),
seed_pairs(med_a_name, med_b_name, severity, summary, informative_note) AS (
  VALUES
    (
      'MedAlfa 500mg',
      'MedKapa 5mg',
      'grave',
      'Alerta ficticio grave: possivel potencializacao relevante entre MedAlfa 500mg e MedKapa 5mg.',
      'Informacao educativa ficticia. Converse com um medico ou farmaceutico para avaliar a combinacao; nao interrompa ou ajuste medicamentos por conta propria.'
    ),
    (
      'MedIota 300mg',
      'MedKapa 5mg',
      'grave',
      'Alerta ficticio grave: possivel risco aumentado de sangramento ficticio na combinacao de MedIota 300mg com MedKapa 5mg.',
      'Informacao educativa ficticia. Procure orientacao medica ou farmaceutica para avaliacao segura.'
    ),
    (
      'MedBeta 20mg',
      'MedGama 100mg',
      'moderada',
      'Alerta ficticio moderado: possivel efeito aditivo na pressao arterial ficticia entre MedBeta 20mg e MedGama 100mg.',
      'Informacao educativa ficticia. Recomenda-se acompanhamento profissional conforme orientacao medica.'
    ),
    (
      'MedDelta 50mg',
      'MedTeta 40mg',
      'moderada',
      'Alerta ficticio moderado: possivel alteracao na absorcao ficticia entre MedDelta 50mg e MedTeta 40mg.',
      'Informacao educativa ficticia. Consulte um profissional de saude para orientacoes sobre horarios e acompanhamento.'
    ),
    (
      'MedEpsilon 250mg',
      'MedZeta 10mg',
      'leve',
      'Alerta ficticio leve: possivel desconforto leve reportado em dados ficticios entre MedEpsilon 250mg e MedZeta 10mg.',
      'Informacao educativa ficticia. Caso perceba sintomas incomuns, converse com um profissional de saude.'
    )
)
INSERT INTO drug_interactions (
  medication_a_id,
  medication_b_id,
  severity,
  summary,
  informative_note,
  source_name,
  base_version,
  is_active,
  human_reviewed_by,
  human_reviewed_at
)
SELECT
  LEAST(a.id, b.id),
  GREATEST(a.id, b.id),
  s.severity,
  s.summary,
  s.informative_note,
  'Base Propria InteracaoMed',
  '0.3.0-motor-ficticio',
  TRUE,
  'curadoria-ficticia',
  NOW()
FROM seed_pairs s
INNER JOIN med_ids a ON a.canonical_name = s.med_a_name
INNER JOIN med_ids b ON b.canonical_name = s.med_b_name
ON CONFLICT (medication_a_id, medication_b_id) DO NOTHING;

-- Seeds ficticios de regras de perfil (idade, alergia, gestacao, rim e figado)
WITH med_ids AS (
  SELECT canonical_name, id FROM medications
),
seed_rules(med_name, rule_type, severity, min_age, max_age, match_value, summary, informative_note) AS (
  VALUES
    (
      'MedAlfa 500mg',
      'alergia',
      'grave',
      NULL::INT,
      NULL::INT,
      'sulfamida ficticia',
      'Alerta ficticio de alergia: MedAlfa 500mg pertence a classe ficticia associada a sulfamida ficticia.',
      'Informacao educativa ficticia. Informe suas alergias ao medico ou farmaceutico antes de utilizar este medicamento.'
    ),
    (
      'MedBeta 20mg',
      'idade',
      'grave',
      NULL::INT,
      12,
      NULL::TEXT,
      'Alerta ficticio de idade: restricao etaria ficticia registrada para MedBeta 20mg em menores de 13 anos.',
      'Informacao educativa ficticia. Consulte um pediatra ou medico responsavel para avaliacao adequada.'
    ),
    (
      'MedIota 300mg',
      'idade',
      'moderada',
      65,
      NULL::INT,
      NULL::TEXT,
      'Alerta ficticio de idade: atencao adicional registrada para MedIota 300mg em pessoas com 65 anos ou mais.',
      'Informacao educativa ficticia. Converse com um profissional de saude sobre acompanhamento adequado.'
    ),
    (
      'MedDelta 50mg',
      'gestacao',
      'grave',
      NULL::INT,
      NULL::INT,
      'gestante',
      'Alerta ficticio de gestacao: MedDelta 50mg possui alerta grave registrado na base ficticia durante a gestacao.',
      'Informacao educativa ficticia. Procure orientacao medica obstetrica antes de qualquer decisao.'
    ),
    (
      'MedZeta 10mg',
      'gestacao',
      'moderada',
      NULL::INT,
      NULL::INT,
      'ambos',
      'Alerta ficticio de gestacao/lactacao: MedZeta 10mg requer avaliacao profissional durante gestacao ou lactacao.',
      'Informacao educativa ficticia. Converse com um medico ou farmaceutico.'
    ),
    (
      'MedGama 100mg',
      'rim',
      'grave',
      NULL::INT,
      NULL::INT,
      'renal',
      'Alerta ficticio renal: MedGama 100mg possui alerta registrado para perfis com condicao renal declarada.',
      'Informacao educativa ficticia. Converse com seu medico para avaliar a funcao renal e o acompanhamento necessario.'
    ),
    (
      'MedDelta 50mg',
      'figado',
      'moderada',
      NULL::INT,
      NULL::INT,
      'hepatica',
      'Alerta ficticio hepatico: MedDelta 50mg possui alerta registrado para perfis com condicao hepatica declarada.',
      'Informacao educativa ficticia. Converse com seu medico para avaliacao hepatica adequada.'
    )
)
INSERT INTO medication_safety_rules (
  medication_id,
  rule_type,
  severity,
  min_age,
  max_age,
  match_value,
  summary,
  informative_note,
  source_name,
  base_version,
  is_active
)
SELECT
  m.id,
  r.rule_type,
  r.severity,
  r.min_age,
  r.max_age,
  r.match_value,
  r.summary,
  r.informative_note,
  'Base Propria InteracaoMed',
  '0.3.0-motor-ficticio',
  TRUE
FROM seed_rules r
INNER JOIN med_ids m ON m.canonical_name = r.med_name
ON CONFLICT DO NOTHING;
