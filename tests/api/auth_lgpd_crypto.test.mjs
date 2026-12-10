import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import test from 'node:test';
import { buildApp } from '../../services/api/dist/app.js';
import { loadApiEnv } from '../../services/api/dist/config/env.js';
import { InMemoryApiRepository } from '../../services/api/dist/repositories/memory.js';
import { HealthFieldCipher } from '../../services/api/dist/security/encryption.js';

function createTestEnv(overrides = {}) {
  return loadApiEnv({
    API_HOST: '127.0.0.1',
    API_PORT: '0',
    CORS_ORIGIN: '*',
    JWT_SECRET: randomBytes(32).toString('hex'),
    JWT_EXPIRES_IN_SECONDS: '3600',
    HEALTH_ENCRYPTION_KEY: randomBytes(32).toString('hex'),
    LGPD_CURRENT_TERMS_VERSION: '1.0.0',
    KNOWLEDGE_BASE_SOURCE: 'Base Propria InteracaoMed',
    KNOWLEDGE_BASE_VERSION: '0.2.0-seed-ficticio',
    ...overrides,
  });
}

async function createTestServer(envOverrides = {}) {
  const repo = new InMemoryApiRepository();
  const env = createTestEnv(envOverrides);
  const app = await buildApp({
    env,
    repo,
    db: {
      pool: null,
      async checkHealth() {
        return { configurado: true, status: 'conectado', latencia_ms: 1 };
      },
      async close() {},
    },
  });
  return { app, repo, env };
}

test('Cadastro, login, anti-auto-escalonamento de plano e /auth/eu', async () => {
  const { app, repo } = await createTestServer();
  try {
    // Tentativa de enviar plano pago no cadastro deve ser ignorada (sempre inicia gratuito)
    const signup = await app.inject({
      method: 'POST',
      url: '/auth/cadastro',
      payload: {
        nome: 'Usuario Ficticio Um',
        email: 'ficticio.um@exemplo.test',
        senha: 'SenhaFicticia#123',
        plano: 'familia',
      },
    });
    assert.equal(signup.statusCode, 201);
    const signupBody = signup.json();
    assert.equal(signupBody.usuario.email, 'ficticio.um@exemplo.test');
    assert.equal(signupBody.usuario.plano.codigo, 'gratuito');
    assert.equal(signupBody.usuario.plano.alertas_graves_liberados, true);
    assert.equal('senhaHash' in signupBody.usuario, false);
    assert.ok(typeof signupBody.token === 'string' && signupBody.token.length > 20);

    // Senha deve estar com hash scrypt no repositorio, nunca em texto plano
    const storedUser = await repo.findUserByEmail('ficticio.um@exemplo.test');
    assert.ok(storedUser);
    assert.ok(storedUser.senhaHash.startsWith('scrypt$'));
    assert.equal(storedUser.senhaHash.includes('SenhaFicticia#123'), false);

    // Email duplicado retorna 409
    const duplicate = await app.inject({
      method: 'POST',
      url: '/auth/cadastro',
      payload: {
        nome: 'Outro Ficticio',
        email: 'FICTICIO.UM@exemplo.test',
        senha: 'SenhaFicticia#456',
      },
    });
    assert.equal(duplicate.statusCode, 409);

    // Login com senha invalida retorna 401
    const badLogin = await app.inject({
      method: 'POST',
      url: '/auth/login',
      payload: {
        email: 'ficticio.um@exemplo.test',
        senha: 'SenhaErrada#999',
      },
    });
    assert.equal(badLogin.statusCode, 401);

    // Login valido retorna token funcional em /auth/eu
    const login = await app.inject({
      method: 'POST',
      url: '/auth/login',
      payload: {
        email: 'ficticio.um@exemplo.test',
        senha: 'SenhaFicticia#123',
      },
    });
    assert.equal(login.statusCode, 200);
    const { token } = login.json();

    const me = await app.inject({
      method: 'GET',
      url: '/auth/eu',
      headers: { authorization: `Bearer ${token}` },
    });
    assert.equal(me.statusCode, 200);
    assert.equal(me.json().usuario.email, 'ficticio.um@exemplo.test');
    assert.equal(me.json().lgpd.consentimento_ativo, false);
  } finally {
    await app.close();
  }
});

test('Consentimento LGPD registra data e versao do termo e controla escrita de dados de saude', async () => {
  const { app } = await createTestServer();
  try {
    const signup = await app.inject({
      method: 'POST',
      url: '/auth/cadastro',
      payload: {
        nome: 'Usuario Ficticio LGPD',
        email: 'ficticio.lgpd@exemplo.test',
        senha: 'SenhaFicticia#123',
      },
    });
    const { token } = signup.json();
    const auth = { authorization: `Bearer ${token}` };

    // Sem consentimento LGPD, criar perfil de saude deve ser bloqueado (403)
    const blocked = await app.inject({
      method: 'POST',
      url: '/perfis-saude',
      headers: auth,
      payload: {
        apelido: 'Perfil Ficticio Principal',
        alergias: ['Alergeno Ficticio A'],
      },
    });
    assert.equal(blocked.statusCode, 403);
    assert.equal(blocked.json().codigo, 'CONSENTIMENTO_LGPD_OBRIGATORIO');

    // Registra consentimento LGPD com versao atual do termo
    const consent = await app.inject({
      method: 'POST',
      url: '/lgpd/consentimentos',
      headers: auth,
      payload: {
        termo_versao: '1.0.0',
        aceito: true,
      },
    });
    assert.equal(consent.statusCode, 201);
    const consentBody = consent.json();
    assert.equal(consentBody.consentimento.termo_versao, '1.0.0');
    assert.equal(consentBody.consentimento.aceito, true);
    assert.ok(!Number.isNaN(Date.parse(consentBody.consentimento.aceito_em)));
    assert.equal(consentBody.consentimento.revogado_em, null);

    // Agora criar perfil de saude e permitido
    const created = await app.inject({
      method: 'POST',
      url: '/perfis-saude',
      headers: auth,
      payload: {
        apelido: 'Perfil Ficticio Principal',
        alergias: ['Alergeno Ficticio A'],
      },
    });
    assert.equal(created.statusCode, 201);

    // Revogacao do consentimento registra revogado_em e volta a bloquear escrita
    const revoke = await app.inject({
      method: 'POST',
      url: '/lgpd/consentimentos',
      headers: auth,
      payload: {
        termo_versao: '1.0.0',
        aceito: false,
      },
    });
    assert.equal(revoke.statusCode, 201);
    assert.ok(revoke.json().consentimento.revogado_em);

    const history = await app.inject({
      method: 'GET',
      url: '/lgpd/consentimentos',
      headers: auth,
    });
    assert.equal(history.statusCode, 200);
    assert.equal(history.json().ativo, false);
    assert.equal(history.json().historico.length, 2);

    const blockedUpdate = await app.inject({
      method: 'PUT',
      url: `/perfis-saude/${created.json().perfil.id}`,
      headers: auth,
      payload: {
        apelido: 'Perfil Atualizado',
        alergias: [],
      },
    });
    assert.equal(blockedUpdate.statusCode, 403);
    assert.equal(blockedUpdate.json().codigo, 'CONSENTIMENTO_LGPD_OBRIGATORIO');
  } finally {
    await app.close();
  }
});

test('Criptografia em repouso AES-256-GCM protege todos os campos sensiveis de saude', async () => {
  const { app, repo, env } = await createTestServer();
  try {
    const signup = await app.inject({
      method: 'POST',
      url: '/auth/cadastro',
      payload: {
        nome: 'Usuario Ficticio Cripto',
        email: 'ficticio.cripto@exemplo.test',
        senha: 'SenhaFicticia#123',
        consentimento_lgpd: { aceito: true, termo_versao: '1.0.0' },
      },
    });
    const { token } = signup.json();
    const auth = { authorization: `Bearer ${token}` };

    const createProfile = await app.inject({
      method: 'POST',
      url: '/perfis-saude',
      headers: auth,
      payload: {
        apelido: 'Perfil Ficticio Cripto',
        alergias: ['Corante Ficticio Azul-99'],
        condicoes: ['Condicao Ficticia Exemplo-B'],
        observacoes_saude: 'Nota confidencial ficticia de teste 777',
        gestante_ou_lactante: 'nao',
      },
    });
    assert.equal(createProfile.statusCode, 201);
    const profileId = createProfile.json().perfil.id;

    // Inspeciona o registro bruto persistido no repositorio
    const rawProfile = repo.profiles.get(profileId);
    assert.ok(rawProfile);
    assert.ok(rawProfile.alergiasEnc.startsWith('enc:v1:'));
    assert.ok(rawProfile.condicoesEnc.startsWith('enc:v1:'));
    assert.ok(rawProfile.observacoesSaudeEnc.startsWith('enc:v1:'));
    assert.ok(rawProfile.gestanteOuLactanteEnc.startsWith('enc:v1:'));

    const serializedRaw = JSON.stringify(rawProfile);
    assert.equal(serializedRaw.includes('Corante Ficticio Azul-99'), false);
    assert.equal(serializedRaw.includes('Condicao Ficticia Exemplo-B'), false);
    assert.equal(serializedRaw.includes('Nota confidencial ficticia de teste 777'), false);

    // Leitura via API devolve dados descriptografados corretamente
    const getProfile = await app.inject({
      method: 'GET',
      url: `/perfis-saude/${profileId}`,
      headers: auth,
    });
    assert.equal(getProfile.statusCode, 200);
    assert.deepEqual(getProfile.json().perfil.alergias, ['Corante Ficticio Azul-99']);
    assert.deepEqual(getProfile.json().perfil.condicoes, ['Condicao Ficticia Exemplo-B']);
    assert.equal(
      getProfile.json().perfil.observacoes_saude,
      'Nota confidencial ficticia de teste 777',
    );

    // Observacao de posologia na lista tambem e criptografada em repouso
    const createList = await app.inject({
      method: 'POST',
      url: '/listas-medicamentos',
      headers: auth,
      payload: {
        profile_id: profileId,
        nome: 'Lista Ficticia Rotina',
        itens: [
          {
            medication_id: 1,
            posologia_observacao: 'Horario ficticio reservado 08h00',
          },
        ],
      },
    });
    assert.equal(createList.statusCode, 201);
    const listId = createList.json().lista.id;
    const rawList = repo.medicationLists.get(listId);
    assert.ok(rawList);
    assert.ok(rawList.itens[0].posologiaObservacaoEnc.startsWith('enc:v1:'));
    assert.equal(
      JSON.stringify(rawList).includes('Horario ficticio reservado 08h00'),
      false,
    );

    // Chave diferente ou AAD adulterado deve falhar na autenticacao GCM
    const wrongCipher = new HealthFieldCipher(randomBytes(32).toString('hex'));
    assert.throws(() =>
      wrongCipher.decryptString(
        rawProfile.observacoesSaudeEnc,
        `hp:${rawProfile.userId}:${rawProfile.id}:observacoes_saude`,
      ),
    );
    const sameCipher = new HealthFieldCipher(env.healthEncryptionKey);
    assert.throws(() =>
      sameCipher.decryptString(
        rawProfile.observacoesSaudeEnc,
        `hp:${rawProfile.userId}:${rawProfile.id}:campo_errado`,
      ),
    );
  } finally {
    await app.close();
  }
});

test('Isolamento entre usuarios e falha segura sem segredos em variaveis de ambiente (Regra 7)', async () => {
  const { app } = await createTestServer();
  try {
    const u1 = await app.inject({
      method: 'POST',
      url: '/auth/cadastro',
      payload: {
        nome: 'Ficticio A',
        email: 'ficticio.a@exemplo.test',
        senha: 'SenhaFicticia#123',
        consentimento_lgpd: { aceito: true, termo_versao: '1.0.0' },
      },
    });
    const u2 = await app.inject({
      method: 'POST',
      url: '/auth/cadastro',
      payload: {
        nome: 'Ficticio B',
        email: 'ficticio.b@exemplo.test',
        senha: 'SenhaFicticia#123',
        consentimento_lgpd: { aceito: true, termo_versao: '1.0.0' },
      },
    });

    const tokenA = u1.json().token;
    const tokenB = u2.json().token;

    const created = await app.inject({
      method: 'POST',
      url: '/perfis-saude',
      headers: { authorization: `Bearer ${tokenA}` },
      payload: { apelido: 'Perfil Privado A', alergias: ['Teste A'] },
    });
    const profileIdA = created.json().perfil.id;

    // Usuario B nao pode ler, atualizar ou excluir perfil do Usuario A
    const readByB = await app.inject({
      method: 'GET',
      url: `/perfis-saude/${profileIdA}`,
      headers: { authorization: `Bearer ${tokenB}` },
    });
    assert.equal(readByB.statusCode, 404);

    const deleteByB = await app.inject({
      method: 'DELETE',
      url: `/perfis-saude/${profileIdA}`,
      headers: { authorization: `Bearer ${tokenB}` },
    });
    assert.equal(deleteByB.statusCode, 404);
  } finally {
    await app.close();
  }

  // Sem JWT_SECRET configurado nao ha fallback hardcoded (Regra 7)
  const noSecret = await createTestServer({ JWT_SECRET: '' });
  try {
    const res = await noSecret.app.inject({
      method: 'POST',
      url: '/auth/cadastro',
      payload: {
        nome: 'Sem Segredo',
        email: 'sem.segredo@exemplo.test',
        senha: 'SenhaFicticia#123',
      },
    });
    assert.equal(res.statusCode, 503);
    assert.equal(res.json().codigo, 'JWT_NAO_CONFIGURADO');
  } finally {
    await noSecret.app.close();
  }
});
