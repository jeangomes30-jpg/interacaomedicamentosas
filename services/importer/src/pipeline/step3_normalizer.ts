import { randomUUID } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import {
  assertAllowedSourceUrl,
  isCommercialPublicationAllowed,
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
  activeIngredientPt?: string | null;
  productName?: string | null;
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

async function downloadBufferWithRanges(
  url: string,
  timeoutMs: number,
  concurrency = 10,
): Promise<Buffer> {
  const head = await fetch(url, {
    method: 'HEAD',
    signal: AbortSignal.timeout(20000),
  });
  if (!head.ok) {
    throw new Error(`ANVISA Dados Abertos HEAD retornou HTTP ${head.status}`);
  }
  const totalBytes = Number.parseInt(head.headers.get('content-length') ?? '0', 10);
  const acceptRanges = (head.headers.get('accept-ranges') ?? '').toLowerCase();

  if (!totalBytes || acceptRanges !== 'bytes' || totalBytes <= 1024 * 1024) {
    const response = await fetch(url, { signal: AbortSignal.timeout(timeoutMs) });
    if (!response.ok) {
      throw new Error(`ANVISA Dados Abertos retornou HTTP ${response.status}`);
    }
    return Buffer.from(await response.arrayBuffer());
  }

  const chunkSize = 1024 * 1024; // 1 MB por faixa
  const ranges: Array<{ idx: number; start: number; end: number }> = [];
  for (let start = 0, idx = 0; start < totalBytes; start += chunkSize, idx++) {
    ranges.push({
      idx,
      start,
      end: Math.min(start + chunkSize - 1, totalBytes - 1),
    });
  }

  const chunks: Buffer[] = new Array(ranges.length);
  let cursor = 0;

  async function worker() {
    while (cursor < ranges.length) {
      const current = ranges[cursor++];
      let lastErr: unknown;
      for (let attempt = 1; attempt <= 2; attempt++) {
        try {
          const res = await fetch(url, {
            headers: { Range: `bytes=${current.start}-${current.end}` },
            signal: AbortSignal.timeout(60000),
          });
          if (!res.ok && res.status !== 206) {
            throw new Error(`HTTP ${res.status}`);
          }
          chunks[current.idx] = Buffer.from(await res.arrayBuffer());
          lastErr = null;
          break;
        } catch (err) {
          lastErr = err;
        }
      }
      if (lastErr) {
        throw lastErr;
      }
    }
  }

  const workerCount = Math.min(concurrency, ranges.length);
  await Promise.all(Array.from({ length: workerCount }, () => worker()));
  return Buffer.concat(chunks);
}

/**
 * Resolvedor oficial da base aberta da ANVISA (DADOS_ABERTOS_MEDICAMENTOS.csv).
 * Indexa apenas registros com SITUACAO_REGISTRO = "Ativo" por principio ativo.
 */
export async function createAnvisaOpenDataResolver(options?: {
  csvUrl?: string;
  cacheFilePath?: string;
  timeoutMs?: number;
  termAliases?: Record<string, string[]>;
}): Promise<(name: string, hintRegistration?: string | null) => Promise<AnvisaLookupResult>> {
  const url =
    options?.csvUrl ??
    `${SOURCE_REGISTRY.anvisa_registry.baseUrl}/dados/DADOS_ABERTOS_MEDICAMENTOS.csv`;
  assertAllowedSourceUrl(url);

  let buffer: Buffer;
  if (options?.cacheFilePath && existsSync(options.cacheFilePath)) {
    buffer = readFileSync(options.cacheFilePath);
  } else {
    buffer = await downloadBufferWithRanges(url, options?.timeoutMs ?? 240000, 10);
    if (options?.cacheFilePath) {
      mkdirSync(dirname(options.cacheFilePath), { recursive: true });
      writeFileSync(options.cacheFilePath, buffer);
    }
  }
  const text = buffer.toString('latin1');
  const lines = text.split(/\r?\n/);

  interface AnvisaRow {
    registration: string;
    productName: string;
    activeIngredient: string;
  }

  const byIngredient = new Map<string, AnvisaRow>();
  const allActiveRows: AnvisaRow[] = [];

  for (let i = 1; i < lines.length; i++) {
    const line = lines[i];
    if (!line || !line.includes(';')) continue;
    const cols = line.split(';').map((c) => c.replace(/^"|"$/g, '').trim());
    // TIPO_PRODUTO(0);NOME_PRODUTO(1);DATA_FINALIZACAO(2);CATEGORIA(3);NUMERO_REGISTRO(4);...;SITUACAO_REGISTRO(9);PRINCIPIO_ATIVO(10)
    if (cols.length < 11) continue;
    if (normalizeText(cols[9]) !== 'ativo') continue;
    const reg = normalizeAnvisaRegistration(cols[4]);
    const principio = cols[10];
    if (!reg || !principio) continue;
    // Priorizar monodrogas (sem virgula / +) para evitar registro de associacao
    if (principio.includes(',') || principio.includes('+')) continue;

    const normPrincipio = normalizeText(principio);
    const row: AnvisaRow = {
      registration: reg,
      productName: cols[1],
      activeIngredient: principio,
    };
    if (!byIngredient.has(normPrincipio)) {
      byIngredient.set(normPrincipio, row);
      allActiveRows.push(row);
    }
  }

  const aliases = options?.termAliases ?? {};

  return async (
    name: string,
    hintRegistration?: string | null,
  ): Promise<AnvisaLookupResult> => {
    const hint = normalizeAnvisaRegistration(hintRegistration);
    if (hint) {
      return { anvisaRegistration: hint };
    }

    const candidatesToCheck = [
      normalizeText(name),
      ...(aliases[normalizeText(name)] ?? []).map(normalizeText),
    ].filter(Boolean);

    for (const term of candidatesToCheck) {
      const exact = byIngredient.get(term);
      if (exact) {
        return {
          anvisaRegistration: exact.registration,
          activeIngredientPt: exact.activeIngredient,
          productName: exact.productName,
        };
      }
      const prefix = allActiveRows.find((r) => {
        const p = normalizeText(r.activeIngredient);
        return (
          p === term ||
          p.startsWith(`${term} `) ||
          p.endsWith(` ${term}`) ||
          p.includes(` ${term} `)
        );
      });
      if (prefix) {
        return {
          anvisaRegistration: prefix.registration,
          activeIngredientPt: prefix.activeIngredient,
          productName: prefix.productName,
        };
      }
    }

    return { anvisaRegistration: null };
  };
}

/**
 * Passo 3: Normalizacao por RxNorm (rxcui) e registro ANVISA.
 */
export async function normalizeStagedMedications(options: {
  repo: ImporterRepository;
  batchId: string;
  resolvers: NormalizationResolvers;
  upsertMissingFromOfficialSources?: boolean;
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
    const rawSynonyms = Array.isArray(doc.rawPayload.synonyms)
      ? doc.rawPayload.synonyms.map(String).filter(Boolean)
      : [];

    const rxPrimary = await options.resolvers.resolveRxNorm(doc.medicationName);
    const rx =
      rxPrimary.rxcui || normalizeText(activeIngredient) === normalizeText(doc.medicationName)
        ? rxPrimary
        : await options.resolvers.resolveRxNorm(activeIngredient);

    const anvisa = await options.resolvers.resolveAnvisa(
      doc.medicationName,
      hintAnvisa,
    );
    const cleanAnvisa = normalizeAnvisaRegistration(
      anvisa.anvisaRegistration ?? hintAnvisa,
    );

    let catalogMatch = matchCatalogMedication(
      doc.medicationName,
      activeIngredient,
      rx.rxcui,
      catalog,
    );

    if (
      !catalogMatch &&
      options.upsertMissingFromOfficialSources &&
      doc.commercialUseAllowed &&
      isCommercialPublicationAllowed(doc.sourceKey) &&
      (rx.rxcui || cleanAnvisa)
    ) {
      const mergedSynonyms = Array.from(
        new Set(
          [
            ...rawSynonyms,
            activeIngredient,
            rx.normalizedName ?? '',
            anvisa.activeIngredientPt ?? '',
            anvisa.productName ?? '',
          ]
            .map((s) => s.trim())
            .filter(
              (s) =>
                s.length >= 3 &&
                normalizeText(s) !== normalizeText(doc.medicationName),
            ),
        ),
      );

      catalogMatch = await options.repo.upsertCatalogMedication({
        canonicalName: doc.medicationName,
        activeIngredient: anvisa.activeIngredientPt ?? activeIngredient,
        synonyms: mergedSynonyms,
        rxcui: rx.rxcui,
        anvisaRegistration: cleanAnvisa,
      });
      catalog.push(catalogMatch);
    } else if (catalogMatch && (rx.rxcui || cleanAnvisa)) {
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
