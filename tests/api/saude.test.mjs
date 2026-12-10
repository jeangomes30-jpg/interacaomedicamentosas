import assert from 'node:assert/strict';
import test from 'node:test';
import { buildApp } from '../../services/api/dist/app.js';
import { loadApiEnv } from '../../services/api/dist/config/env.js';

const baseEnv = loadApiEnv({
  API_HOST: '127.0.0.1',
  API_PORT: '0',
  CORS_ORIGIN: '*',
  KNOWLEDGE_BASE_SOURCE: 'Base Propria InteracaoMed',
  KNOWLEDGE_BASE_VERSION: '0.1.0-inicial',
});

test('GET /saude retorna 200 e status ok quando PostgreSQL esta conectado', async () => {
  const app = await buildApp({
    env: { ...baseEnv, databaseUrl: 'postgresql://ficticio@localhost:5432/ficticio' },
    db: {
      async checkHealth() {
        return {
          configurado: true,
          status: 'conectado',
          latencia_ms: 4,
        };
      },
      async close() {},
    },
  });

  try {
    const response = await app.inject({ method: 'GET', url: '/saude' });
    assert.equal(response.statusCode, 200);

    const body = response.json();
    assert.equal(body.status, 'ok');
    assert.equal(body.servico, 'interacaomed-api');
    assert.equal(body.banco_de_dados.status, 'conectado');
    assert.equal(body.banco_de_dados.configurado, true);
    assert.equal(body.base_conhecimento.fonte, 'Base Propria InteracaoMed');
    assert.equal(body.base_conhecimento.versao, '0.1.0-inicial');
    assert.equal(JSON.stringify(body).includes('postgresql://'), false);
  } finally {
    await app.close();
  }
});

test('GET /saude retorna 503 e status degradado quando PostgreSQL esta desconectado', async () => {
  const app = await buildApp({
    env: { ...baseEnv, databaseUrl: 'postgresql://ficticio@localhost:5432/ficticio' },
    db: {
      async checkHealth() {
        return {
          configurado: true,
          status: 'desconectado',
          latencia_ms: 12,
          detalhe: 'Nao foi possivel estabelecer conexao com o PostgreSQL.',
        };
      },
      async close() {},
    },
  });

  try {
    const response = await app.inject({ method: 'GET', url: '/saude' });
    assert.equal(response.statusCode, 503);

    const body = response.json();
    assert.equal(body.status, 'degradado');
    assert.equal(body.banco_de_dados.status, 'desconectado');
  } finally {
    await app.close();
  }
});

test('GET /saude retorna 503 e nao_configurado quando DATABASE_URL nao esta definida', async () => {
  const app = await buildApp({
    env: { ...baseEnv, databaseUrl: null },
  });

  try {
    const response = await app.inject({ method: 'GET', url: '/saude' });
    assert.equal(response.statusCode, 503);

    const body = response.json();
    assert.equal(body.status, 'degradado');
    assert.equal(body.banco_de_dados.configurado, false);
    assert.equal(body.banco_de_dados.status, 'nao_configurado');
  } finally {
    await app.close();
  }
});
