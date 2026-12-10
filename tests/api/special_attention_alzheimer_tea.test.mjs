import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import test from 'node:test';
import { buildApp } from '../../services/api/dist/app.js';
import { loadApiEnv } from '../../services/api/dist/config/env.js';
import {
  CONDITION_CODE_ALZHEIMER,
  CONDITION_CODE_TEA,
  normalizeHealthConditions,
} from '../../services/api/dist/domain/specialConditions.js';
import { evaluateInteractions } from '../../services/api/dist/engine/index.js';
import {
  FICTITIOUS_INTERACTION_SEEDS,
  FICTITIOUS_MEDICATION_SEEDS,
  FICTITIOUS_SAFETY_RULE_SEEDS,
  InMemoryApiRepository,
} from '../../services/api/dist/repositories/memory.js';

const knowledgeBase = {
  fonte: 'Base Propria InteracaoMed',
  versao: '0.3.0-motor-ficticio',
};

function getMedsByIds(ids) {
  return FICTITIOUS_MEDICATION_SEEDS.filter((m) => ids.includes(m.id));
}

// Regras estritamente FICTICIAS usadas apenas nestes testes automatizados (nunca na base de producao)
const TEST_ONLY_FICTITIOUS_SPECIAL_RULES = [
  {
    id: 901,
    medicationId: 2, // MedBeta 20mg
    ruleType: 'alzheimer',
    severity: 'grave',
    minAge: null,
    maxAge: null,
    matchValue: 'doenca_alzheimer',
    summary:
      'Regra ficticia de teste (Alzheimer): MedBeta 20mg exige atencao especial em perfis com Doenca de Alzheimer.',
    informativeNote:
      'Informacao educativa ficticia de teste. Converse com o medico ou farmaceutico antes de qualquer mudanca no tratamento.',
    sourceName: 'Base Propria InteracaoMed (Teste Ficticio)',
    baseVersion: '0.3.0-teste-ficticio',
    isActive: true,
  },
  {
    id: 902,
    medicationId: 5, // MedEpsilon 250mg
    ruleType: 'tea',
    severity: 'moderada',
    minAge: 0,
    maxAge: 12,
    matchValue: 'tea_transtorno_espectro_autista',
    summary:
      'Regra ficticia de teste (TEA infantil): MedEpsilon 250mg exige atencao especial em criancas com TEA ate 12 anos.',
    informativeNote:
      'Informacao educativa ficticia de teste. Converse com o pediatra, medico ou farmaceutico.',
    sourceName: 'Base Propria InteracaoMed (Teste Ficticio)',
    baseVersion: '0.3.0-teste-ficticio',
    isActive: true,
  },
];

function createTestEnv() {
  return loadApiEnv({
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
}

test('Normalizacao de condicoes converte variacoes de Alzheimer e TEA sem apagar demais condicoes', () => {
  const normalized = normalizeHealthConditions([
    'Doença de Alzheimer',
    'Hipertensao ficticia',
    'alzheimer',
    'Autismo',
    'TEA',
    'Transtorno do Espectro Autista',
    'Condicao renal ficticia',
  ]);

  assert.deepEqual(normalized, [
    CONDITION_CODE_ALZHEIMER,
    'Hipertensao ficticia',
    CONDITION_CODE_TEA,
    'Condicao renal ficticia',
  ]);
});

test('Motor isolado (a): perfil com Alzheimer retorna atencao_especial somente quando existe regra na base (compatibilidade com texto livre antigo)', () => {
  // 1. Sem regra de Alzheimer na base -> atencao_especial vazia (nunca inventada)
  const withoutRules = evaluateInteractions({
    profile: {
      id: 'perfil-alz-1',
      apelido: 'Perfil Ficticio Alzheimer',
      idade: 76,
      alergias: [],
      condicoes: ['doenca_alzheimer'],
      gestanteOuLactante: 'nao',
    },
    medications: getMedsByIds([1, 2]),
    interactions: FICTITIOUS_INTERACTION_SEEDS,
    safetyRules: FICTITIOUS_SAFETY_RULE_SEEDS,
    knowledgeBase,
  });
  assert.deepEqual(withoutRules.atencao_especial, []);
  assert.equal(withoutRules.resumo.atencao_especial, 0);

  // 2. Com regra ficticia de teste e texto livre legado ("alzheimer") -> retorna secao separada
  const withRules = evaluateInteractions({
    profile: {
      id: 'perfil-alz-2',
      apelido: 'Perfil Ficticio Alzheimer Legado',
      idade: 76,
      alergias: [],
      condicoes: ['alzheimer'],
      gestanteOuLactante: 'nao',
    },
    medications: getMedsByIds([1, 2]),
    interactions: FICTITIOUS_INTERACTION_SEEDS,
    safetyRules: [
      ...FICTITIOUS_SAFETY_RULE_SEEDS,
      ...TEST_ONLY_FICTITIOUS_SPECIAL_RULES,
    ],
    knowledgeBase,
  });
  assert.equal(withRules.atencao_especial.length, 1);
  assert.equal(withRules.resumo.atencao_especial, 1);
  assert.equal(withRules.atencao_especial[0].grupo, 'alzheimer');
  assert.equal(withRules.atencao_especial[0].medicamento.id, 2);
  assert.equal(withRules.atencao_especial[0].gravidade, 'grave');
  assert.equal(
    withRules.atencao_especial[0].source_name,
    'Base Propria InteracaoMed (Teste Ficticio)',
  );
  assert.equal(
    withRules.atencao_especial[0].base_version,
    '0.3.0-teste-ficticio',
  );
});

test('Motor isolado (b): perfil infantil com TEA respeita faixa etaria da regra e (c) perfil sem condicoes nao exibe atencao especial', () => {
  const allRules = [
    ...FICTITIOUS_SAFETY_RULE_SEEDS,
    ...TEST_ONLY_FICTITIOUS_SPECIAL_RULES,
  ];

  // Crianca com TEA (7 anos) -> regra infantil (0..12) aplicada
  const childTea = evaluateInteractions({
    profile: {
      id: 'perfil-tea-crianca',
      apelido: 'Crianca Ficticia TEA',
      idade: 7,
      alergias: [],
      condicoes: ['tea_transtorno_espectro_autista'],
      gestanteOuLactante: 'nao',
    },
    medications: getMedsByIds([5, 6]),
    interactions: FICTITIOUS_INTERACTION_SEEDS,
    safetyRules: allRules,
    knowledgeBase,
  });
  assert.equal(childTea.atencao_especial.length, 1);
  assert.equal(childTea.atencao_especial[0].grupo, 'tea');
  assert.equal(childTea.atencao_especial[0].medicamento.id, 5);
  assert.equal(childTea.atencao_especial[0].gravidade, 'moderada');

  // Adulto com TEA (25 anos) -> regra infantil (0..12) NAO aplicada
  const adultTea = evaluateInteractions({
    profile: {
      id: 'perfil-tea-adulto',
      apelido: 'Adulto Ficticio TEA',
      idade: 25,
      alergias: [],
      condicoes: ['autismo'],
      gestanteOuLactante: 'nao',
    },
    medications: getMedsByIds([5, 6]),
    interactions: FICTITIOUS_INTERACTION_SEEDS,
    safetyRules: allRules,
    knowledgeBase,
  });
  assert.deepEqual(adultTea.atencao_especial, []);

  // Perfil comum sem Alzheimer nem TEA -> atencao_especial vazia e pares inalterados
  const regular = evaluateInteractions({
    profile: {
      id: 'perfil-comum',
      apelido: 'Perfil Comum Ficticio',
      idade: 40,
      alergias: [],
      condicoes: [],
      gestanteOuLactante: 'nao',
    },
    medications: getMedsByIds([2, 5]),
    interactions: FICTITIOUS_INTERACTION_SEEDS,
    safetyRules: allRules,
    knowledgeBase,
  });
  assert.deepEqual(regular.atencao_especial, []);
  assert.equal(regular.resumo.atencao_especial, 0);
  assert.equal(regular.itens.length, 1);
  assert.equal(regular.itens[0].tipo, 'par_medicamentos');
});

test('API: perfil infantil com TEA exige responsavel legal criptografado, Alzheimer normaliza condicao, alerta grave e gratuito e PDF inclui secao Atencao Especial', async () => {
  const repo = new InMemoryApiRepository(
    FICTITIOUS_MEDICATION_SEEDS,
    FICTITIOUS_INTERACTION_SEEDS,
    [...FICTITIOUS_SAFETY_RULE_SEEDS, ...TEST_ONLY_FICTITIOUS_SPECIAL_RULES],
  );
  const env = createTestEnv();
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

  try {
    // 1. Cadastro no plano Gratuito com consentimento LGPD ativo
    const signup = await app.inject({
      method: 'POST',
      url: '/auth/cadastro',
      payload: {
        nome: 'Responsavel Ficticio',
        email: 'responsavel.ficticio@exemplo.test',
        senha: 'SenhaFicticia#123',
        consentimento_lgpd: { aceito: true, termo_versao: '1.0.0' },
      },
    });
    assert.equal(signup.statusCode, 201);
    const { token, usuario } = signup.json();
    const auth = { authorization: `Bearer ${token}` };

    // 2. Perfil infantil com TEA SEM responsavel legal -> 400 VALIDACAO (LGPD)
    const missingGuardian = await app.inject({
      method: 'POST',
      url: '/perfis-saude',
      headers: auth,
      payload: {
        apelido: 'Crianca Ficticia Sem Resp',
        idade: 8,
        condicoes: ['autismo'],
        gestante_ou_lactante: 'nao',
      },
    });
    assert.equal(missingGuardian.statusCode, 400);
    assert.equal(missingGuardian.json().codigo, 'VALIDACAO');

    // 3. Promove para Familiar apenas para criar 2 perfis ficticios neste teste
    await repo.updateUserPlan(usuario.id, 'familiar');

    // 4. Perfil infantil com TEA COM responsavel legal -> 201 + normalizacao + criptografia
    const teaProfileRes = await app.inject({
      method: 'POST',
      url: '/perfis-saude',
      headers: auth,
      payload: {
        apelido: 'Crianca Ficticia TEA',
        idade: 8,
        condicoes: ['Transtorno do Espectro Autista', 'Rinite ficticia'],
        responsavel_cuidador: 'Mae Responsavel Ficticia',
        gestante_ou_lactante: 'nao',
      },
    });
    assert.equal(teaProfileRes.statusCode, 201);
    const teaProfile = teaProfileRes.json().perfil;
    assert.deepEqual(teaProfile.condicoes, [
      CONDITION_CODE_TEA,
      'Rinite ficticia',
    ]);
    assert.equal(teaProfile.responsavel_cuidador, 'Mae Responsavel Ficticia');

    // Confirma criptografia em repouso do responsavel e condicoes (LGPD)
    const rawTea = repo.profiles.get(teaProfile.id);
    assert.ok(rawTea.responsavelCuidadorEnc.startsWith('enc:v1:'));
    assert.equal(
      rawTea.responsavelCuidadorEnc.includes('Mae Responsavel'),
      false,
    );
    assert.equal(
      rawTea.condicoesEnc.includes('tea_transtorno_espectro_autista'),
      false,
    );

    // 5. Perfil com Alzheimer + cuidador opcional
    const alzProfileRes = await app.inject({
      method: 'POST',
      url: '/perfis-saude',
      headers: auth,
      payload: {
        apelido: 'Idoso Ficticio Alzheimer',
        idade: 79,
        condicoes: ['Doença de Alzheimer'],
        responsavel_cuidador: 'Cuidador Familiar Ficticio',
        gestante_ou_lactante: 'nao',
      },
    });
    assert.equal(alzProfileRes.statusCode, 201);
    const alzProfile = alzProfileRes.json().perfil;
    assert.deepEqual(alzProfile.condicoes, [CONDITION_CODE_ALZHEIMER]);

    // 6. Cria lista para o perfil com Alzheimer contendo MedBeta (id 2, tem regra grave de teste) e MedAlfa (id 1)
    const listRes = await app.inject({
      method: 'POST',
      url: '/listas-medicamentos',
      headers: auth,
      payload: {
        profile_id: alzProfile.id,
        nome: 'Uso Diario Ficticio Alzheimer',
        itens: [{ medication_id: 1 }, { medication_id: 2 }],
      },
    });
    assert.equal(listRes.statusCode, 201);
    const listId = listRes.json().lista.id;

    // GET /listas-medicamentos destaca apenas MedBeta (id 2) com atencao especial Alzheimer
    const getListsRes = await app.inject({
      method: 'GET',
      url: `/listas-medicamentos?profile_id=${alzProfile.id}`,
      headers: auth,
    });
    assert.equal(getListsRes.statusCode, 200);
    const medBetaItem = getListsRes
      .json()
      .listas[0].itens.find((i) => i.medication_id === 2);
    const medAlfaItem = getListsRes
      .json()
      .listas[0].itens.find((i) => i.medication_id === 1);
    assert.deepEqual(medBetaItem.atencao_especial_grupos, ['alzheimer']);
    assert.equal(medBetaItem.atencao_especial_gravidade_maxima, 'grave');
    assert.deepEqual(medAlfaItem.atencao_especial_grupos, []);

    // 7. Rebaixa para Gratuito e confirma que atencao especial GRAVE continua gratuita (Regra 3)
    await repo.updateUserPlan(usuario.id, 'gratuito');
    const evalFree = await app.inject({
      method: 'POST',
      url: `/listas-medicamentos/${listId}/verificar-interacoes`,
      headers: auth,
    });
    assert.equal(evalFree.statusCode, 200);
    const evalBody = evalFree.json();
    assert.equal(evalBody.plano, 'gratuito');
    assert.equal(evalBody.alertas_graves_bloqueados, false);
    assert.equal(evalBody.atencao_especial.length, 1);
    assert.equal(evalBody.atencao_especial[0].grupo, 'alzheimer');
    assert.equal(evalBody.atencao_especial[0].gravidade, 'grave');

    // 8. Promove para Premium e verifica que o PDF inclui a secao ATENCAO ESPECIAL com fonte e versao
    await repo.updateUserPlan(usuario.id, 'premium');
    const pdfRes = await app.inject({
      method: 'POST',
      url: `/listas-medicamentos/${listId}/relatorio-pdf`,
      headers: auth,
    });
    assert.equal(pdfRes.statusCode, 200);
    const pdfText = pdfRes.rawPayload.toString('latin1');
    assert.ok(pdfText.includes('ATENCAO ESPECIAL'));
    assert.ok(pdfText.includes('MedBeta 20mg'));
    assert.ok(pdfText.includes('0.3.0-teste-ficticio'));
  } finally {
    await app.close();
  }
});
