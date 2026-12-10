import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { buildApp } from '../../services/api/dist/app.js';
import { loadApiEnv } from '../../services/api/dist/config/env.js';
import {
  evaluateInteractions,
  NO_KNOWN_INTERACTION_MESSAGE,
  SEVERITY_RANK,
} from '../../services/api/dist/engine/index.js';
import {
  FICTITIOUS_INTERACTION_SEEDS,
  FICTITIOUS_MEDICATION_SEEDS,
  FICTITIOUS_SAFETY_RULE_SEEDS,
  InMemoryApiRepository,
} from '../../services/api/dist/repositories/memory.js';

const __dirname = dirname(fileURLToPath(import.meta.url));
const engineSrcDir = resolve(__dirname, '../../services/api/src/engine');

const knowledgeBase = {
  fonte: 'Base Propria InteracaoMed',
  versao: '0.3.0-motor-ficticio',
};

function getMedsByIds(ids) {
  return FICTITIOUS_MEDICATION_SEEDS.filter((m) => ids.includes(m.id));
}

test('Motor isolado nao possui chamadas de rede, banco ou modelos de linguagem (Regra 1)', () => {
  const files = readdirSync(engineSrcDir).filter((f) => f.endsWith('.ts'));
  assert.ok(files.length >= 2);

  const forbiddenPatterns = [
    /\bfetch\s*\(/,
    /from\s+['"](node:)?(http|https|net|tls|dns|dgram)['"]/,
    /from\s+['"]pg['"]/,
    /openai|anthropic|@google\/genai|langchain|ollama/i,
  ];

  for (const file of files) {
    const content = readFileSync(resolve(engineSrcDir, file), 'utf8');
    for (const pattern of forbiddenPatterns) {
      assert.equal(
        pattern.test(content),
        false,
        `Padrao proibido ${pattern} encontrado em engine/${file}`,
      );
    }
  }
});

test('Motor isolado: par grave retorna gravidade grave com fonte e versao da base', () => {
  const result = evaluateInteractions({
    profile: {
      id: 'perfil-ficticio-1',
      apelido: 'Perfil Ficticio Grave',
      idade: 35,
      alergias: [],
      condicoes: [],
      gestanteOuLactante: 'nao',
    },
    medications: getMedsByIds([1, 10]), // MedAlfa 500mg + MedKapa 5mg
    interactions: FICTITIOUS_INTERACTION_SEEDS,
    safetyRules: FICTITIOUS_SAFETY_RULE_SEEDS,
    knowledgeBase,
  });

  assert.equal(result.alertas_graves_bloqueados, false);
  assert.equal(result.resumo.total_pares_avaliados, 1);
  assert.equal(result.resumo.graves, 1);
  assert.equal(result.itens.length, 1);

  const item = result.itens[0];
  assert.equal(item.tipo, 'par_medicamentos');
  assert.equal(item.gravidade, 'grave');
  assert.equal(item.encontrada, true);
  assert.equal(item.fonte, 'Base Propria InteracaoMed');
  assert.equal(item.versao_base, '0.3.0-motor-ficticio');
});

test('Motor isolado: par moderado retorna gravidade moderada com fonte e versao da base', () => {
  const result = evaluateInteractions({
    profile: {
      id: 'perfil-ficticio-2',
      apelido: 'Perfil Ficticio Moderado',
      idade: 40,
      alergias: [],
      condicoes: [],
      gestanteOuLactante: 'nao',
    },
    medications: getMedsByIds([2, 3]), // MedBeta 20mg + MedGama 100mg
    interactions: FICTITIOUS_INTERACTION_SEEDS,
    safetyRules: FICTITIOUS_SAFETY_RULE_SEEDS,
    knowledgeBase,
  });

  assert.equal(result.resumo.total_pares_avaliados, 1);
  assert.equal(result.resumo.moderadas, 1);
  assert.equal(result.itens[0].gravidade, 'moderada');
  assert.equal(result.itens[0].encontrada, true);
  assert.equal(result.itens[0].fonte, 'Base Propria InteracaoMed');
  assert.equal(result.itens[0].versao_base, '0.3.0-motor-ficticio');
});

test('Motor isolado: par sem interacao na base retorna exatamente "sem interação conhecida nesta base"', () => {
  const result = evaluateInteractions({
    profile: {
      id: 'perfil-ficticio-3',
      apelido: 'Perfil Ficticio Sem Interacao',
      idade: 30,
      alergias: [],
      condicoes: [],
      gestanteOuLactante: 'nao',
    },
    medications: getMedsByIds([1, 2]), // MedAlfa 500mg + MedBeta 20mg (par fora da base)
    interactions: FICTITIOUS_INTERACTION_SEEDS,
    safetyRules: FICTITIOUS_SAFETY_RULE_SEEDS,
    knowledgeBase,
  });

  assert.equal(result.resumo.total_pares_avaliados, 1);
  assert.equal(result.resumo.sem_interacao_conhecida, 1);
  assert.equal(result.itens.length, 1);

  const item = result.itens[0];
  assert.equal(item.gravidade, 'nenhuma');
  assert.equal(item.encontrada, false);
  assert.equal(item.mensagem, NO_KNOWN_INTERACTION_MESSAGE);
  assert.equal(item.mensagem, 'sem interação conhecida nesta base');
  assert.equal(item.fonte, 'Base Propria InteracaoMed');
  assert.equal(item.versao_base, '0.3.0-motor-ficticio');
});

test('Motor isolado: aplica regra de alergia (regra estruturada e correspondencia direta)', () => {
  const result = evaluateInteractions({
    profile: {
      id: 'perfil-ficticio-4',
      apelido: 'Perfil Ficticio Alergia',
      idade: 28,
      alergias: ['Sulfamida Fictícia', 'Betazol Fictício'],
      condicoes: [],
      gestanteOuLactante: 'nao',
    },
    medications: getMedsByIds([1, 2]), // MedAlfa (regra sulfamida) + MedBeta (principio Betazol Ficticio)
    interactions: FICTITIOUS_INTERACTION_SEEDS,
    safetyRules: FICTITIOUS_SAFETY_RULE_SEEDS,
    knowledgeBase,
  });

  const allergyAlerts = result.itens.filter((i) => i.tipo === 'regra_alergia');
  assert.equal(allergyAlerts.length, 2);
  for (const alert of allergyAlerts) {
    assert.equal(alert.gravidade, 'grave');
    assert.equal(alert.encontrada, true);
    assert.equal(alert.fonte, 'Base Propria InteracaoMed');
    assert.equal(alert.versao_base, '0.3.0-motor-ficticio');
  }

  // Alertas graves de alergia devem aparecer antes do par "sem interacao conhecida"
  assert.equal(result.itens[0].gravidade, 'grave');
  assert.equal(result.itens[1].gravidade, 'grave');
  assert.equal(result.itens[2].gravidade, 'nenhuma');
  assert.equal(result.itens[2].mensagem, 'sem interação conhecida nesta base');
});

test('Motor isolado: aplica regras de idade, gestacao, rim e figado ordenadas por gravidade', () => {
  const result = evaluateInteractions({
    profile: {
      id: 'perfil-ficticio-5',
      apelido: 'Perfil Ficticio Completo',
      idade: 70,
      alergias: ['Sulfamida Ficticia'],
      condicoes: ['Insuficiência renal crônica fictícia', 'Doença hepática fictícia'],
      gestanteOuLactante: 'gestante',
    },
    // MedAlfa(1), MedBeta(2), MedGama(3), MedDelta(4), MedEpsilon(5), MedZeta(6), MedIota(9), MedKapa(10)
    medications: getMedsByIds([1, 2, 3, 4, 5, 6, 9, 10]),
    interactions: FICTITIOUS_INTERACTION_SEEDS,
    safetyRules: FICTITIOUS_SAFETY_RULE_SEEDS,
    knowledgeBase,
  });

  const tipos = new Set(result.itens.map((i) => i.tipo));
  assert.ok(tipos.has('par_medicamentos'));
  assert.ok(tipos.has('regra_alergia'));
  assert.ok(tipos.has('regra_idade'));
  assert.ok(tipos.has('regra_gestacao'));
  assert.ok(tipos.has('regra_rim'));
  assert.ok(tipos.has('regra_figado'));

  // Verifica ordenacao nao-decrescente de gravidade (grave -> moderada -> leve -> nenhuma)
  for (let i = 1; i < result.itens.length; i += 1) {
    const prevRank = SEVERITY_RANK[result.itens[i - 1].gravidade];
    const currRank = SEVERITY_RANK[result.itens[i].gravidade];
    assert.ok(
      prevRank <= currRank,
      `Ordenacao violada na posicao ${i}: ${result.itens[i - 1].gravidade} antes de ${result.itens[i].gravidade}`,
    );
  }

  // Todo item obrigatoriamente traz fonte e versao_base (Regra 4)
  for (const item of result.itens) {
    assert.ok(item.fonte.length > 0);
    assert.ok(item.versao_base.length > 0);
  }
});

test('API POST /listas-medicamentos/:id/verificar-interacoes funciona no plano gratuito com idade criptografada e isolamento', async () => {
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

  try {
    // Usuario A no plano gratuito (Regra 3: alerta grave nunca fica atras de pagamento)
    const signupA = await app.inject({
      method: 'POST',
      url: '/auth/cadastro',
      payload: {
        nome: 'Usuario Ficticio Motor A',
        email: 'motor.a@exemplo.test',
        senha: 'SenhaFicticia#123',
        consentimento_lgpd: { aceito: true, termo_versao: '1.0.0' },
      },
    });
    const tokenA = signupA.json().token;
    const authA = { authorization: `Bearer ${tokenA}` };

    const profileRes = await app.inject({
      method: 'POST',
      url: '/perfis-saude',
      headers: authA,
      payload: {
        apelido: 'Perfil Ficticio Motor',
        idade: 68,
        alergias: ['Sulfamida Ficticia'],
        condicoes: ['Condicao renal ficticia'],
        gestante_ou_lactante: 'nao',
      },
    });
    assert.equal(profileRes.statusCode, 201);
    const profileId = profileRes.json().perfil.id;
    assert.equal(profileRes.json().perfil.idade, 68);

    // Confirma idade criptografada em repouso
    const rawProfile = repo.profiles.get(profileId);
    assert.ok(rawProfile.idadeEnc.startsWith('enc:v1:'));
    assert.equal(rawProfile.idadeEnc.includes('68'), false);

    // Cria lista com par grave (1+10), par moderado (2+3), par sem interacao e regras de alergia/idade/rim
    const listRes = await app.inject({
      method: 'POST',
      url: '/listas-medicamentos',
      headers: authA,
      payload: {
        profile_id: profileId,
        nome: 'Lista Ficticia Avaliacao',
        itens: [
          { medication_id: 1 }, // MedAlfa (grave c/ 10 + regra alergia)
          { medication_id: 2 }, // MedBeta (moderada c/ 3)
          { medication_id: 3 }, // MedGama (moderada c/ 2 + regra rim)
          { medication_id: 9 }, // MedIota (grave c/ 10 + regra idade 65+)
          { medication_id: 10 }, // MedKapa
        ],
      },
    });
    assert.equal(listRes.statusCode, 201);
    const listId = listRes.json().lista.id;

    const evalRes = await app.inject({
      method: 'POST',
      url: `/listas-medicamentos/${listId}/verificar-interacoes`,
      headers: authA,
    });
    assert.equal(evalRes.statusCode, 200);
    const body = evalRes.json();

    assert.equal(body.plano, 'gratuito');
    assert.equal(body.alertas_graves_bloqueados, false);
    assert.equal(body.resumo.total_pares_avaliados, 10); // C(5,2) = 10 pares
    assert.ok(body.resumo.graves >= 4); // 2 pares graves + alergia + rim
    assert.ok(body.resumo.moderadas >= 2); // 1 par moderado + idade 65+
    assert.ok(body.resumo.sem_interacao_conhecida >= 7);

    // Ordenacao estrita e fonte/versao em cada item
    for (let i = 0; i < body.itens.length; i += 1) {
      assert.equal(body.itens[i].fonte, 'Base Propria InteracaoMed');
      assert.equal(body.itens[i].versao_base, '0.3.0-motor-ficticio');
      if (i > 0) {
        assert.ok(
          SEVERITY_RANK[body.itens[i - 1].gravidade] <=
            SEVERITY_RANK[body.itens[i].gravidade],
        );
      }
    }

    // Usuario B nao pode consultar interacoes da lista do Usuario A
    const signupB = await app.inject({
      method: 'POST',
      url: '/auth/cadastro',
      payload: {
        nome: 'Usuario Ficticio Motor B',
        email: 'motor.b@exemplo.test',
        senha: 'SenhaFicticia#123',
      },
    });
    const forbiddenEval = await app.inject({
      method: 'POST',
      url: `/listas-medicamentos/${listId}/verificar-interacoes`,
      headers: { authorization: `Bearer ${signupB.json().token}` },
    });
    assert.equal(forbiddenEval.statusCode, 404);
  } finally {
    await app.close();
  }
});
