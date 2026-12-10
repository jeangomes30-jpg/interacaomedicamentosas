-- 007_safety_rules_alzheimer_tea.sql
-- Estende o CHECK de rule_type em medication_safety_rules para suportar atencao especial
-- a Doenca de Alzheimer ('alzheimer') e TEA ('tea'), sem alterar regras existentes
-- e sem inserir nenhuma regra real ou seed real (regras reais entram apenas via pipeline
-- oficial com staging + revisao humana - Regras 1 e 5 de REGRAS.md).
-- Tambem adiciona campo criptografado opcional para cuidador/responsavel legal em health_profiles (LGPD).

ALTER TABLE medication_safety_rules
  DROP CONSTRAINT IF EXISTS medication_safety_rules_rule_type_check;

ALTER TABLE medication_safety_rules
  ADD CONSTRAINT medication_safety_rules_rule_type_check
  CHECK (
    rule_type IN (
      'idade',
      'alergia',
      'gestacao',
      'rim',
      'figado',
      'alzheimer',
      'tea'
    )
  );

ALTER TABLE health_profiles
  ADD COLUMN IF NOT EXISTS responsavel_cuidador_enc TEXT;
