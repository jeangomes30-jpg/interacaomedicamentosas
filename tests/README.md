# Testes Automatizados

- `tests/api/saude.test.mjs`: testes do endpoint `GET /saude` (PostgreSQL conectado, desconectado e não configurado).
- `tests/api/auth_lgpd_crypto.test.mjs`: testes de cadastro/login JWT, consentimento LGPD com data e versão do termo, criptografia em repouso AES-256-GCM nos campos de saúde, isolamento entre usuários e exigência de segredos via variáveis de ambiente (Regra 7).
- `tests/api/plan_permissions_and_medications.test.mjs`: testes de permissões server-side para os 4 planos (`gratuito`, `premium`, `familiar`, `profissional`), limites de perfis/listas/medicamentos por lista e busca exclusiva na base própria com seeds fictícios.
- `tests/api/interaction_engine.test.mjs`: testes do motor isolado de interações (auditoria estática sem rede/LLM, par grave, par moderado, par sem interação conhecida, regra de alergia, idade, gestação, rim e fígado, ordenação por gravidade, fonte/versão em cada item e integração via API no plano gratuito).
- `tests/api/billing_sync_and_pdf.test.mjs`: testes da cobrança em duas vias (lojas mobile Google Play/App Store + gateway web Cartão/Pix com webhooks HMAC idempotentes), sincronização cross-platform no mesmo login e geração de relatório da consulta em PDF (`application/pdf`).
- `tests/importer/pipeline.test.mjs`: testes do pipeline de importação em 8 passos (bloqueio RxNav Interactions e DrugBank web checker, bloqueio comercial do DrugBank aberto CC BY-NC, staging obrigatório, normalização RxNorm+ANVISA, extração openFDA/DailyMed, validação automática, fila humana para alertas graves novos/alterados/removidos, publicação versionada e rollback).
- `apps/flutter_app/test/`: testes de widget e layout responsivo do aplicativo Flutter.

## Como executar

### Backend + Importer
```powershell
npm --prefix services/api run build
npm --prefix services/importer run build
node --test tests/api/saude.test.mjs tests/api/auth_lgpd_crypto.test.mjs tests/api/plan_permissions_and_medications.test.mjs tests/api/interaction_engine.test.mjs tests/api/billing_sync_and_pdf.test.mjs tests/importer/pipeline.test.mjs
```

### Flutter
```powershell
cd apps/flutter_app
flutter test
```
