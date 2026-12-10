import {
  assertAllowedSourceUrl,
  SOURCE_REGISTRY,
  type StagingSourceKey,
} from '../sources/policy.js';
import type { RawCollectedDocument } from './types.js';

export interface SourceCollectorAdapter {
  sourceKey: StagingSourceKey;
  sourceUrl: string;
  collect(): Promise<RawCollectedDocument[]>;
}

export interface ScheduledCollectionResult {
  trigger: string;
  collectedAt: string;
  documents: RawCollectedDocument[];
  sourcesUsed: StagingSourceKey[];
}

/**
 * Passo 1: Coleta agendada.
 * Bloqueia previamente qualquer tentativa de usar fontes proibidas
 * (API de interacoes do RxNav descontinuada ou verificador do site DrugBank aposentado).
 */
export async function runScheduledCollection(options: {
  adapters: SourceCollectorAdapter[];
  trigger?: string;
}): Promise<ScheduledCollectionResult> {
  const trigger = options.trigger ?? 'cron:0 3 * * 0';
  const documents: RawCollectedDocument[] = [];
  const sourcesUsed: StagingSourceKey[] = [];

  for (const adapter of options.adapters) {
    assertAllowedSourceUrl(adapter.sourceUrl);
    const docs = await adapter.collect();
    for (const doc of docs) {
      assertAllowedSourceUrl(doc.sourceUrl);
      documents.push(doc);
    }
    sourcesUsed.push(adapter.sourceKey);
  }

  return {
    trigger,
    collectedAt: new Date().toISOString(),
    documents,
    sourcesUsed,
  };
}

/**
 * Adaptador HTTP para openFDA Drug Labeling (secao drug_interactions).
 * Chave opcional OPENFDA_API_KEY lida exclusivamente via variavel de ambiente (Regra 7).
 */
export function createOpenFdaAdapter(options: {
  searchQuery: string;
  limit?: number;
  apiKey?: string | null;
}): SourceCollectorAdapter {
  const limit = options.limit ?? 10;
  const params = new URLSearchParams({
    search: options.searchQuery,
    limit: String(limit),
  });
  if (options.apiKey) {
    params.set('api_key', options.apiKey);
  }
  const url = `${SOURCE_REGISTRY.openfda_label.baseUrl}?${params.toString()}`;
  assertAllowedSourceUrl(url);

  return {
    sourceKey: 'openfda_label',
    sourceUrl: url,
    async collect(): Promise<RawCollectedDocument[]> {
      const response = await fetch(url);
      if (!response.ok) {
        throw new Error(`openFDA retornou HTTP ${response.status}`);
      }
      const data = (await response.json()) as {
        results?: Array<Record<string, unknown>>;
      };
      const results = data.results ?? [];

      return results.map((entry, idx) => {
        const openfda = (entry.openfda as Record<string, unknown> | undefined) ?? {};
        const genericNames = Array.isArray(openfda.generic_name)
          ? openfda.generic_name.map(String)
          : [];
        const brandNames = Array.isArray(openfda.brand_name)
          ? openfda.brand_name.map(String)
          : [];
        const interactionSections = Array.isArray(entry.drug_interactions)
          ? entry.drug_interactions.map(String)
          : [];

        return {
          sourceKey: 'openfda_label',
          sourceUrl: SOURCE_REGISTRY.openfda_label.baseUrl,
          externalId: String(entry.id ?? `openfda-${idx}`),
          medicationName: brandNames[0] ?? genericNames[0] ?? 'desconhecido',
          activeIngredient: genericNames[0],
          drugInteractionsText: interactionSections.join('\n'),
          rawPayload: entry,
        };
      });
    },
  };
}

/**
 * Adaptador HTTP para DailyMed SPL (secao LOINC 34073-7 Drug Interactions).
 */
export function createDailyMedAdapter(options: {
  drugName: string;
  pageSize?: number;
}): SourceCollectorAdapter {
  const params = new URLSearchParams({
    drug_name: options.drugName,
    pagesize: String(options.pageSize ?? 5),
  });
  const url = `${SOURCE_REGISTRY.dailymed_spl.baseUrl}.json?${params.toString()}`;
  assertAllowedSourceUrl(url);

  return {
    sourceKey: 'dailymed_spl',
    sourceUrl: url,
    async collect(): Promise<RawCollectedDocument[]> {
      const response = await fetch(url);
      if (!response.ok) {
        throw new Error(`DailyMed retornou HTTP ${response.status}`);
      }
      const data = (await response.json()) as {
        data?: Array<Record<string, unknown>>;
      };
      const items = data.data ?? [];
      return items.map((entry, idx) => ({
        sourceKey: 'dailymed_spl',
        sourceUrl: SOURCE_REGISTRY.dailymed_spl.baseUrl,
        externalId: String(entry.setid ?? `dailymed-${idx}`),
        medicationName: String(entry.title ?? options.drugName),
        drugInteractionsText: String(entry.drug_interactions_section ?? ''),
        rawPayload: entry,
      }));
    },
  };
}

/**
 * Agendador simples baseado em intervalo para execucao periodica da coleta.
 */
export function startImportSchedule(options: {
  intervalMs: number;
  onTick: () => Promise<void>;
}): { stop: () => void } {
  const timer = setInterval(() => {
    void options.onTick();
  }, options.intervalMs);
  timer.unref();
  return {
    stop() {
      clearInterval(timer);
    },
  };
}
