import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import test from 'node:test';
import { buildApp } from '../../services/api/dist/app.js';
import { loadApiEnv } from '../../services/api/dist/config/env.js';
import { InMemoryApiRepository } from '../../services/api/dist/repositories/memory.js';

async function createTestServer() {
  const repo = new InMemoryApiRepository();
  const env = loadApiEnv({
    API_HOST: '127.0.0.1',
    API_PORT: '0',
    CORS_ORIGIN: '*',
    JWT_SECRET: randomBytes(32).toString('hex'),
    JWT_EXPIRES_IN_SECONDS: '3600',
    HEALTH_ENCRYPTION_KEY: randomBytes(32).toString('hex'),
    LGPD_CURRENT_TERMS_VERSION: '1.0.0',
    KNOWLEDGE_BASE_SOURCE: 'Base Propria InteracaoMed',
    KNOWLEDGE_BASE_VERSION: '0.3.0-motor-ficticio',
  });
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
  return { app, repo };
}

async function registerWithConsent(app, email) {
  const res = await app.inject({
    method: 'POST',
    url: '/auth/cadastro',
    payload: {
      nome: 'Usuario Ficticio Planos',
      email,
      senha: 'SenhaFicticia#123',
      consentimento_lgpd: { aceito: true, termo_versao: '1.0.0' },
    },
  });
  assert.equal(res.statusCode, 201);
  return res.json();
}

test('GET /planos expoe os 4 planos oficiais com alertas graves liberados em todos', async () => {
  const { app } = await createTestServer();
  try {
    const res = await app.inject({ method: 'GET', url: '/planos' });
    assert.equal(res.statusCode, 200);
    const body = res.json();
    const codigos = body.planos.map((p) => p.codigo);
    assert.deepEqual(codigos, ['gratuito', 'premium', 'familiar', 'profissional']);
    for (const plano of body.planos) {
      assert.equal(plano.alertas_graves_liberados, true);
    }
    assert.equal(body.politica_seguranca.alertas_graves_em_todos_os_planos, true);
  } finally {
    await app.close();
  }
});

test('Permissoes por plano no servidor: Gratuito (1 perfil, 1 lista, 5 meds/lista) libera vaga ao excluir', async () => {
  const { app } = await createTestServer();
  try {
    const { token } = await registerWithConsent(app, 'plano.gratuito@exemplo.test');
    const auth = { authorization: `Bearer ${token}` };

    const first = await app.inject({
      method: 'POST',
      url: '/perfis-saude',
      headers: auth,
      payload: { apelido: 'Perfil Ficticio 1', alergias: [] },
    });
    assert.equal(first.statusCode, 201);
    assert.equal(first.json().cota.plano, 'gratuito');
    assert.equal(first.json().cota.limite, 1);
    assert.equal(first.json().cota.alertas_graves_sempre_gratuitos, true);

    const second = await app.inject({
      method: 'POST',
      url: '/perfis-saude',
      headers: auth,
      payload: { apelido: 'Perfil Ficticio 2', alergias: [] },
    });
    assert.equal(second.statusCode, 403);
    assert.equal(second.json().codigo, 'LIMITE_PLANO_PERFIS_SAUDE');
    assert.equal(second.json().limite, 1);

    // 6 medicamentos na mesma lista deve ser bloqueado no plano gratuito (limite = 5)
    const tooManyMeds = await app.inject({
      method: 'POST',
      url: '/listas-medicamentos',
      headers: auth,
      payload: {
        profile_id: first.json().perfil.id,
        nome: 'Lista Excedente Gratuito',
        itens: [
          { medication_id: 1 },
          { medication_id: 2 },
          { medication_id: 3 },
          { medication_id: 4 },
          { medication_id: 5 },
          { medication_id: 6 },
        ],
      },
    });
    assert.equal(tooManyMeds.statusCode, 403);
    assert.equal(
      tooManyMeds.json().codigo,
      'LIMITE_PLANO_MEDICAMENTOS_POR_LISTA',
    );
    assert.equal(tooManyMeds.json().limite, 5);

    // Excluir perfil libera vaga
    const del = await app.inject({
      method: 'DELETE',
      url: `/perfis-saude/${first.json().perfil.id}`,
      headers: auth,
    });
    assert.equal(del.statusCode, 204);

    const recreated = await app.inject({
      method: 'POST',
      url: '/perfis-saude',
      headers: auth,
      payload: { apelido: 'Perfil Ficticio Recriado', alergias: [] },
    });
    assert.equal(recreated.statusCode, 201);
  } finally {
    await app.close();
  }
});

test('Permissoes por plano no servidor: Premium (2 perfis), Familiar (6 perfis) e Profissional (50 perfis)', async () => {
  const { app, repo } = await createTestServer();
  try {
    // Plano PREMIUM (limite = 2 perfis)
    const premiumAccount = await registerWithConsent(app, 'plano.premium@exemplo.test');
    await repo.updateUserPlan(premiumAccount.usuario.id, 'premium');
    const authPremium = { authorization: `Bearer ${premiumAccount.token}` };

    for (let i = 1; i <= 2; i += 1) {
      const res = await app.inject({
        method: 'POST',
        url: '/perfis-saude',
        headers: authPremium,
        payload: { apelido: `Perfil Premium Ficticio ${i}` },
      });
      assert.equal(res.statusCode, 201);
    }

    const premiumThird = await app.inject({
      method: 'POST',
      url: '/perfis-saude',
      headers: authPremium,
      payload: { apelido: 'Perfil Premium Excedente' },
    });
    assert.equal(premiumThird.statusCode, 403);
    assert.equal(premiumThird.json().codigo, 'LIMITE_PLANO_PERFIS_SAUDE');
    assert.equal(premiumThird.json().plano, 'premium');
    assert.equal(premiumThird.json().limite, 2);

    // Plano FAMILIAR (limite = 6 perfis)
    const famAccount = await registerWithConsent(app, 'plano.familiar@exemplo.test');
    await repo.updateUserPlan(famAccount.usuario.id, 'familiar');
    const authFam = { authorization: `Bearer ${famAccount.token}` };

    for (let i = 1; i <= 6; i += 1) {
      const res = await app.inject({
        method: 'POST',
        url: '/perfis-saude',
        headers: authFam,
        payload: { apelido: `Perfil Familiar Ficticio ${i}` },
      });
      assert.equal(res.statusCode, 201);
    }

    const famSeventh = await app.inject({
      method: 'POST',
      url: '/perfis-saude',
      headers: authFam,
      payload: { apelido: 'Perfil Familiar Excedente' },
    });
    assert.equal(famSeventh.statusCode, 403);
    assert.equal(famSeventh.json().codigo, 'LIMITE_PLANO_PERFIS_SAUDE');
    assert.equal(famSeventh.json().plano, 'familiar');
    assert.equal(famSeventh.json().limite, 6);

    // Plano PROFISSIONAL (limite = 50 perfis)
    const proAccount = await registerWithConsent(app, 'plano.profissional@exemplo.test');
    await repo.updateUserPlan(proAccount.usuario.id, 'profissional');
    const authPro = { authorization: `Bearer ${proAccount.token}` };

    for (let i = 1; i <= 8; i += 1) {
      const res = await app.inject({
        method: 'POST',
        url: '/perfis-saude',
        headers: authPro,
        payload: { apelido: `Perfil Profissional Ficticio ${i}` },
      });
      assert.equal(res.statusCode, 201);
      assert.equal(res.json().cota.limite, 50);
    }
  } finally {
    await app.close();
  }
});

test('Permissoes por plano para listas de medicamentos e busca exclusiva na base propria', async () => {
  const { app, repo } = await createTestServer();
  try {
    const account = await registerWithConsent(app, 'plano.listas@exemplo.test');
    const auth = { authorization: `Bearer ${account.token}` };

    // Busca na base propria por nome canonico e sinonimo
    const searchName = await app.inject({
      method: 'GET',
      url: '/medicamentos?busca=MedAlfa',
      headers: auth,
    });
    assert.equal(searchName.statusCode, 200);
    assert.equal(searchName.json().total, 1);
    assert.equal(searchName.json().resultados[0].nome_canonico, 'MedAlfa 500mg');
    assert.equal(
      searchName.json().base_conhecimento.fonte,
      'Base Propria InteracaoMed',
    );
    assert.equal(
      searchName.json().base_conhecimento.versao,
      '0.3.0-motor-ficticio',
    );

    const searchSynonym = await app.inject({
      method: 'GET',
      url: '/medicamentos?busca=Betacor',
      headers: auth,
    });
    assert.equal(searchSynonym.statusCode, 200);
    assert.equal(searchSynonym.json().total, 1);
    assert.equal(searchSynonym.json().resultados[0].nome_canonico, 'MedBeta 20mg');

    const searchUnknown = await app.inject({
      method: 'GET',
      url: '/medicamentos?busca=MedicamentoInexistenteXYZ',
      headers: auth,
    });
    assert.equal(searchUnknown.statusCode, 200);
    assert.equal(searchUnknown.json().total, 0);

    const profileRes = await app.inject({
      method: 'POST',
      url: '/perfis-saude',
      headers: auth,
      payload: { apelido: 'Perfil Ficticio Listas' },
    });
    const profileId = profileRes.json().perfil.id;

    // Medicamento fora da base propria retorna 400
    const invalidMedList = await app.inject({
      method: 'POST',
      url: '/listas-medicamentos',
      headers: auth,
      payload: {
        profile_id: profileId,
        nome: 'Lista Invalida',
        itens: [{ medication_id: 99999 }],
      },
    });
    assert.equal(invalidMedList.statusCode, 400);
    assert.equal(invalidMedList.json().codigo, 'MEDICAMENTO_FORA_DA_BASE_PROPRIA');

    // Plano gratuito permite 1 lista por perfil
    const list1 = await app.inject({
      method: 'POST',
      url: '/listas-medicamentos',
      headers: auth,
      payload: {
        profile_id: profileId,
        nome: 'Lista Manha Ficticia',
        itens: [
          { medication_id: 1, posologia_observacao: 'Uso ficticio manha' },
          { medication_id: 2 },
        ],
      },
    });
    assert.equal(list1.statusCode, 201);

    const list2Blocked = await app.inject({
      method: 'POST',
      url: '/listas-medicamentos',
      headers: auth,
      payload: {
        profile_id: profileId,
        nome: 'Segunda Lista Bloqueada',
        itens: [{ medication_id: 3 }],
      },
    });
    assert.equal(list2Blocked.statusCode, 403);
    assert.equal(
      list2Blocked.json().codigo,
      'LIMITE_PLANO_LISTAS_MEDICAMENTOS',
    );
    assert.equal(list2Blocked.json().limite, 1);

    // Upgrade para Premium libera ate 5 listas no mesmo perfil
    await repo.updateUserPlan(account.usuario.id, 'premium');
    for (let i = 2; i <= 5; i += 1) {
      const res = await app.inject({
        method: 'POST',
        url: '/listas-medicamentos',
        headers: auth,
        payload: {
          profile_id: profileId,
          nome: `Lista Premium Ficticia ${i}`,
          itens: [{ medication_id: i }],
        },
      });
      assert.equal(res.statusCode, 201);
    }

    const list6Blocked = await app.inject({
      method: 'POST',
      url: '/listas-medicamentos',
      headers: auth,
      payload: {
        profile_id: profileId,
        nome: 'Sexta Lista Excedente',
        itens: [{ medication_id: 6 }],
      },
    });
    assert.equal(list6Blocked.statusCode, 403);
    assert.equal(list6Blocked.json().limite, 5);

    // CRUD completo: PUT, GET e DELETE
    const list1Id = list1.json().lista.id;
    const updated = await app.inject({
      method: 'PUT',
      url: `/listas-medicamentos/${list1Id}`,
      headers: auth,
      payload: {
        nome: 'Lista Manha Atualizada',
        itens: [{ medication_id: 4, posologia_observacao: 'Atualizado ficticio' }],
      },
    });
    assert.equal(updated.statusCode, 200);
    assert.equal(updated.json().lista.itens[0].nome_canonico, 'MedDelta 50mg');

    const del = await app.inject({
      method: 'DELETE',
      url: `/listas-medicamentos/${list1Id}`,
      headers: auth,
    });
    assert.equal(del.statusCode, 204);
  } finally {
    await app.close();
  }
});
