import assert from 'node:assert/strict';
import test from 'node:test';
import {
  assertAllowedSourceUrl,
  buildSpecialAttentionPdfInput,
  extractDailyMedSection34073,
  ForbiddenSourceError,
  generateSpecialAttentionReviewPdf,
  ImporterPipeline,
  InMemoryImporterRepository,
  SOURCE_REGISTRY,
  StagingGateError,
} from '../../services/importer/dist/index.js';

function createFictitiousCatalog() {
  return [
    {
      id: 1,
      canonicalName: 'MedAlfa 500mg',
      activeIngredient: 'Alfamida Ficticia',
      synonyms: ['Alfacaps', 'Alfa-500'],
      rxcui: null,
      anvisaRegistration: null,
    },
    {
      id: 2,
      canonicalName: 'MedBeta 20mg',
      activeIngredient: 'Betazol Ficticio',
      synonyms: ['Betacor', 'Beta-20'],
      rxcui: null,
      anvisaRegistration: null,
    },
    {
      id: 3,
      canonicalName: 'MedGama 100mg',
      activeIngredient: 'Gamaprila Ficticia',
      synonyms: ['Gamapress', 'Gama-100'],
      rxcui: null,
      anvisaRegistration: null,
    },
    {
      id: 4,
      canonicalName: 'MedDelta 50mg',
      activeIngredient: 'Deltastatina Ficticia',
      synonyms: ['Deltalip', 'Delta-50'],
      rxcui: null,
      anvisaRegistration: null,
    },
    {
      id: 5,
      canonicalName: 'MedEpsilon 250mg',
      activeIngredient: 'Epsilonina Ficticia',
      synonyms: ['Epsi', 'Epsi-250'],
      rxcui: null,
      anvisaRegistration: null,
    },
    {
      id: 6,
      canonicalName: 'MedZeta 10mg',
      activeIngredient: 'Zetamida Ficticia',
      synonyms: ['Zetaplus', 'Zeta-10'],
      rxcui: null,
      anvisaRegistration: null,
    },
    {
      id: 9,
      canonicalName: 'MedIota 300mg',
      activeIngredient: 'Iotabufeno Ficticio',
      synonyms: ['Iotador', 'Iota-300'],
      rxcui: null,
      anvisaRegistration: null,
    },
    {
      id: 10,
      canonicalName: 'MedKapa 5mg',
      activeIngredient: 'Kapavarina Ficticia',
      synonyms: ['Kapacoag', 'Kapa-5'],
      rxcui: null,
      anvisaRegistration: null,
    },
  ];
}

function createFictitiousResolvers() {
  const rxMap = new Map([
    ['MedAlfa 500mg', '990001'],
    ['MedBeta 20mg', '990002'],
    ['MedDelta 50mg', '990004'],
    ['MedEpsilon 250mg', '990005'],
  ]);
  const anvisaMap = new Map([
    ['MedAlfa 500mg', '1000000010011'],
    ['MedBeta 20mg', '1000000020022'],
    ['MedDelta 50mg', '1000000040044'],
    ['MedEpsilon 250mg', '1000000050055'],
  ]);

  return {
    async resolveRxNorm(name) {
      return { rxcui: rxMap.get(name) ?? null };
    },
    async resolveAnvisa(name, hint) {
      return { anvisaRegistration: hint ?? anvisaMap.get(name) ?? null };
    },
  };
}

test('Bloqueia API de interacoes do RxNav (descontinuada), verificador DrugBank (aposentado) e sinaliza DrugBank aberto como CC BY-NC', async () => {
  // 1. RxNav Interaction API descontinuada deve ser bloqueada
  assert.throws(
    () =>
      assertAllowedSourceUrl(
        'https://rxnav.nlm.nih.gov/REST/interaction/interaction.json?rxcui=88014',
      ),
    ForbiddenSourceError,
  );

  // 2. Verificador web do DrugBank aposentado deve ser bloqueado
  assert.throws(
    () =>
      assertAllowedSourceUrl(
        'https://go.drugbank.com/drug-interaction-checker',
      ),
    ForbiddenSourceError,
  );

  // 3. RxNorm normalizer (rxcui) e openFDA/DailyMed sao permitidos
  assert.doesNotThrow(() =>
    assertAllowedSourceUrl('https://rxnav.nlm.nih.gov/REST/rxcui.json?name=MedAlfa'),
  );
  assert.doesNotThrow(() =>
    assertAllowedSourceUrl('https://api.fda.gov/drug/label.json?limit=1'),
  );
  assert.doesNotThrow(() =>
    assertAllowedSourceUrl('https://dailymed.nlm.nih.gov/dailymed/services/v2/spls.json'),
  );

  // 4. DrugBank aberto sinalizado explicitamente como CC BY-NC, sem uso comercial
  assert.equal(SOURCE_REGISTRY.drugbank_open.license, 'CC BY-NC 4.0');
  assert.equal(SOURCE_REGISTRY.drugbank_open.commercialUseAllowed, false);
  assert.equal(SOURCE_REGISTRY.drugbank_open.productionPublishAllowed, false);
  assert.equal(SOURCE_REGISTRY.drugbank_open.researchOnly, true);

  // 5. Pipeline rejeita adaptador apontando para endpoint proibido na coleta
  const repo = new InMemoryImporterRepository({
    medications: createFictitiousCatalog(),
  });
  const pipeline = new ImporterPipeline(repo);

  await assert.rejects(
    () =>
      pipeline.runSteps1To6({
        targetVersion: '0.4.0-proibido',
        sourceName: 'Base Propria InteracaoMed',
        adapters: [
          {
            sourceKey: 'openfda_label',
            sourceUrl: 'https://rxnav.nlm.nih.gov/REST/interaction/list.json',
            async collect() {
              return [];
            },
          },
        ],
        resolvers: createFictitiousResolvers(),
      }),
    ForbiddenSourceError,
  );
});

test('Nada vai ao ar sem passar pelo staging e sem concluir revisao humana de alertas graves', async () => {
  const repo = new InMemoryImporterRepository({
    medications: createFictitiousCatalog(),
  });
  const pipeline = new ImporterPipeline(repo);

  // Lote inexistente no staging e bloqueado
  await assert.rejects(
    () =>
      pipeline.publish({
        batchId: 'lote-inexistente',
        publishedBy: 'operador.ficticio',
      }),
    StagingGateError,
  );

  // Lote ainda em status 'staged' sem passar pelos demais passos e bloqueado
  const rawBatch = await repo.createStagingBatch({
    id: 'batch-so-staged',
    targetVersion: '0.4.0-bypass',
    sourceName: 'Base Propria InteracaoMed',
    scheduledTrigger: 'manual',
  });
  await repo.updateStagingBatchStatus(rawBatch.id, 'staged');

  await assert.rejects(
    () =>
      pipeline.publish({
        batchId: rawBatch.id,
        publishedBy: 'operador.ficticio',
      }),
    StagingGateError,
  );
});

test('Pipeline completo em 8 passos: staging, RxNorm+ANVISA, openFDA+DailyMed, bloqueio CC BY-NC, revisao humana (novo/alterado/removido), publicacao versionada e rollback', async () => {
  const repo = new InMemoryImporterRepository({
    medications: createFictitiousCatalog(),
    initialVersion: {
      sourceName: 'Base Propria InteracaoMed',
      version: '0.3.0-motor-ficticio',
    },
    productionInteractions: [
      {
        id: 1,
        medicationAId: 1, // MedAlfa + MedKapa (grave que sera ALTERADO)
        medicationBId: 10,
        severity: 'grave',
        summary: 'Resumo antigo ficticio grave MedAlfa + MedKapa.',
        informativeNote: 'Nota informativa antiga ficticia.',
        sourceName: 'Base Propria InteracaoMed',
        baseVersion: '0.3.0-motor-ficticio',
        isActive: true,
        humanReviewedBy: 'curadoria-inicial',
        humanReviewedAt: '2026-12-01T00:00:00.000Z',
      },
      {
        id: 2,
        medicationAId: 9, // MedIota + MedKapa (grave ausente no novo lote -> REMOVIDO -> fila humana!)
        medicationBId: 10,
        severity: 'grave',
        summary: 'Resumo antigo ficticio grave MedIota + MedKapa.',
        informativeNote: 'Nota informativa antiga ficticia.',
        sourceName: 'Base Propria InteracaoMed',
        baseVersion: '0.3.0-motor-ficticio',
        isActive: true,
        humanReviewedBy: 'curadoria-inicial',
        humanReviewedAt: '2026-12-01T00:00:00.000Z',
      },
    ],
  });

  const pipeline = new ImporterPipeline(repo);

  // Passos 1 a 6
  const staged = await pipeline.runSteps1To6({
    targetVersion: '0.4.0-pipeline-ficticio',
    sourceName: 'Base Propria InteracaoMed',
    trigger: 'cron:0 3 * * 0',
    adapters: [
      {
        sourceKey: 'openfda_label',
        sourceUrl: SOURCE_REGISTRY.openfda_label.baseUrl,
        async collect() {
          return [
            {
              sourceKey: 'openfda_label',
              sourceUrl: SOURCE_REGISTRY.openfda_label.baseUrl,
              externalId: 'fda-ficticio-001',
              medicationName: 'MedAlfa 500mg',
              activeIngredient: 'Alfamida Ficticia',
              anvisaRegistration: '1.0000.0001.001-1',
              drugInteractionsText:
                'Severe interaction: concomitant use with MedKapa 5mg is contraindicated due to high fictitious risk.',
              rawPayload: { section: 'drug_interactions' },
            },
            {
              sourceKey: 'openfda_label',
              sourceUrl: SOURCE_REGISTRY.openfda_label.baseUrl,
              externalId: 'fda-ficticio-002',
              medicationName: 'MedBeta 20mg',
              activeIngredient: 'Betazol Ficticio',
              drugInteractionsText:
                'Moderate caution: monitor when combined with MedGama 100mg.',
              rawPayload: { section: 'drug_interactions' },
            },
          ];
        },
      },
      {
        sourceKey: 'dailymed_spl',
        sourceUrl: SOURCE_REGISTRY.dailymed_spl.baseUrl,
        async collect() {
          return [
            {
              sourceKey: 'dailymed_spl',
              sourceUrl: SOURCE_REGISTRY.dailymed_spl.baseUrl,
              externalId: 'spl-ficticio-34073-7',
              medicationName: 'MedDelta 50mg',
              activeIngredient: 'Deltastatina Ficticia',
              drugInteractionsText:
                'Risco grave registrado em bula SPL ficticia na combinacao com MedKapa 5mg.',
              rawPayload: { loinc: '34073-7' },
            },
          ];
        },
      },
      {
        // DrugBank aberto: SOMENTE PESQUISA (CC BY-NC), nunca vai para producao!
        sourceKey: 'drugbank_open',
        sourceUrl: SOURCE_REGISTRY.drugbank_open.baseUrl,
        async collect() {
          return [
            {
              sourceKey: 'drugbank_open',
              sourceUrl: SOURCE_REGISTRY.drugbank_open.baseUrl,
              externalId: 'db-open-ficticio-001',
              medicationName: 'MedEpsilon 250mg',
              activeIngredient: 'Epsilonina Ficticia',
              drugInteractionsText:
                'Research note: moderate mention with MedZeta 10mg.',
              rawPayload: { license: 'CC BY-NC 4.0', researchOnly: true },
            },
          ];
        },
      },
    ],
    resolvers: createFictitiousResolvers(),
  });

  // Passo 3 verificado: RxNorm rxcui e registro ANVISA normalizados no catalogo
  const medAlfa = repo.medications.get(1);
  assert.equal(medAlfa.rxcui, '990001');
  assert.equal(medAlfa.anvisaRegistration, '1000000010011');

  // Passo 5 verificado: candidato do DrugBank aberto foi bloqueado por licenca CC BY-NC
  const drugbankCandidate = staged.candidates.find(
    (c) => c.sourceKey === 'drugbank_open',
  );
  assert.ok(drugbankCandidate);
  assert.equal(drugbankCandidate.sourceLicense, 'CC BY-NC 4.0');
  assert.equal(drugbankCandidate.commercialUseAllowed, false);
  assert.equal(
    drugbankCandidate.validationStatus,
    'rejeitado_licenca_nao_comercial',
  );

  // Passo 6 verificado: fila humana recebeu alertas graves novo, alterado e removido
  assert.equal(staged.batch.status, 'aguardando_revisao_humana');
  const actions = staged.queuedSevereReviews.map((r) => r.proposedAction).sort();
  assert.deepEqual(actions, ['alterar', 'novo', 'remover']);

  // Publicacao deve estar BLOQUEADA enquanto houver alerta grave pendente
  await assert.rejects(
    () =>
      pipeline.publish({
        batchId: staged.batch.id,
        publishedBy: 'curador.ficticio@interacaomed.test',
      }),
    StagingGateError,
  );

  // Revisor humano aprova 'novo' e 'alterar', e REJEITA 'remover' (Regra 5)
  for (const review of staged.queuedSevereReviews) {
    const decision = review.proposedAction === 'remover' ? 'rejeitado' : 'aprovado';
    await pipeline.submitReview({
      batchId: staged.batch.id,
      reviewId: review.id,
      decision,
      reviewedBy: 'curador.ficticio@interacaomed.test',
      reviewNotes:
        decision === 'rejeitado'
          ? 'Manter alerta grave ativo em producao conforme Regra 5.'
          : 'Revisado e aprovado em curadoria ficticia.',
    });
  }

  const readyBatch = await repo.getStagingBatch(staged.batch.id);
  assert.equal(readyBatch.status, 'pronto_para_publicacao');

  // Passo 7: Publicacao versionada
  const publishedSnapshot = await pipeline.publish({
    batchId: staged.batch.id,
    publishedBy: 'curador.ficticio@interacaomed.test',
  });
  assert.equal(publishedSnapshot.version, '0.4.0-pipeline-ficticio');

  const activeAfterPublish = await repo.listActiveProductionInteractions();
  const activeVersion = await repo.getActiveKnowledgeBaseVersion();
  assert.equal(activeVersion.version, '0.4.0-pipeline-ficticio');

  // Par grave novo (4 + 10) aprovado foi publicado com auditoria humana
  const newSevere = activeAfterPublish.find(
    (i) => i.medicationAId === 4 && i.medicationBId === 10,
  );
  assert.ok(newSevere);
  assert.equal(newSevere.severity, 'grave');
  assert.equal(newSevere.humanReviewedBy, 'curador.ficticio@interacaomed.test');

  // Par grave alterado (1 + 10) aprovado foi atualizado
  const updatedSevere = activeAfterPublish.find(
    (i) => i.medicationAId === 1 && i.medicationBId === 10,
  );
  assert.ok(updatedSevere);
  assert.equal(updatedSevere.baseVersion, '0.4.0-pipeline-ficticio');

  // Par grave cuja remocao foi REJEITADA (9 + 10) permanece ATIVO (Regra 5!)
  const preservedSevere = activeAfterPublish.find(
    (i) => i.medicationAId === 9 && i.medicationBId === 10,
  );
  assert.ok(preservedSevere);
  assert.equal(preservedSevere.severity, 'grave');

  // Par moderado valido do openFDA (2 + 3) foi publicado
  const moderateOpenFda = activeAfterPublish.find(
    (i) => i.medicationAId === 2 && i.medicationBId === 3,
  );
  assert.ok(moderateOpenFda);
  assert.equal(moderateOpenFda.severity, 'moderada');

  // Par do DrugBank aberto CC BY-NC (5 + 6) NUNCA entra em producao!
  const leakedDrugbank = activeAfterPublish.find(
    (i) => i.medicationAId === 5 && i.medicationBId === 6,
  );
  assert.equal(leakedDrugbank, undefined);

  // Passo 8: Rollback para versao anterior (0.3.0-motor-ficticio)
  const rollback = await pipeline.rollback({
    targetVersion: '0.3.0-motor-ficticio',
    requestedBy: 'curador.ficticio@interacaomed.test',
    reason: 'Teste de rollback para versao anterior estavel.',
    rolledBackBatchId: staged.batch.id,
  });
  assert.equal(rollback.restoredSnapshot.version, '0.3.0-motor-ficticio');

  const activeAfterRollback = await repo.listActiveProductionInteractions();
  const versionAfterRollback = await repo.getActiveKnowledgeBaseVersion();
  assert.equal(versionAfterRollback.version, '0.3.0-motor-ficticio');
  assert.equal(activeAfterRollback.length, 2);
  assert.ok(
    activeAfterRollback.some((i) => i.medicationAId === 1 && i.medicationBId === 10),
  );
  assert.ok(
    activeAfterRollback.some((i) => i.medicationAId === 9 && i.medicationBId === 10),
  );
  assert.equal(
    activeAfterRollback.some((i) => i.medicationAId === 4 && i.medicationBId === 10),
    false,
  );

  const rolledBackBatch = await repo.getStagingBatch(staged.batch.id);
  assert.equal(rolledBackBatch.status, 'revertido');
});

test('Parser DailyMed SPL LOINC 34073-7 captura secoes aninhadas e Step 4 prioriza sentenca de maior gravidade', async () => {
  const sampleXml = `
    <document>
      <section ID="S7">
        <code code="34073-7" displayName="DRUG INTERACTIONS SECTION"/>
        <title>7 DRUG INTERACTIONS</title>
        <section ID="S7.1">
          <title>7.1 MedKapa 5mg</title>
          <text><paragraph>Concomitant use with MedKapa 5mg is contraindicated due to severe bleeding risk.</paragraph></text>
        </section>
      </section>
    </document>
  `;
  const extracted = extractDailyMedSection34073(sampleXml);
  assert.ok(extracted.includes('7 DRUG INTERACTIONS'));
  assert.ok(extracted.includes('contraindicated due to severe bleeding risk'));

  const repo = new InMemoryImporterRepository({
    medications: createFictitiousCatalog(),
  });
  const pipeline = new ImporterPipeline(repo);
  const staged = await pipeline.runSteps1To6({
    targetVersion: '0.4.1-xml-ficticio',
    sourceName: 'Base Propria InteracaoMed',
    adapters: [
      {
        sourceKey: 'dailymed_spl',
        sourceUrl: SOURCE_REGISTRY.dailymed_spl.baseUrl,
        async collect() {
          return [
            {
              sourceKey: 'dailymed_spl',
              sourceUrl: SOURCE_REGISTRY.dailymed_spl.baseUrl,
              externalId: 'spl-nested-001',
              medicationName: 'MedAlfa 500mg',
              activeIngredient: 'Alfamida Ficticia',
              drugInteractionsText: extracted,
              rawPayload: { loinc: '34073-7' },
            },
          ];
        },
      },
    ],
    resolvers: createFictitiousResolvers(),
  });

  assert.equal(staged.candidates.length, 1);
  assert.equal(staged.candidates[0].severity, 'grave');
  assert.equal(staged.batch.status, 'aguardando_revisao_humana');
});

test('Extracao e validacao de regras de atencao especial (Alzheimer e TEA), rejeicao CC BY-NC/nao normalizado, fila humana e relatorio PDF', async () => {
  const repo = new InMemoryImporterRepository({
    medications: createFictitiousCatalog(),
    initialVersion: {
      sourceName: 'Base Propria InteracaoMed',
      version: '0.3.0-motor-ficticio',
    },
  });
  const pipeline = new ImporterPipeline(repo);

  const staged = await pipeline.runSteps1To6({
    targetVersion: '1.1.0-teste-atencao-especial',
    sourceName: 'Base Propria InteracaoMed',
    adapters: [
      {
        sourceKey: 'openfda_label',
        sourceUrl: SOURCE_REGISTRY.openfda_label.baseUrl,
        async collect() {
          return [
            {
              sourceKey: 'openfda_label',
              sourceUrl: SOURCE_REGISTRY.openfda_label.baseUrl,
              externalId: 'fda-special-ficticio-1',
              documentReference: 'openFDA Drug Label id=fda-special-ficticio-1',
              medicationName: 'MedAlfa 500mg',
              activeIngredient: 'Alfamida Ficticia',
              drugInteractionsText: '',
              labelSections: {
                boxedWarning:
                  'WARNING: Increased mortality in elderly patients with dementia-related psychosis including Alzheimer disease.',
                pediatricUse:
                  'Safety and effectiveness in pediatric patients ages 5 to 16 years with irritability associated with autistic disorder were evaluated with caution for sedation.',
              },
              rawPayload: {},
            },
            {
              sourceKey: 'openfda_label',
              sourceUrl: SOURCE_REGISTRY.openfda_label.baseUrl,
              externalId: 'fda-special-unnormalized',
              documentReference: 'openFDA Drug Label id=fda-special-unnormalized',
              medicationName: 'MedicamentoNaoNormalizadoFicticio',
              activeIngredient: 'SemCatalogo',
              drugInteractionsText: '',
              labelSections: {
                geriatricUse:
                  'Elderly patients with Alzheimer disease may experience sedation and increased risk of falls.',
              },
              rawPayload: {},
            },
          ];
        },
      },
      {
        sourceKey: 'drugbank_open',
        sourceUrl: SOURCE_REGISTRY.drugbank_open.baseUrl,
        async collect() {
          return [
            {
              sourceKey: 'drugbank_open',
              sourceUrl: SOURCE_REGISTRY.drugbank_open.baseUrl,
              externalId: 'db-special-cc-by-nc',
              documentReference: 'DrugBank Open CC BY-NC',
              medicationName: 'MedBeta 20mg',
              activeIngredient: 'Betazol Ficticio',
              drugInteractionsText: '',
              labelSections: {
                geriatricUse:
                  'Elderly patients with dementia may have increased risk of confusion and falls.',
              },
              rawPayload: { license: 'CC BY-NC 4.0', researchOnly: true },
            },
          ];
        },
      },
    ],
    resolvers: createFictitiousResolvers(),
  });

  // MedAlfa gerou 1 regra Alzheimer (grave) + 1 regra TEA (5..16 anos) validas
  const validRules = staged.safetyRuleCandidates.filter(
    (r) => r.validationStatus === 'valido',
  );
  assert.equal(validRules.length, 2);
  const alz = validRules.find((r) => r.ruleType === 'alzheimer');
  const tea = validRules.find((r) => r.ruleType === 'tea');
  assert.ok(alz);
  assert.equal(alz.severity, 'grave');
  assert.ok(tea);
  assert.equal(tea.minAge, 5);
  assert.equal(tea.maxAge, 16);

  // Nao normalizado e CC BY-NC foram rejeitados no Passo 5 e NAO entraram na fila
  const rejectedUnnorm = staged.safetyRuleCandidates.find(
    (r) => r.medicationName === 'MedicamentoNaoNormalizadoFicticio',
  );
  assert.equal(rejectedUnnorm.validationStatus, 'invalido');
  const rejectedCcByNc = staged.safetyRuleCandidates.find(
    (r) => r.sourceKey === 'drugbank_open',
  );
  assert.equal(rejectedCcByNc.validationStatus, 'rejeitado_licenca_nao_comercial');

  // Apenas os 2 itens validos entraram na fila de revisao humana (bloqueando publicacao)
  assert.equal(staged.batch.status, 'aguardando_revisao_humana');
  assert.equal(staged.queuedSevereReviews.length, 2);
  await assert.rejects(
    () =>
      pipeline.publish({
        batchId: staged.batch.id,
        publishedBy: 'teste-bloqueio',
      }),
    StagingGateError,
  );

  // Relatorio PDF inclui Parte A (A1) e Parte B (T1) com fonte e caixas de decisao
  const pdfInput = buildSpecialAttentionPdfInput({
    batchId: staged.batch.id,
    targetVersion: staged.batch.targetVersion,
    activeProductionVersion: '0.3.0-motor-ficticio',
    documentsCollected: 3,
    medicationsNormalized: 2,
    rules: staged.safetyRuleCandidates,
    reviews: staged.queuedSevereReviews,
  });
  const pdfBuffer = generateSpecialAttentionReviewPdf(pdfInput);
  const pdfText = pdfBuffer.toString('latin1');
  assert.ok(pdfText.startsWith('%PDF-1.4'));
  assert.ok(pdfText.includes('PARTE A'));
  assert.ok(pdfText.includes('A1'));
  assert.ok(pdfText.includes('PARTE B'));
  assert.ok(pdfText.includes('T1'));
  assert.ok(pdfText.includes('[ ] Aprovar'));

  // Relatorio com grupo vazio reporta explicitamente sem inventar itens
  const emptyTeaPdf = generateSpecialAttentionReviewPdf({
    ...pdfInput,
    teaItems: [],
  }).toString('latin1');
  assert.ok(
    emptyTeaPdf.includes(
      'nenhuma regra valida encontrada para TEA nesta carga',
    ),
  );
});
