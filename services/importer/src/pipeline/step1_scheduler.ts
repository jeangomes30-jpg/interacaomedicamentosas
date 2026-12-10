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
 * Extrai uma secao SPL DailyMed por codigo LOINC (ex.: 34073-7 Drug Interactions,
 * 34066-1 Boxed Warning, 43685-7 Warnings and Precautions, 34082-8 Geriatric Use,
 * 34081-0 Pediatric Use) respeitando secoes aninhadas e removendo tags XML.
 */
export function extractDailyMedSectionByLoinc(
  xml: string,
  loincCode: string,
): string {
  const escaped = loincCode.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const codeIdx = xml.search(
    new RegExp(`<code[^>]*code=["']${escaped}["'][^>]*\\/?>`, 'i'),
  );
  if (codeIdx < 0) return '';

  const openSectionIdx = xml.lastIndexOf('<section', codeIdx);
  if (openSectionIdx < 0) return '';

  const tagRegex = /<\/?section\b[^>]*>/gi;
  tagRegex.lastIndex = openSectionIdx;
  let depth = 0;
  let endIdx = -1;
  let match: RegExpExecArray | null;

  while ((match = tagRegex.exec(xml)) !== null) {
    if (match[0].startsWith('</')) {
      depth -= 1;
      if (depth === 0) {
        endIdx = match.index + match[0].length;
        break;
      }
    } else if (!match[0].endsWith('/>')) {
      depth += 1;
    }
  }

  const rawSection =
    endIdx > openSectionIdx
      ? xml.slice(openSectionIdx, endIdx)
      : xml.slice(openSectionIdx, openSectionIdx + 25000);

  return rawSection
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<\/(p|paragraph|item|tr|title|caption|section|list)>/gi, '. ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/\s+/g, ' ')
    .replace(/\.\s*\./g, '.')
    .trim();
}

/**
 * Extrai a secao SPL LOINC 34073-7 (DRUG INTERACTIONS SECTION) de um XML DailyMed
 * respeitando secoes aninhadas (<section> dentro de <section>) e removendo tags XML.
 */
export function extractDailyMedSection34073(xml: string): string {
  return extractDailyMedSectionByLoinc(xml, '34073-7');
}

/**
 * Adaptador HTTP para openFDA Drug Labeling (secao drug_interactions).
 * Chave opcional OPENFDA_API_KEY lida exclusivamente via variavel de ambiente (Regra 7).
 */
export function createOpenFdaAdapter(options: {
  searchQuery: string;
  limit?: number;
  apiKey?: string | null;
  canonicalNameHint?: string;
  activeIngredientHint?: string;
  synonymsHint?: string[];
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
      const response = await fetch(url, { signal: AbortSignal.timeout(25000) });
      if (!response.ok) {
        throw new Error(`openFDA retornou HTTP ${response.status} para "${options.searchQuery}"`);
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
        const readSection = (field: string): string | undefined => {
          const val = entry[field];
          if (!Array.isArray(val) || val.length === 0) return undefined;
          const joined = val.map(String).join('\n').trim();
          return joined || undefined;
        };
        const labelSections = {
          boxedWarning: readSection('boxed_warning'),
          warningsAndCautions:
            readSection('warnings_and_cautions') ?? readSection('warnings'),
          geriatricUse: readSection('geriatric_use'),
          pediatricUse: readSection('pediatric_use'),
          indicationsAndUsage: readSection('indications_and_usage'),
        };
        const externalId = String(entry.id ?? `openfda-${idx}`);
        const effectiveTime = entry.effective_time
          ? `effective_time=${String(entry.effective_time)}`
          : 'sem_data';
        const setId = entry.set_id ? `set_id=${String(entry.set_id)}` : '';

        const synonyms = Array.from(
          new Set(
            [
              ...(options.synonymsHint ?? []),
              ...genericNames,
              ...brandNames,
            ]
              .map((s) => s.trim())
              .filter(Boolean),
          ),
        );

        return {
          sourceKey: 'openfda_label',
          sourceUrl: SOURCE_REGISTRY.openfda_label.baseUrl,
          externalId,
          documentReference: `openFDA Drug Label id=${externalId}${setId ? ` (${setId}, ${effectiveTime})` : ` (${effectiveTime})`}`,
          medicationName:
            options.canonicalNameHint ??
            genericNames[0] ??
            brandNames[0] ??
            'desconhecido',
          activeIngredient:
            options.activeIngredientHint ?? genericNames[0] ?? brandNames[0],
          synonyms,
          labelSections,
          drugInteractionsText: interactionSections.join('\n'),
          rawPayload: {
            id: entry.id ?? null,
            set_id: entry.set_id ?? null,
            effective_time: entry.effective_time ?? null,
            openfda: {
              generic_name: genericNames,
              brand_name: brandNames,
              rxcui: Array.isArray(openfda.rxcui) ? openfda.rxcui.slice(0, 10) : [],
            },
          },
        };
      });
    },
  };
}

/**
 * Adaptador HTTP para DailyMed SPL (secao LOINC 34073-7 Drug Interactions).
 * Quando o endpoint de listagem nao traz o texto da secao, busca o XML oficial do SPL
 * e extrai deterministicamente a secao LOINC 34073-7.
 */
export function createDailyMedAdapter(options: {
  drugName: string;
  pageSize?: number;
  canonicalNameHint?: string;
  activeIngredientHint?: string;
  synonymsHint?: string[];
  fetchXml?: boolean;
  firstWithInteractionsOnly?: boolean;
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
      const response = await fetch(url, { signal: AbortSignal.timeout(25000) });
      if (!response.ok) {
        throw new Error(`DailyMed retornou HTTP ${response.status} para "${options.drugName}"`);
      }
      const data = (await response.json()) as {
        data?: Array<Record<string, unknown>>;
      };
      const items = data.data ?? [];
      const documents: RawCollectedDocument[] = [];

      for (let idx = 0; idx < items.length; idx++) {
        const entry = items[idx];
        const setid = String(entry.setid ?? `dailymed-${idx}`);
        let interactionsText = String(entry.drug_interactions_section ?? '');
        let labelSections:
          | {
              boxedWarning?: string;
              warningsAndCautions?: string;
              geriatricUse?: string;
              pediatricUse?: string;
              indicationsAndUsage?: string;
            }
          | undefined;

        if (!interactionsText.trim() && options.fetchXml !== false && entry.setid) {
          const xmlUrl = `${SOURCE_REGISTRY.dailymed_spl.baseUrl}/${encodeURIComponent(setid)}.xml`;
          assertAllowedSourceUrl(xmlUrl);
          const xmlResponse = await fetch(xmlUrl, {
            signal: AbortSignal.timeout(25000),
          });
          if (!xmlResponse.ok) {
            throw new Error(
              `DailyMed SPL XML retornou HTTP ${xmlResponse.status} para setid=${setid}`,
            );
          }
          const xmlText = await xmlResponse.text();
          interactionsText = extractDailyMedSection34073(xmlText);
          labelSections = {
            boxedWarning: extractDailyMedSectionByLoinc(xmlText, '34066-1') || undefined,
            warningsAndCautions:
              extractDailyMedSectionByLoinc(xmlText, '43685-7') ||
              extractDailyMedSectionByLoinc(xmlText, '34071-1') ||
              undefined,
            geriatricUse: extractDailyMedSectionByLoinc(xmlText, '34082-8') || undefined,
            pediatricUse: extractDailyMedSectionByLoinc(xmlText, '34081-0') || undefined,
            indicationsAndUsage:
              extractDailyMedSectionByLoinc(xmlText, '34067-9') || undefined,
          };
        }

        const hasAnySpecialSection = Boolean(
          labelSections &&
            (labelSections.boxedWarning ||
              labelSections.geriatricUse ||
              labelSections.pediatricUse ||
              labelSections.warningsAndCautions),
        );

        if (
          options.firstWithInteractionsOnly &&
          !interactionsText.trim() &&
          !hasAnySpecialSection
        ) {
          continue;
        }

        documents.push({
          sourceKey: 'dailymed_spl',
          sourceUrl: SOURCE_REGISTRY.dailymed_spl.baseUrl,
          externalId: setid,
          documentReference: `DailyMed SPL setid=${setid} (publicado=${String(entry.published_date ?? 'sem_data')}, versao=${String(entry.spl_version ?? 'n/a')})`,
          medicationName:
            options.canonicalNameHint ?? String(entry.title ?? options.drugName),
          activeIngredient: options.activeIngredientHint ?? options.drugName,
          synonyms: Array.from(
            new Set(
              [...(options.synonymsHint ?? []), options.drugName]
                .map((s) => s.trim())
                .filter(Boolean),
            ),
          ),
          labelSections,
          drugInteractionsText: interactionsText,
          rawPayload: {
            setid,
            title: entry.title ?? null,
            spl_version: entry.spl_version ?? null,
            published_date: entry.published_date ?? null,
            loinc_section: '34073-7',
          },
        });

        if (
          options.firstWithInteractionsOnly &&
          (interactionsText.trim() || hasAnySpecialSection)
        ) {
          break;
        }
      }

      return documents;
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
