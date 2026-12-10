import { randomUUID } from 'node:crypto';
import { SOURCE_REGISTRY } from '../sources/policy.js';
import type {
  CatalogMedication,
  ImporterRepository,
  OfficialLabelSections,
  Severity,
  SpecialAttentionRuleType,
  StagingBatchRecord,
  StagingCandidatePairRecord,
  StagingSafetyRuleRecord,
} from './types.js';

function normalizeText(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

const SEVERITY_RANK: Record<Severity, number> = {
  leve: 1,
  moderada: 2,
  grave: 3,
};

function classifySeverityFromLabelExcerpt(excerpt: string): Severity {
  const norm = normalizeText(excerpt);
  if (
    /\b(grave|graves|contraindicad[oa]|contraindicated|severe|serious|major|life-threatening|fatal|rhabdomyolysis|serotonin syndrome|avoid concomitant|do not coadminister|do not use concomitantly|boxed warning|risco elevado|risco critico|increased risk of bleeding|bleeding risk|hemorrhage|hyperkalemia|qt prolongation|torsades|toxicity)\b/.test(
      norm,
    )
  ) {
    return 'grave';
  }
  if (
    /\b(moderad[oa]|moderate|monitorar|monitor|caution|precaucao|atencao|efeito aditivo|increase[ds]?|decrease[ds]?|potentiate|inhibit|induce)\b/.test(
      norm,
    )
  ) {
    return 'moderada';
  }
  return 'leve';
}

function extractBestEvidenceSentence(
  text: string,
  matchedToken: string,
): { excerpt: string; severity: Severity } {
  const sentences = text
    .split(/(?<=[.!?])\s+|\n+/)
    .map((s) => s.trim())
    .filter(Boolean);
  const normToken = normalizeText(matchedToken);
  const tokenRegex = new RegExp(`(?<![a-z0-9])${escapeRegExp(normToken)}(?![a-z0-9])`);

  let best: { excerpt: string; severity: Severity; rank: number; score: number } | null =
    null;

  for (const sentence of sentences) {
    if (!tokenRegex.test(normalizeText(sentence))) continue;
    const severity = classifySeverityFromLabelExcerpt(sentence);
    const rank = SEVERITY_RANK[severity];
    const clean = sentence.slice(0, 360);
    // Prefere sentencas descritivas reais (>= 40 chars) sobre titulos curtos de tabela
    const score = rank * 1000 + (clean.length >= 40 ? 100 : 0) + Math.min(clean.length, 99);
    if (!best || score > best.score) {
      best = { excerpt: clean, severity, rank, score };
    }
  }

  if (best) {
    return { excerpt: best.excerpt, severity: best.severity };
  }

  const fallback = text.trim().slice(0, 360);
  return {
    excerpt: fallback,
    severity: classifySeverityFromLabelExcerpt(fallback),
  };
}

function findMentionedMedications(
  text: string,
  sourceMedId: number,
  catalog: CatalogMedication[],
): Array<{ med: CatalogMedication; matchedToken: string }> {
  const normText = normalizeText(text);
  const matches: Array<{ med: CatalogMedication; matchedToken: string }> = [];

  for (const med of catalog) {
    if (med.id === sourceMedId) continue;
    const tokens = [med.canonicalName, med.activeIngredient, ...med.synonyms];
    const matched = tokens.find((token) => {
      const normToken = normalizeText(token);
      if (normToken.length < 4) return false;
      const regex = new RegExp(`(?<![a-z0-9])${escapeRegExp(normToken)}(?![a-z0-9])`);
      return regex.test(normText);
    });
    if (matched) {
      matches.push({ med, matchedToken: matched });
    }
  }

  return matches;
}

/**
 * Passo 4: Extracao deterministica de pares candidatos a partir das secoes
 * estruturadas de bulas (openFDA drug_interactions e DailyMed SPL 34073-7).
 * Documentos do DrugBank aberto permanecem sinalizados como CC BY-NC / uso apenas de pesquisa.
 * Zero modelos de linguagem (Regra 1).
 */
export async function extractCandidatePairs(options: {
  repo: ImporterRepository;
  batchId: string;
}): Promise<{
  batch: StagingBatchRecord;
  candidates: StagingCandidatePairRecord[];
}> {
  const docs = await options.repo.listStagingDocuments(options.batchId);
  const normalizedMeds = await options.repo.listNormalizedMeds(options.batchId);
  const catalog = await options.repo.listMedications();

  const normalizedByRaw = new Map(
    normalizedMeds.map((m) => [normalizeText(m.rawName), m]),
  );

  // Consolida pares comerciais entre openFDA e DailyMed preservando a maior gravidade detectada;
  // mantem fontes nao comerciais (ex.: drugbank_open CC BY-NC) separadas para bloqueio no Passo 5.
  const candidatesByKey = new Map<string, StagingCandidatePairRecord>();

  for (const doc of docs) {
    const interactionText =
      typeof doc.rawPayload.drugInteractionsText === 'string'
        ? doc.rawPayload.drugInteractionsText
        : '';
    if (!interactionText.trim()) continue;

    const sourceNorm = normalizedByRaw.get(normalizeText(doc.medicationName));
    const sourceMed = sourceNorm?.catalogMedicationId
      ? catalog.find((m) => m.id === sourceNorm.catalogMedicationId)
      : catalog.find(
          (m) =>
            normalizeText(m.canonicalName) === normalizeText(doc.medicationName),
        );
    if (!sourceMed) continue;

    const mentioned = findMentionedMedications(
      interactionText,
      sourceMed.id,
      catalog,
    );

    for (const { med: targetMed, matchedToken } of mentioned) {
      const [medA, medB] =
        sourceMed.id < targetMed.id
          ? [sourceMed, targetMed]
          : [targetMed, sourceMed];

      const key = doc.commercialUseAllowed
        ? `${medA.id}:${medB.id}:commercial`
        : `${medA.id}:${medB.id}:${doc.sourceKey}`;

      const { excerpt, severity } = extractBestEvidenceSentence(
        interactionText,
        matchedToken,
      );

      const previous = candidatesByKey.get(key);
      if (previous) {
        if (SEVERITY_RANK[severity] > SEVERITY_RANK[previous.severity]) {
          previous.severity = severity;
          previous.summary = `Candidato extraido (${doc.sourceKey}): possivel interacao ${severity} entre ${medA.canonicalName} e ${medB.canonicalName}.`;
          previous.evidenceExcerpt = excerpt;
          previous.sourceKey = doc.sourceKey;
        }
        continue;
      }

      candidatesByKey.set(key, {
        id: randomUUID(),
        batchId: options.batchId,
        medicationAId: medA.id,
        medicationBId: medB.id,
        medicationARxcui: medA.rxcui,
        medicationBRxcui: medB.rxcui,
        medicationAName: medA.canonicalName,
        medicationBName: medB.canonicalName,
        severity,
        summary: `Candidato extraido (${doc.sourceKey}): possivel interacao ${severity} entre ${medA.canonicalName} e ${medB.canonicalName}.`,
        informativeNote:
          'Informacao extraida de bula estruturada oficial em staging. Converse com um medico ou farmaceutico para avaliacao segura.',
        sourceKey: doc.sourceKey,
        sourceLicense: doc.sourceLicense,
        commercialUseAllowed: doc.commercialUseAllowed,
        evidenceExcerpt: excerpt,
        validationStatus: 'pendente',
        validationErrors: [],
        changeType: 'novo',
        requiresHumanReview: false,
      });
    }
  }

  const candidates = Array.from(candidatesByKey.values());
  await options.repo.saveCandidatePairs(candidates);
  const batch = await options.repo.updateStagingBatchStatus(
    options.batchId,
    'candidatos_extraidos',
    {
      candidatos_extraidos: candidates.length,
    },
  );

  return { batch, candidates };
}

function splitSentences(text: string): string[] {
  return text
    .split(/(?<=[.!?])\s+|\n+/)
    .map((s) => s.replace(/\s+/g, ' ').trim())
    .filter((s) => s.length >= 25);
}

function classifySpecialSeverity(
  sectionName: string,
  sentence: string,
): Severity {
  const norm = normalizeText(sentence);
  if (
    sectionName === 'boxedWarning' ||
    /\b(mortality|death|fatal|life-threatening|contraindicated|contraindicad[oa]|boxed warning|warning:\s*increased mortality|suicidal|hepatotoxicity|severe|serious|syncope|cerebrovascular)\b/.test(
      norm,
    )
  ) {
    return 'grave';
  }
  if (
    /\b(falls?|fall risk|delirium|confusion|cognitive|sedation|somnolence|drowsiness|orthostatic|hypotension|bradycardia|anticholinergic|not been established|not approved|not recommended|caution|monitor|weight|growth|seizure|irritability|autistic|autism|dementia|alzheimer)\b/.test(
      norm,
    )
  ) {
    return 'moderada';
  }
  return 'leve';
}

function extractAgeRangeFromSentence(sentence: string): {
  minAge: number | null;
  maxAge: number | null;
} {
  const norm = normalizeText(sentence);

  // Ex.: "ages 5 to 16 years", "aged 6 to 17 years", "5-16 years of age"
  const rangeMatch = norm.match(
    /\b(?:ages?|aged)?\s*(\d{1,2})\s*(?:to|-|through)\s*(\d{1,2})\s*years?\b/,
  );
  if (rangeMatch) {
    const low = Number.parseInt(rangeMatch[1], 10);
    const high = Number.parseInt(rangeMatch[2], 10);
    if (low >= 0 && high <= 18 && low <= high) {
      return { minAge: low, maxAge: high };
    }
  }

  // Ex.: "under 2 years", "below 6 years", "less than 18 years", "younger than 6 years"
  const underMatch = norm.match(
    /\b(?:under|below|less than|younger than)\s*(\d{1,2})\s*years?\b/,
  );
  if (underMatch) {
    const upper = Number.parseInt(underMatch[1], 10);
    if (upper > 0 && upper <= 18) {
      return { minAge: 0, maxAge: upper };
    }
  }

  // Ex.: "6 years of age and older" -> faixa pediatrica minima 6..17
  const olderMatch = norm.match(
    /\b(\d{1,2})\s*years?\s*(?:of age)?\s*and\s*older\b/,
  );
  if (olderMatch) {
    const low = Number.parseInt(olderMatch[1], 10);
    if (low >= 0 && low < 18) {
      return { minAge: low, maxAge: 17 };
    }
  }

  // Regra pediatrica geral (criancas/adolescentes < 18 anos)
  return { minAge: 0, maxAge: 17 };
}

interface ExtractedSpecialMatch {
  ruleType: SpecialAttentionRuleType;
  sectionLabel: string;
  severity: Severity;
  score: number;
  excerpt: string;
  minAge: number | null;
  maxAge: number | null;
}

function findBestAlzheimerMatch(
  sections: OfficialLabelSections,
): ExtractedSpecialMatch | null {
  const candidates: Array<{
    sectionKey: keyof OfficialLabelSections;
    sectionLabel: string;
    text?: string;
    priorityBonus: number;
  }> = [
    {
      sectionKey: 'boxedWarning',
      sectionLabel: 'Boxed Warning (LOINC 34066-1)',
      text: sections.boxedWarning,
      priorityBonus: 500,
    },
    {
      sectionKey: 'warningsAndCautions',
      sectionLabel: 'Warnings and Precautions (LOINC 43685-7)',
      text: sections.warningsAndCautions,
      priorityBonus: 300,
    },
    {
      sectionKey: 'geriatricUse',
      sectionLabel: 'Geriatric Use (LOINC 34082-8)',
      text: sections.geriatricUse,
      priorityBonus: 250,
    },
  ];

  let best: ExtractedSpecialMatch | null = null;

  for (const sec of candidates) {
    if (!sec.text?.trim()) continue;
    for (const sentence of splitSentences(sec.text)) {
      const norm = normalizeText(sentence);
      const hasExplicitDementiaOrAlzheimer =
        /\b(alzheimer|dementia-related|dementia|demencia)\b/.test(norm);
      const hasElderlyCognitiveFallSedation =
        sec.sectionKey === 'geriatricUse' &&
        /\b(elderly|geriatric|older)\b/.test(norm) &&
        /\b(falls?|confusion|cognitive|delirium|sedation|somnolence|drowsiness|orthostatic|syncope|anticholinergic|mortality|over-?sedation)\b/.test(
          norm,
        );

      if (!hasExplicitDementiaOrAlzheimer && !hasElderlyCognitiveFallSedation) {
        continue;
      }

      // Evita frases puramente de eficacia sem aviso/risco ou texto generico sem contexto clinico
      const hasSafetyOrClinicalContext =
        /\b(mortality|death|fatal|risk|warning|contraindicat|not approved|caution|falls?|confusion|cognitive|delirium|sedation|somnolence|drowsiness|orthostatic|syncope|bradycardia|adverse|monitor|anticholinergic|dementia-related psychosis|alzheimer|elderly|geriatric)\b/.test(
          norm,
        );
      if (!hasSafetyOrClinicalContext) continue;

      const severity = classifySpecialSeverity(sec.sectionKey, sentence);
      const score =
        SEVERITY_RANK[severity] * 1000 +
        sec.priorityBonus +
        (hasExplicitDementiaOrAlzheimer ? 400 : 0) +
        Math.min(sentence.length, 200);

      if (!best || score > best.score) {
        best = {
          ruleType: 'alzheimer',
          sectionLabel: sec.sectionLabel,
          severity,
          score,
          excerpt: sentence.slice(0, 480),
          minAge: null,
          maxAge: null,
        };
      }
    }
  }

  return best;
}

function findBestTeaPediatricMatch(
  sections: OfficialLabelSections,
): ExtractedSpecialMatch | null {
  const candidates: Array<{
    sectionKey: keyof OfficialLabelSections;
    sectionLabel: string;
    text?: string;
    priorityBonus: number;
  }> = [
    {
      sectionKey: 'pediatricUse',
      sectionLabel: 'Pediatric Use (LOINC 34081-0)',
      text: sections.pediatricUse,
      priorityBonus: 500,
    },
    {
      sectionKey: 'boxedWarning',
      sectionLabel: 'Boxed Warning (LOINC 34066-1)',
      text: sections.boxedWarning,
      priorityBonus: 450,
    },
    {
      sectionKey: 'warningsAndCautions',
      sectionLabel: 'Warnings and Precautions (LOINC 43685-7)',
      text: sections.warningsAndCautions,
      priorityBonus: 250,
    },
  ];

  let best: ExtractedSpecialMatch | null = null;

  for (const sec of candidates) {
    if (!sec.text?.trim()) continue;
    for (const sentence of splitSentences(sec.text)) {
      const norm = normalizeText(sentence);
      const hasExplicitAutism = /\b(autistic|autism|autista|espectro autista)\b/.test(
        norm,
      );
      const hasPediatricSafetyWarning =
        (sec.sectionKey === 'pediatricUse' || sec.sectionKey === 'boxedWarning') &&
        /\b(pediatric|children|adolescents|infants|pediatric patients)\b/.test(
          norm,
        ) &&
        /\b(not been established|not approved|not recommended|contraindicated|suicid|hepatotoxicity|fatal|death|serious|severe|weight|growth|seizure|sedation|somnolence|hyperprolactinemia|adverse|caution|risk|safety and effectiveness|years of age)\b/.test(
          norm,
        );

      if (!hasExplicitAutism && !hasPediatricSafetyWarning) {
        continue;
      }

      const severity = classifySpecialSeverity(sec.sectionKey, sentence);
      const { minAge, maxAge } = extractAgeRangeFromSentence(sentence);
      const score =
        SEVERITY_RANK[severity] * 1000 +
        sec.priorityBonus +
        (hasExplicitAutism ? 600 : 0) +
        Math.min(sentence.length, 200);

      if (!best || score > best.score) {
        best = {
          ruleType: 'tea',
          sectionLabel: sec.sectionLabel,
          severity,
          score,
          excerpt: sentence.slice(0, 480),
          minAge,
          maxAge,
        };
      }
    }
  }

  return best;
}

/**
 * Passo 4 (extensao Prompt 18): Extracao deterministica de regras candidatas de
 * atencao especial (Doenca de Alzheimer e TEA infantil) a partir das secoes oficiais
 * das bulas em staging (openFDA / DailyMed). Zero modelos de linguagem (Regra 1).
 * Se o texto oficial nao sustentar regra para o grupo, nao cria regra.
 */
export async function extractSpecialAttentionRules(options: {
  repo: ImporterRepository;
  batchId: string;
}): Promise<{
  batch: StagingBatchRecord;
  safetyRuleCandidates: StagingSafetyRuleRecord[];
}> {
  const batchRecord = await options.repo.getStagingBatch(options.batchId);
  if (!batchRecord) {
    throw new Error(`Lote de staging nao encontrado: ${options.batchId}`);
  }

  const docs = await options.repo.listStagingDocuments(options.batchId);
  const normalizedMeds = await options.repo.listNormalizedMeds(options.batchId);
  const catalog = await options.repo.listMedications();

  const normalizedByRaw = new Map(
    normalizedMeds.map((m) => [normalizeText(m.rawName), m]),
  );

  const byKey = new Map<string, { record: StagingSafetyRuleRecord; score: number }>();

  for (const doc of docs) {
    const sections = doc.rawPayload.labelSections as
      | OfficialLabelSections
      | null
      | undefined;
    if (!sections) continue;

    const sourceNorm = normalizedByRaw.get(normalizeText(doc.medicationName));
    const catalogMed = sourceNorm?.catalogMedicationId
      ? catalog.find((m) => m.id === sourceNorm.catalogMedicationId)
      : catalog.find(
          (m) =>
            normalizeText(m.canonicalName) === normalizeText(doc.medicationName),
        );

    const medId = catalogMed?.id ?? null;
    const medRxcui = sourceNorm?.rxcui ?? catalogMed?.rxcui ?? null;
    const medAnvisa =
      sourceNorm?.anvisaRegistration ?? catalogMed?.anvisaRegistration ?? null;
    const medName =
      catalogMed?.canonicalName ?? sourceNorm?.canonicalName ?? doc.medicationName;

    const docRefBase =
      typeof doc.rawPayload.documentReference === 'string' &&
      doc.rawPayload.documentReference.trim()
        ? doc.rawPayload.documentReference.trim()
        : `${SOURCE_REGISTRY[doc.sourceKey].nome} (${doc.externalId})`;

    const matches: ExtractedSpecialMatch[] = [];
    const alz = findBestAlzheimerMatch(sections);
    if (alz) matches.push(alz);
    const tea = findBestTeaPediatricMatch(sections);
    if (tea) matches.push(tea);

    for (const m of matches) {
      const key = doc.commercialUseAllowed
        ? `${medId ?? normalizeText(medName)}:${m.ruleType}:commercial`
        : `${medId ?? normalizeText(medName)}:${m.ruleType}:${doc.sourceKey}`;

      const prev = byKey.get(key);
      if (prev && prev.score >= m.score) continue;

      const groupTitle =
        m.ruleType === 'alzheimer'
          ? 'Doença de Alzheimer / demência em idosos'
          : 'TEA / uso pediátrico em crianças';

      const summary =
        m.ruleType === 'alzheimer'
          ? `Atenção especial (${groupTitle}): bula oficial (${SOURCE_REGISTRY[doc.sourceKey].nome}, ${m.sectionLabel}) registra aviso de segurança relevante para ${medName}.`
          : `Atenção especial (${groupTitle}): bula oficial (${SOURCE_REGISTRY[doc.sourceKey].nome}, ${m.sectionLabel}) registra aviso pediátrico/TEA relevante para ${medName}.`;

      byKey.set(key, {
        score: m.score,
        record: {
          id: randomUUID(),
          batchId: options.batchId,
          medicationId: medId,
          medicationRxcui: medRxcui,
          medicationAnvisa: medAnvisa,
          medicationName: medName,
          ruleType: m.ruleType,
          severity: m.severity,
          minAge: m.minAge,
          maxAge: m.maxAge,
          matchValue:
            m.ruleType === 'alzheimer'
              ? 'doenca_alzheimer'
              : 'tea_transtorno_espectro_autista',
          summary,
          informativeNote:
            'Informação extraída de bula oficial em staging para revisão médica/farmacêutica. Este aplicativo apenas informa e alerta; converse com um médico ou farmacêutico antes de qualquer mudança no tratamento.',
          sourceKey: doc.sourceKey,
          sourceName: SOURCE_REGISTRY[doc.sourceKey].nome,
          sourceLicense: doc.sourceLicense,
          commercialUseAllowed: doc.commercialUseAllowed,
          documentReference: `${docRefBase} | Seção: ${m.sectionLabel}`,
          evidenceExcerpt: m.excerpt,
          baseVersion: batchRecord.targetVersion,
          validationStatus: 'pendente',
          validationErrors: [],
          requiresHumanReview: true,
        },
      });
    }
  }

  const safetyRuleCandidates = Array.from(byKey.values()).map((v) => v.record);
  await options.repo.saveSafetyRuleCandidates(safetyRuleCandidates);

  const batch = await options.repo.updateStagingBatchStatus(
    options.batchId,
    'candidatos_extraidos',
    {
      regras_atencao_especial_extraidas: safetyRuleCandidates.length,
      regras_alzheimer_extraidas: safetyRuleCandidates.filter(
        (r) => r.ruleType === 'alzheimer',
      ).length,
      regras_tea_extraidas: safetyRuleCandidates.filter(
        (r) => r.ruleType === 'tea',
      ).length,
    },
  );

  return { batch, safetyRuleCandidates };
}
