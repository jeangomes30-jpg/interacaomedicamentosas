import { randomUUID } from 'node:crypto';
import type {
  CatalogMedication,
  ImporterRepository,
  Severity,
  StagingBatchRecord,
  StagingCandidatePairRecord,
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
