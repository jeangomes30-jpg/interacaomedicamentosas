import { randomUUID } from 'node:crypto';
import {
  assertAllowedSourceUrl,
  SOURCE_REGISTRY,
} from '../sources/policy.js';
import type {
  CatalogMedication,
  ImporterRepository,
  StagingBatchRecord,
  StagingNormalizedMedRecord,
} from './types.js';

export interface RxNormLookupResult {
  rxcui: string | null;
  normalizedName?: string;
}

export interface AnvisaLookupResult {
  anvisaRegistration: string | null;
}

export interface NormalizationResolvers {
  /**
   * Normalizacao RxNorm (SOMENTE rxcui/conceitos — NUNCA API de interacoes do RxNav!).
   */
  resolveRxNorm: (name: string) => Promise<RxNormLookupResult>;
  /**
   * Normalizacao por registro sanitario ANVISA (9 a 13 digitos).
   */
  resolveAnvisa: (
    name: string,
    hintRegistration?: string | null,
  ) => Promise<AnvisaLookupResult>;
}

const ANVISA_REGISTRATION_REGEX = /^\d{9,13}$/;

export function normalizeAnvisaRegistration(raw?: string | null): string | null {
  if (!raw) return null;
  const digits = raw.replace(/\D/g, '');
  return ANVISA_REGISTRATION_REGEX.test(digits) ? digits : null;
}

function normalizeText(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();
}

function matchCatalogMedication(
  rawName: string,
  activeIngredient: string,
  rxcui: string | null,
  catalog: CatalogMedication[],
): CatalogMedication | null {
  if (rxcui) {
    const byRxcui = catalog.find((m) => m.rxcui === rxcui);
    if (byRxcui) return byRxcui;
  }

  const normName = normalizeText(rawName);
  const normIng = normalizeText(activeIngredient);

  for (const med of catalog) {
    const tokens = [
      med.canonicalName,
      med.activeIngredient,
      ...med.synonyms,
    ].map(normalizeText);

    if (
      tokens.some(
        (t) =>
          t === normName ||
          (normIng && t === normIng) ||
          (normName.length >= 4 && (t.includes(normName) || normName.includes(t))),
      )
    ) {
      return med;
    }
  }

  return null;
}

/**
 * Resolvedor HTTP oficial do RxNorm para normalizacao de conceitos (rxcui).
 * Nunca chama /REST/interaction (API de interacoes descontinuada).
 */
export function createHttpRxNormResolver(): (
  name: string,
) => Promise<RxNormLookupResult> {
  return async (name: string): Promise<RxNormLookupResult> => {
    const url = `${SOURCE_REGISTRY.rxnorm_normalizer.baseUrl}?name=${encodeURIComponent(name)}`;
    assertAllowedSourceUrl(url);
    const response = await fetch(url);
    if (!response.ok) {
      return { rxcui: null };
    }
    const data = (await response.json()) as {
      idGroup?: { rxnormId?: string[]; name?: string };
    };
    const rxcui = data.idGroup?.rxnormId?.[0] ?? null;
    return { rxcui, normalizedName: data.idGroup?.name };
  };
}

/**
 * Passo 3: Normalizacao por RxNorm (rxcui) e registro ANVISA.
 */
export async function normalizeStagedMedications(options: {
  repo: ImporterRepository;
  batchId: string;
  resolvers: NormalizationResolvers;
}): Promise<{
  batch: StagingBatchRecord;
  normalizedMeds: StagingNormalizedMedRecord[];
}> {
  const stagedDocs = await options.repo.listStagingDocuments(options.batchId);
  const catalog = await options.repo.listMedications();
  const normalizedMeds: StagingNormalizedMedRecord[] = [];
  const seenNames = new Set<string>();

  for (const doc of stagedDocs) {
    const key = normalizeText(doc.medicationName);
    if (seenNames.has(key)) continue;
    seenNames.add(key);

    const activeIngredient =
      typeof doc.rawPayload.activeIngredient === 'string' &&
      doc.rawPayload.activeIngredient.trim()
        ? doc.rawPayload.activeIngredient.trim()
        : doc.medicationName;
    const hintAnvisa =
      typeof doc.rawPayload.anvisaRegistration === 'string'
        ? doc.rawPayload.anvisaRegistration
        : null;

    const rx = await options.resolvers.resolveRxNorm(doc.medicationName);
    const anvisa = await options.resolvers.resolveAnvisa(
      doc.medicationName,
      hintAnvisa,
    );
    const cleanAnvisa = normalizeAnvisaRegistration(
      anvisa.anvisaRegistration ?? hintAnvisa,
    );

    const catalogMatch = matchCatalogMedication(
      doc.medicationName,
      activeIngredient,
      rx.rxcui,
      catalog,
    );

    if (catalogMatch && (rx.rxcui || cleanAnvisa)) {
      await options.repo.updateMedicationIdentifiers(
        catalogMatch.id,
        rx.rxcui,
        cleanAnvisa,
      );
    }

    const rxcuiFinal = rx.rxcui ?? catalogMatch?.rxcui ?? null;
    const anvisaFinal = cleanAnvisa ?? catalogMatch?.anvisaRegistration ?? null;

    const normalizationStatus: 'normalizado' | 'parcial' | 'nao_normalizado' =
      rxcuiFinal && anvisaFinal && catalogMatch
        ? 'normalizado'
        : rxcuiFinal || anvisaFinal || catalogMatch
          ? 'parcial'
          : 'nao_normalizado';

    normalizedMeds.push({
      id: randomUUID(),
      batchId: options.batchId,
      rawName: doc.medicationName,
      canonicalName: catalogMatch?.canonicalName ?? rx.normalizedName ?? doc.medicationName,
      activeIngredient: catalogMatch?.activeIngredient ?? activeIngredient,
      rxcui: rxcuiFinal,
      anvisaRegistration: anvisaFinal,
      normalizationStatus,
      catalogMedicationId: catalogMatch?.id ?? null,
    });
  }

  await options.repo.saveNormalizedMeds(normalizedMeds);
  const batch = await options.repo.updateStagingBatchStatus(
    options.batchId,
    'normalizado',
    {
      medicamentos_normalizados: normalizedMeds.filter(
        (m) => m.normalizationStatus === 'normalizado',
      ).length,
      medicamentos_parciais: normalizedMeds.filter(
        (m) => m.normalizationStatus === 'parcial',
      ).length,
    },
  );

  return { batch, normalizedMeds };
}
