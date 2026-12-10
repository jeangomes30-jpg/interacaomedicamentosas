import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
import { Pool } from 'pg';
import {
  buildSpecialAttentionPdfInput,
  createAnvisaOpenDataResolver,
  createDailyMedAdapter,
  createHttpRxNormResolver,
  createOpenFdaAdapter,
  generateSpecialAttentionReviewPdf,
  ImporterPipeline,
  PostgresImporterRepository,
} from '../index.js';
import type { SourceCollectorAdapter } from '../pipeline/step1_scheduler.js';

const __dirname = dirname(fileURLToPath(import.meta.url));
const rootEnvPath = resolve(__dirname, '../../../../.env');
const serviceEnvPath = resolve(__dirname, '../../.env');

if (existsSync(rootEnvPath)) {
  dotenv.config({ path: rootEnvPath });
}
if (existsSync(serviceEnvPath)) {
  dotenv.config({ path: serviceEnvPath, override: true });
}

interface OfficialDrugTarget {
  canonicalPt: string;
  innEn: string;
  anvisaAliases: string[];
  synonyms: string[];
}

/**
 * Conjunto inicial de medicamentos oficiais para coleta real em openFDA e DailyMed,
 * normalizados exclusivamente por RxNorm (rxcui) e ANVISA Dados Abertos.
 * Nenhuma interacao e hardcoded aqui — toda extracao vem das bulas oficiais em staging.
 */
const INITIAL_OFFICIAL_TARGETS: OfficialDrugTarget[] = [
  {
    canonicalPt: 'Varfarina',
    innEn: 'warfarin',
    anvisaAliases: ['varfarina sodica', 'varfarina'],
    synonyms: ['warfarin', 'warfarin sodium'],
  },
  {
    canonicalPt: 'Ibuprofeno',
    innEn: 'ibuprofen',
    anvisaAliases: ['ibuprofeno'],
    synonyms: ['ibuprofen'],
  },
  {
    canonicalPt: 'Acido Acetilsalicilico',
    innEn: 'aspirin',
    anvisaAliases: ['acido acetilsalicilico'],
    synonyms: ['aspirin', 'acetylsalicylic acid', 'AAS'],
  },
  {
    canonicalPt: 'Amiodarona',
    innEn: 'amiodarone',
    anvisaAliases: ['cloridrato de amiodarona', 'amiodarona'],
    synonyms: ['amiodarone', 'amiodarone hydrochloride'],
  },
  {
    canonicalPt: 'Sinvastatina',
    innEn: 'simvastatin',
    anvisaAliases: ['sinvastatina'],
    synonyms: ['simvastatin'],
  },
  {
    canonicalPt: 'Claritromicina',
    innEn: 'clarithromycin',
    anvisaAliases: ['claritromicina'],
    synonyms: ['clarithromycin'],
  },
  {
    canonicalPt: 'Omeprazol',
    innEn: 'omeprazole',
    anvisaAliases: ['omeprazol'],
    synonyms: ['omeprazole'],
  },
  {
    canonicalPt: 'Clopidogrel',
    innEn: 'clopidogrel',
    anvisaAliases: ['bissulfato de clopidogrel', 'clopidogrel'],
    synonyms: ['clopidogrel', 'clopidogrel bisulfate'],
  },
  {
    canonicalPt: 'Fluoxetina',
    innEn: 'fluoxetine',
    anvisaAliases: ['cloridrato de fluoxetina', 'fluoxetina'],
    synonyms: ['fluoxetine', 'fluoxetine hydrochloride'],
  },
  {
    canonicalPt: 'Metformina',
    innEn: 'metformin',
    anvisaAliases: ['cloridrato de metformina', 'metformina'],
    synonyms: ['metformin', 'metformin hydrochloride'],
  },
  {
    canonicalPt: 'Espironolactona',
    innEn: 'spironolactone',
    anvisaAliases: ['espironolactona'],
    synonyms: ['spironolactone'],
  },
  {
    canonicalPt: 'Metronidazol',
    innEn: 'metronidazole',
    anvisaAliases: ['metronidazol'],
    synonyms: ['metronidazole'],
  },
  {
    canonicalPt: 'Digoxina',
    innEn: 'digoxin',
    anvisaAliases: ['digoxina'],
    synonyms: ['digoxin'],
  },
  {
    canonicalPt: 'Sildenafila',
    innEn: 'sildenafil',
    anvisaAliases: ['citrato de sildenafila', 'sildenafila'],
    synonyms: ['sildenafil', 'sildenafil citrate'],
  },
  {
    canonicalPt: 'Carbamazepina',
    innEn: 'carbamazepine',
    anvisaAliases: ['carbamazepina'],
    synonyms: ['carbamazepine'],
  },
  {
    canonicalPt: 'Litio',
    innEn: 'lithium',
    anvisaAliases: ['carbonato de litio', 'litio'],
    synonyms: ['lithium', 'lithium carbonate'],
  },
  {
    canonicalPt: 'Ciprofloxacino',
    innEn: 'ciprofloxacin',
    anvisaAliases: ['cloridrato de ciprofloxacino', 'ciprofloxacino'],
    synonyms: ['ciprofloxacin', 'ciprofloxacin hydrochloride'],
  },
  {
    canonicalPt: 'Enalapril',
    innEn: 'enalapril',
    anvisaAliases: ['maleato de enalapril', 'enalapril'],
    synonyms: ['enalapril', 'enalapril maleate'],
  },
];

/**
 * Conjunto oficial de medicamentos para coleta em openFDA e DailyMed voltada
 * a extracao de regras candidatas de atencao especial (Doenca de Alzheimer e TEA infantil).
 * Nenhuma regra e hardcoded aqui — tudo e extraido deterministicamente das bulas oficiais.
 */
const SPECIAL_ATTENTION_OFFICIAL_TARGETS: OfficialDrugTarget[] = [
  {
    canonicalPt: 'Risperidona',
    innEn: 'risperidone',
    anvisaAliases: ['risperidona'],
    synonyms: ['risperidone'],
  },
  {
    canonicalPt: 'Aripiprazol',
    innEn: 'aripiprazole',
    anvisaAliases: ['aripiprazol'],
    synonyms: ['aripiprazole'],
  },
  {
    canonicalPt: 'Quetiapina',
    innEn: 'quetiapine',
    anvisaAliases: ['hemifumarato de quetiapina', 'quetiapina'],
    synonyms: ['quetiapine', 'quetiapine fumarate'],
  },
  {
    canonicalPt: 'Haloperidol',
    innEn: 'haloperidol',
    anvisaAliases: ['haloperidol'],
    synonyms: ['haloperidol'],
  },
  {
    canonicalPt: 'Donepezila',
    innEn: 'donepezil',
    anvisaAliases: ['cloridrato de donepezila', 'donepezila'],
    synonyms: ['donepezil', 'donepezil hydrochloride'],
  },
  {
    canonicalPt: 'Memantina',
    innEn: 'memantine',
    anvisaAliases: ['cloridrato de memantina', 'memantina'],
    synonyms: ['memantine', 'memantine hydrochloride'],
  },
  {
    canonicalPt: 'Rivastigmina',
    innEn: 'rivastigmine',
    anvisaAliases: ['hemitartarato de rivastigmina', 'rivastigmina'],
    synonyms: ['rivastigmine', 'rivastigmine tartrate'],
  },
  {
    canonicalPt: 'Amitriptilina',
    innEn: 'amitriptyline',
    anvisaAliases: ['cloridrato de amitriptilina', 'amitriptilina'],
    synonyms: ['amitriptyline', 'amitriptyline hydrochloride'],
  },
  {
    canonicalPt: 'Diazepam',
    innEn: 'diazepam',
    anvisaAliases: ['diazepam'],
    synonyms: ['diazepam'],
  },
  {
    canonicalPt: 'Zolpidem',
    innEn: 'zolpidem',
    anvisaAliases: ['hemitartarato de zolpidem', 'zolpidem'],
    synonyms: ['zolpidem', 'zolpidem tartrate'],
  },
  {
    canonicalPt: 'Metilfenidato',
    innEn: 'methylphenidate',
    anvisaAliases: ['cloridrato de metilfenidato', 'metilfenidato'],
    synonyms: ['methylphenidate', 'methylphenidate hydrochloride'],
  },
  {
    canonicalPt: 'Atomoxetina',
    innEn: 'atomoxetine',
    anvisaAliases: ['cloridrato de atomoxetina', 'atomoxetina'],
    synonyms: ['atomoxetine', 'atomoxetine hydrochloride'],
  },
  {
    canonicalPt: 'Acido Valproico',
    innEn: 'valproic acid',
    anvisaAliases: ['acido valproico', 'valproato de sodio'],
    synonyms: ['valproic acid', 'divalproex sodium'],
  },
  {
    canonicalPt: 'Clonidina',
    innEn: 'clonidine',
    anvisaAliases: ['cloridrato de clonidina', 'clonidina'],
    synonyms: ['clonidine', 'clonidine hydrochloride'],
  },
];

function createPool(): Pool {
  const connectionString = process.env.DATABASE_URL?.trim();
  if (!connectionString) {
    throw new Error('DATABASE_URL nao configurada no ambiente (Regra 7).');
  }
  const useSsl =
    process.env.DATABASE_SSL !== undefined
      ? process.env.DATABASE_SSL.toLowerCase() === 'true'
      : /sslmode=require/i.test(connectionString);

  return new Pool({
    connectionString,
    ssl: useSsl ? { rejectUnauthorized: false } : undefined,
  });
}

function getArg(flag: string): string | undefined {
  const idx = process.argv.indexOf(flag);
  if (idx < 0 || idx + 1 >= process.argv.length) return undefined;
  return process.argv[idx + 1];
}

async function cmdRunLoad(pool: Pool) {
  const targetVersion = getArg('--version') ?? '1.0.0-openfda-dailymed';
  const sourceName =
    process.env.KNOWLEDGE_BASE_SOURCE?.trim() || 'Base Propria InteracaoMed';
  const openFdaApiKey = process.env.OPENFDA_API_KEY?.trim() || null;

  console.log(`[importer] Iniciando carga real (Passos 1 a 6) -> versao alvo: ${targetVersion}`);
  console.log('[importer] Carregando indice oficial ANVISA Dados Abertos...');

  const termAliases: Record<string, string[]> = {};
  for (const t of INITIAL_OFFICIAL_TARGETS) {
    const key = t.canonicalPt
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase();
    termAliases[key] = t.anvisaAliases;
  }

  const anvisaCachePath = join(tmpdir(), 'interacaomed-anvisa-dados-abertos.csv');
  const resolveAnvisa = await createAnvisaOpenDataResolver({
    termAliases,
    cacheFilePath: anvisaCachePath,
    timeoutMs: 240000,
  });
  console.log('[importer] Indice ANVISA carregado. Iniciando coleta openFDA + DailyMed...');
  const httpRxNorm = createHttpRxNormResolver();

  const innByPt = new Map(
    INITIAL_OFFICIAL_TARGETS.map((t) => [t.canonicalPt.toLowerCase(), t.innEn]),
  );

  const adapters: SourceCollectorAdapter[] = [];
  for (const target of INITIAL_OFFICIAL_TARGETS) {
    // 1. openFDA Drug Labeling (secao drug_interactions)
    adapters.push(
      createOpenFdaAdapter({
        searchQuery: `openfda.generic_name:"${target.innEn}" AND _exists_:drug_interactions`,
        limit: 1,
        apiKey: openFdaApiKey,
        canonicalNameHint: target.canonicalPt,
        activeIngredientHint: target.innEn,
        synonymsHint: target.synonyms,
      }),
    );
    // 2. DailyMed SPL (secao LOINC 34073-7)
    adapters.push(
      createDailyMedAdapter({
        drugName: target.innEn,
        pageSize: 3,
        canonicalNameHint: target.canonicalPt,
        activeIngredientHint: target.innEn,
        synonymsHint: target.synonyms,
        fetchXml: true,
        firstWithInteractionsOnly: true,
      }),
    );
  }

  const repo = new PostgresImporterRepository(pool);
  const pipeline = new ImporterPipeline(repo);

  const result = await pipeline.runSteps1To6({
    targetVersion,
    sourceName,
    trigger: 'manual:primeira-carga-real',
    adapters,
    upsertMissingFromOfficialSources: true,
    resolvers: {
      async resolveRxNorm(name: string) {
        const inn = innByPt.get(name.toLowerCase()) ?? name;
        return httpRxNorm(inn);
      },
      resolveAnvisa,
    },
  });

  const validCandidates = result.candidates.filter(
    (c) => c.validationStatus === 'valido',
  );
  const bySeverity = {
    grave: validCandidates.filter((c) => c.severity === 'grave').length,
    moderada: validCandidates.filter((c) => c.severity === 'moderada').length,
    leve: validCandidates.filter((c) => c.severity === 'leve').length,
  };

  console.log('\n=== RESUMO DA CARGA EM STAGING (PASSOS 1 A 6) ===');
  console.log(`Batch ID: ${result.batch.id}`);
  console.log(`Versao alvo: ${result.batch.targetVersion}`);
  console.log(`Status do lote: ${result.batch.status}`);
  console.log(`Medicamentos normalizados: ${result.normalizedMeds.length}`);
  console.log(`  - Normalizacao completa (RxNorm + ANVISA): ${result.normalizedMeds.filter((m) => m.normalizationStatus === 'normalizado').length}`);
  console.log(`  - Normalizacao parcial: ${result.normalizedMeds.filter((m) => m.normalizationStatus === 'parcial').length}`);
  console.log(`  - Nao normalizados: ${result.normalizedMeds.filter((m) => m.normalizationStatus === 'nao_normalizado').length}`);
  console.log(`Pares candidatos validos: ${validCandidates.length} (grave=${bySeverity.grave}, moderada=${bySeverity.moderada}, leve=${bySeverity.leve})`);
  console.log(`Itens enviados para fila de revisao humana (Regra 5): ${result.queuedSevereReviews.length}`);
  for (const item of result.queuedSevereReviews) {
    const p = item.payload as Record<string, unknown>;
    const pairLabel =
      p.medicationAName && p.medicationBName
        ? `${p.medicationAName} + ${p.medicationBName}`
        : `IDs ${p.medicationAId} + ${p.medicationBId}`;
    console.log(
      `  [Review #${item.id}] acao=${item.proposedAction} | par=${pairLabel} | fonte=${p.sourceKey ?? 'producao'} | status=${item.status}`,
    );
  }
}

async function cmdReviewList(pool: Pool) {
  const batchId = getArg('--batch');
  const repo = new PostgresImporterRepository(pool);
  if (!batchId) {
    const res = await pool.query(
      'SELECT id, target_version, status, stats_json, created_at FROM import_staging_batches ORDER BY created_at DESC LIMIT 5',
    );
    console.log('Lotes recentes em staging:');
    for (const r of res.rows) {
      console.log(`- ${r.id} | versao=${r.target_version} | status=${r.status} | stats=${JSON.stringify(r.stats_json)}`);
    }
    return;
  }

  const items = await repo.listSevereReviewByBatch(batchId);
  console.log(`Fila de revisao humana do lote ${batchId} (${items.length} itens):`);
  for (const item of items) {
    const p = item.payload as Record<string, unknown>;
    console.log(
      JSON.stringify({
        reviewId: item.id,
        action: item.proposedAction,
        status: item.status,
        medicationA: p.medicationAName ?? p.medicationAId,
        medicationB: p.medicationBName ?? p.medicationBId,
        sourceKey: p.sourceKey ?? null,
        evidenceExcerpt: p.evidenceExcerpt ?? p.previousSummary ?? null,
        reviewedBy: item.reviewedBy,
      }),
    );
  }
}

async function cmdReviewDecide(pool: Pool) {
  const batchId = getArg('--batch');
  const reviewIdRaw = getArg('--review');
  const decision = getArg('--decision') as 'aprovado' | 'rejeitado' | undefined;
  const reviewedBy = getArg('--by');
  const notes = getArg('--notes') ?? 'Decisao humana registrada.';

  if (!batchId || !reviewIdRaw || !decision || !reviewedBy) {
    throw new Error(
      'Uso: review-decide --batch <uuid> --review <id|all-new|all-remove> --decision <aprovado|rejeitado> --by <revisor> [--notes "..."]',
    );
  }

  const repo = new PostgresImporterRepository(pool);
  const pipeline = new ImporterPipeline(repo);

  if (reviewIdRaw === 'all-new' || reviewIdRaw === 'all-remove') {
    const targetAction = reviewIdRaw === 'all-new' ? 'novo' : 'remover';
    const items = (await repo.listSevereReviewByBatch(batchId)).filter(
      (i) => i.status === 'pendente' && i.proposedAction === targetAction,
    );
    for (const item of items) {
      const res = await pipeline.submitReview({
        batchId,
        reviewId: item.id,
        decision,
        reviewedBy,
        reviewNotes: notes,
      });
      console.log(
        `[review #${item.id}] ${decision} por ${reviewedBy} | pendentes restantes: ${res.pendingRemaining} | status lote: ${res.batch.status}`,
      );
    }
    return;
  }

  const reviewId = Number.parseInt(reviewIdRaw, 10);
  const res = await pipeline.submitReview({
    batchId,
    reviewId,
    decision,
    reviewedBy,
    reviewNotes: notes,
  });
  console.log(
    `[review #${reviewId}] ${decision} por ${reviewedBy} | pendentes restantes: ${res.pendingRemaining} | status lote: ${res.batch.status}`,
  );
}

async function cmdPublish(pool: Pool) {
  const batchId = getArg('--batch');
  const publishedBy = getArg('--by');
  const notes = getArg('--notes');
  if (!batchId || !publishedBy) {
    throw new Error('Uso: publish --batch <uuid> --by <operador> [--notes "..."]');
  }
  const repo = new PostgresImporterRepository(pool);
  const pipeline = new ImporterPipeline(repo);
  const snapshot = await pipeline.publish({ batchId, publishedBy, notes });
  console.log(
    `[publish] Versao ${snapshot.version} publicada por ${snapshot.publishedBy} com ${snapshot.interactions.length} interacoes ativas.`,
  );
}

async function cmdRollback(pool: Pool) {
  const targetVersion = getArg('--version');
  const requestedBy = getArg('--by');
  const reason = getArg('--reason');
  const batchId = getArg('--batch');
  if (!targetVersion || !requestedBy || !reason) {
    throw new Error(
      'Uso: rollback --version <versao> --by <operador> --reason "<motivo>" [--batch <uuid>]',
    );
  }
  const repo = new PostgresImporterRepository(pool);
  const pipeline = new ImporterPipeline(repo);
  const res = await pipeline.rollback({
    targetVersion,
    requestedBy,
    reason,
    rolledBackBatchId: batchId,
  });
  console.log(
    `[rollback] Base restaurada para ${res.restoredSnapshot.version} (${res.restoredSnapshot.interactions.length} interacoes ativas) em ${res.restoredAt}.`,
  );
}

async function cmdRunSpecialLoad(pool: Pool) {
  const targetVersion =
    getArg('--version') ?? '1.1.0-atencao-especial-alzheimer-tea';
  const outPdfPath =
    getArg('--out-pdf') ??
    resolve(
      __dirname,
      '../../../../reports/revisao-atencao-especial-alzheimer-tea.pdf',
    );
  const sourceName =
    process.env.KNOWLEDGE_BASE_SOURCE?.trim() || 'Base Propria InteracaoMed';
  const openFdaApiKey = process.env.OPENFDA_API_KEY?.trim() || null;

  console.log(
    `[importer] Iniciando carga oficial de Atencao Especial (Alzheimer e TEA, Passos 1 a 6) -> versao alvo: ${targetVersion}`,
  );
  console.log('[importer] Carregando indice oficial ANVISA Dados Abertos...');

  const termAliases: Record<string, string[]> = {};
  for (const t of SPECIAL_ATTENTION_OFFICIAL_TARGETS) {
    const key = t.canonicalPt
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase();
    termAliases[key] = t.anvisaAliases;
  }

  const anvisaCachePath = join(tmpdir(), 'interacaomed-anvisa-dados-abertos.csv');
  const resolveAnvisa = await createAnvisaOpenDataResolver({
    termAliases,
    cacheFilePath: anvisaCachePath,
    timeoutMs: 240000,
  });
  console.log(
    '[importer] Indice ANVISA carregado. Iniciando coleta openFDA + DailyMed para Alzheimer e TEA...',
  );

  const httpRxNorm = createHttpRxNormResolver();
  const innByPt = new Map(
    SPECIAL_ATTENTION_OFFICIAL_TARGETS.map((t) => [
      t.canonicalPt.toLowerCase(),
      t.innEn,
    ]),
  );

  const adapters: SourceCollectorAdapter[] = [];
  for (const target of SPECIAL_ATTENTION_OFFICIAL_TARGETS) {
    adapters.push(
      createOpenFdaAdapter({
        searchQuery: `openfda.generic_name:"${target.innEn}" AND (_exists_:geriatric_use OR _exists_:pediatric_use OR _exists_:boxed_warning)`,
        limit: 1,
        apiKey: openFdaApiKey,
        canonicalNameHint: target.canonicalPt,
        activeIngredientHint: target.innEn,
        synonymsHint: target.synonyms,
      }),
    );
    adapters.push(
      createDailyMedAdapter({
        drugName: target.innEn,
        pageSize: 3,
        canonicalNameHint: target.canonicalPt,
        activeIngredientHint: target.innEn,
        synonymsHint: target.synonyms,
        fetchXml: true,
        firstWithInteractionsOnly: true,
      }),
    );
  }

  const repo = new PostgresImporterRepository(pool);
  const pipeline = new ImporterPipeline(repo);

  const result = await pipeline.runSteps1To6({
    targetVersion,
    sourceName,
    trigger: 'manual:carga-atencao-especial-alzheimer-tea',
    adapters,
    upsertMissingFromOfficialSources: true,
    resolvers: {
      async resolveRxNorm(name: string) {
        const inn = innByPt.get(name.toLowerCase()) ?? name;
        return httpRxNorm(inn);
      },
      resolveAnvisa,
    },
  });

  const stagedDocs = await repo.listStagingDocuments(result.batch.id);
  const activeVersion = await repo.getActiveKnowledgeBaseVersion();
  const pdfInput = buildSpecialAttentionPdfInput({
    batchId: result.batch.id,
    targetVersion: result.batch.targetVersion,
    activeProductionVersion: activeVersion?.version ?? '0.3.0-motor-ficticio',
    documentsCollected: stagedDocs.length,
    medicationsNormalized: result.normalizedMeds.length,
    rules: result.safetyRuleCandidates,
    reviews: result.queuedSevereReviews,
  });

  const pdfBuffer = generateSpecialAttentionReviewPdf(pdfInput);
  mkdirSync(dirname(outPdfPath), { recursive: true });
  writeFileSync(outPdfPath, pdfBuffer);

  console.log('\n=== RESUMO DA CARGA DE ATENCAO ESPECIAL EM STAGING (NAO PUBLICADA) ===');
  console.log(`Batch ID: ${result.batch.id}`);
  console.log(`Versao alvo: ${result.batch.targetVersion}`);
  console.log(`Versao ativa em producao (inalterada): ${pdfInput.activeProductionVersion}`);
  console.log(`Status do lote: ${result.batch.status}`);
  console.log(`Documentos oficiais coletados: ${stagedDocs.length}`);
  console.log(`Medicamentos normalizados: ${result.normalizedMeds.length} (completos=${result.normalizedMeds.filter((m) => m.normalizationStatus === 'normalizado').length}, parciais=${result.normalizedMeds.filter((m) => m.normalizationStatus === 'parcial').length})`);
  console.log(`Regras Alzheimer na fila humana (Parte A): ${pdfInput.alzheimerItems.length}`);
  console.log(`Regras TEA na fila humana (Parte B): ${pdfInput.teaItems.length}`);
  console.log(`Regras rejeitadas na validacao automatica: ${pdfInput.rejectedCount}`);
  console.log(`Relatorio PDF gerado em: ${outPdfPath}`);

  console.log('\n--- PARTE A: ALZHEIMER ---');
  for (const item of pdfInput.alzheimerItems) {
    console.log(
      `  [${item.code} | Review #${item.reviewId}] ${item.rule.medicationName} | gravidade=${item.rule.severity} | fonte=${item.rule.sourceName} | ref=${item.rule.documentReference} | trecho=${item.rule.evidenceExcerpt.slice(0, 140)}`,
    );
  }
  console.log('\n--- PARTE B: TEA ---');
  for (const item of pdfInput.teaItems) {
    console.log(
      `  [${item.code} | Review #${item.reviewId}] ${item.rule.medicationName} (idade ${item.rule.minAge ?? 0}..${item.rule.maxAge ?? 17}) | gravidade=${item.rule.severity} | fonte=${item.rule.sourceName} | ref=${item.rule.documentReference} | trecho=${item.rule.evidenceExcerpt.slice(0, 140)}`,
    );
  }
}

async function cmdExportSpecialPdf(pool: Pool) {
  const batchId = getArg('--batch');
  const outPdfPath =
    getArg('--out-pdf') ??
    resolve(
      __dirname,
      '../../../../reports/revisao-atencao-especial-alzheimer-tea.pdf',
    );
  if (!batchId) {
    throw new Error('Uso: export-special-pdf --batch <uuid> [--out-pdf <caminho>]');
  }
  const repo = new PostgresImporterRepository(pool);
  const batch = await repo.getStagingBatch(batchId);
  if (!batch) throw new Error(`Lote nao encontrado: ${batchId}`);
  const docs = await repo.listStagingDocuments(batchId);
  const meds = await repo.listNormalizedMeds(batchId);
  const rules = await repo.listSafetyRuleCandidates(batchId);
  const reviews = await repo.listSevereReviewByBatch(batchId);
  const activeVersion = await repo.getActiveKnowledgeBaseVersion();

  const pdfInput = buildSpecialAttentionPdfInput({
    batchId: batch.id,
    targetVersion: batch.targetVersion,
    activeProductionVersion: activeVersion?.version ?? '0.3.0-motor-ficticio',
    documentsCollected: docs.length,
    medicationsNormalized: meds.length,
    rules,
    reviews,
  });
  const pdfBuffer = generateSpecialAttentionReviewPdf(pdfInput);
  mkdirSync(dirname(outPdfPath), { recursive: true });
  writeFileSync(outPdfPath, pdfBuffer);
  console.log(
    `[pdf] Relatorio gerado em ${outPdfPath} (Parte A=${pdfInput.alzheimerItems.length}, Parte B=${pdfInput.teaItems.length}).`,
  );
}

async function main() {
  const command = process.argv[2];
  const pool = createPool();
  try {
    switch (command) {
      case 'run-load':
        await cmdRunLoad(pool);
        break;
      case 'run-special-load':
        await cmdRunSpecialLoad(pool);
        break;
      case 'export-special-pdf':
        await cmdExportSpecialPdf(pool);
        break;
      case 'review-list':
        await cmdReviewList(pool);
        break;
      case 'review-decide':
        await cmdReviewDecide(pool);
        break;
      case 'publish':
        await cmdPublish(pool);
        break;
      case 'rollback':
        await cmdRollback(pool);
        break;
      default:
        console.log(
          'Comandos: run-load | run-special-load | export-special-pdf | review-list | review-decide | publish | rollback',
        );
        process.exitCode = 1;
    }
  } finally {
    await pool.end();
  }
}

main().catch((err) => {
  console.error('[importer] Falha:', err instanceof Error ? err.message : err);
  process.exit(1);
});
