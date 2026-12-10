-- 003_seed_fictitious_medications.sql
-- Seeds estritamente ficticios de medicamentos para desenvolvimento e testes (Regra 6 de REGRAS.md).
-- Nenhuma interacao medicamentosa e inserida nesta etapa.

INSERT INTO knowledge_base_versions (source_name, version, is_active, notes)
VALUES (
  'Base Propria InteracaoMed',
  '0.2.0-seed-ficticio',
  TRUE,
  'Seeds ficticios de medicamentos para validacao de busca e listas na base propria.'
)
ON CONFLICT (source_name, version) DO NOTHING;

INSERT INTO medications (canonical_name, active_ingredient, synonyms)
VALUES
  ('MedAlfa 500mg', 'Alfamida Ficticia', ARRAY['Alfacaps', 'Alfa-500']),
  ('MedBeta 20mg', 'Betazol Ficticio', ARRAY['Betacor', 'Beta-20']),
  ('MedGama 100mg', 'Gamaprila Ficticia', ARRAY['Gamapress', 'Gama-100']),
  ('MedDelta 50mg', 'Deltastatina Ficticia', ARRAY['Deltalip', 'Delta-50']),
  ('MedEpsilon 250mg', 'Epsilonina Ficticia', ARRAY['Epsi', 'Epsi-250']),
  ('MedZeta 10mg', 'Zetamida Ficticia', ARRAY['Zetaplus', 'Zeta-10']),
  ('MedEta 75mg', 'Etacina Ficticia', ARRAY['Etacard', 'Eta-75']),
  ('MedTeta 40mg', 'Tetaprazol Ficticio', ARRAY['Tetagast', 'Teta-40']),
  ('MedIota 300mg', 'Iotabufeno Ficticio', ARRAY['Iotador', 'Iota-300']),
  ('MedKapa 5mg', 'Kapavarina Ficticia', ARRAY['Kapacoag', 'Kapa-5'])
ON CONFLICT (canonical_name) DO NOTHING;
