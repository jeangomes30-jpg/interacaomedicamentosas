# InteracaoMed — App de Interações Medicamentosas

Aplicativo único em **Flutter** (Android, iOS e Web) conectado a um backend único (**Node.js + TypeScript + Fastify + PostgreSQL**).

> **Importante:** Leia [REGRAS.md](./REGRAS.md) antes de qualquer alteração no projeto.

## Estrutura do Projeto

```text
interacaomed/
├── REGRAS.md                # Regras invioláveis de produto, segurança e governança
├── .env.example             # Modelo de variáveis de ambiente (sem segredos)
├── apps/
│   └── flutter_app/         # App único Flutter (Android, iOS e Web)
├── services/
│   ├── api/                 # API HTTP (Fastify + PostgreSQL) — inclui GET /saude
│   └── importer/            # Pipeline de migrations e importação estruturada
├── database/
│   └── migrations/          # Migrations SQL versionadas do PostgreSQL
└── tests/                   # Testes automatizados da API e documentação de testes
```

## Configuração Inicial

1. Copie `.env.example` para `.env` na raiz do projeto e informe sua `DATABASE_URL` (ex.: Supabase, Neon ou PostgreSQL local):
   ```powershell
   Copy-Item .env.example .env
   ```
2. Aplique as migrations SQL no PostgreSQL:
   ```powershell
   npm --prefix services/importer install
   npm --prefix services/importer run migrate
   ```
3. Inicie o backend:
   ```powershell
   npm --prefix services/api install
   npm --prefix services/api run dev
   ```
   Verifique o status em `GET http://localhost:3333/saude`.

4. Execute o aplicativo Flutter:
   - **Web (Chrome):**
     ```powershell
     cd apps/flutter_app
     flutter run -d chrome --dart-define=API_BASE_URL=http://localhost:3333
     ```
   - **Mobile (Android Emulator — usa `10.0.2.2` para acessar o `localhost` da máquina host):**
     ```powershell
     cd apps/flutter_app
     flutter run -d android --dart-define=API_BASE_URL=http://10.0.2.2:3333
     ```
   - **iOS (macOS + Xcode):**
     ```bash
     cd apps/flutter_app
     flutter run -d ios --dart-define=API_BASE_URL=http://localhost:3333
     ```
