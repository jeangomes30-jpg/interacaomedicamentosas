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

function classifySeverityFromLabelExcerpt(excerpt: string): Severity {
  const norm = normalizeText(excerpt);
  if (
    /\b(grave|graves|contraindicad[oa]|contraindicated|severe|major|life-threatening|risco elevado|risco critico)\b/.test(
      norm,
    )
  ) {
    return 'grave';
  }
  if (
    /\b(moderad[oa]|moderate|monitorar|caution|precaucao|atencao|efeito aditivo)\b/.test(
      norm,
    )
  ) {
    return 'moderada';
  }
  return 'leve';
}

function extractEvidenceSentence(text: string, matchedToken: string): string {
  const sentences = text
    .split(/(?<=[.!?])\s+|\n+/)
    .map((s) => s.trim())
    .filter(Boolean);
  const normToken = normalizeText(matchedToken);

  for (const sentence of sentences) {
    if (normalizeText(sentence).includes(normToken)) {
      return sentence.slice(0, 360);
    }
  }
  return text.trim().slice(0, 360);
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
      return normToken.length >= 4 && normText.includes(normToken);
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

  const dedupeKeys = new Set<string>();
  const candidates: StagingCandidatePairRecord[] = [];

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

      const key = `${medA.id}:${medB.id}:${doc.sourceKey}`;
      if (dedupeKeys.has(key)) continue;
      dedupeKeys.add(key);

      const excerpt = extractEvidenceSentence(interactionText, matchedToken);
      const severity = classifySeverityFromLabelExcerpt(excerpt);

      candidates.push({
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
          'Informacao extraida de bula estruturada em staging. Consulte um medico ou farmaceutico antes de qualquer decisao.',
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
