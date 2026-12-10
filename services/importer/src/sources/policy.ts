/**
 * Politica oficial de fontes de dados do pipeline de importacao.
 *
 * Restricoes obrigatorias:
 * 1. NAO utilizar a API de interacoes do RxNav (descontinuada pela NLM).
 *    RxNorm e utilizado SOMENTE para normalizacao de conceitos/nomes (rxcui).
 * 2. NAO utilizar o verificador do site do DrugBank (aposentado).
 * 3. DrugBank aberto entra SOMENTE como fonte de pesquisa, explicitamente
 *    sinalizado com licenca CC BY-NC, proibido para uso comercial e bloqueado
 *    de promocao para producao.
 */

export type StagingSourceKey = 'openfda_label' | 'dailymed_spl' | 'drugbank_open';

export interface DataSourcePolicy {
  key: string;
  nome: string;
  baseUrl: string;
  license: string;
  commercialUseAllowed: boolean;
  productionPublishAllowed: boolean;
  researchOnly: boolean;
  finalidade: string;
}

export const SOURCE_REGISTRY: Record<
  StagingSourceKey | 'rxnorm_normalizer' | 'anvisa_registry',
  DataSourcePolicy
> = {
  openfda_label: {
    key: 'openfda_label',
    nome: 'openFDA Drug Labeling',
    baseUrl: 'https://api.fda.gov/drug/label.json',
    license: 'Public Domain (CC0 1.0)',
    commercialUseAllowed: true,
    productionPublishAllowed: true,
    researchOnly: false,
    finalidade: 'Coleta de secoes drug_interactions de bulas estruturadas.',
  },
  dailymed_spl: {
    key: 'dailymed_spl',
    nome: 'DailyMed SPL (NLM)',
    baseUrl: 'https://dailymed.nlm.nih.gov/dailymed/services/v2/spls',
    license: 'Public Domain (NLM/NIH)',
    commercialUseAllowed: true,
    productionPublishAllowed: true,
    researchOnly: false,
    finalidade: 'Coleta de secoes SPL LOINC 34073-7 (Drug Interactions).',
  },
  rxnorm_normalizer: {
    key: 'rxnorm_normalizer',
    nome: 'RxNorm Concept Normalizer (NLM)',
    baseUrl: 'https://rxnav.nlm.nih.gov/REST/rxcui.json',
    license: 'Public Domain / UMLS RxNorm',
    commercialUseAllowed: true,
    productionPublishAllowed: true,
    researchOnly: false,
    finalidade:
      'Normalizacao de nomes e principios ativos para RxCUI. Nunca usa /REST/interaction (descontinuado).',
  },
  anvisa_registry: {
    key: 'anvisa_registry',
    nome: 'Registro ANVISA (Dados Abertos)',
    baseUrl: 'https://dados.anvisa.gov.br',
    license: 'Dados Abertos Governamentais (Brasil)',
    commercialUseAllowed: true,
    productionPublishAllowed: true,
    researchOnly: false,
    finalidade: 'Normalizacao de registro sanitario brasileiro (ANVISA).',
  },
  drugbank_open: {
    key: 'drugbank_open',
    nome: 'DrugBank Open Data (Pesquisa Apenas)',
    baseUrl: 'https://go.drugbank.com/releases/latest#open-data',
    // SINALIZACAO OBRIGATORIA DE LICENCA: CC BY-NC — SEM USO COMERCIAL
    license: 'CC BY-NC 4.0',
    commercialUseAllowed: false,
    productionPublishAllowed: false,
    researchOnly: true,
    finalidade:
      'USO EXCLUSIVO DE PESQUISA (licenca CC BY-NC, sem uso comercial). Bloqueado para publicacao em producao. Verificador web do DrugBank aposentado e proibido.',
  },
};

export const FORBIDDEN_ENDPOINTS: ReadonlyArray<{
  pattern: RegExp;
  reason: string;
}> = [
  {
    pattern: /rxnav\.nlm\.nih\.gov\/REST\/interaction/i,
    reason: 'API de interacoes do RxNav foi descontinuada e e proibida.',
  },
  {
    pattern: /drugbank\.com\/drug-interaction-checker/i,
    reason: 'Verificador do site do DrugBank foi aposentado e e proibido.',
  },
];

export class ForbiddenSourceError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ForbiddenSourceError';
  }
}

export class NonCommercialLicenseError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'NonCommercialLicenseError';
  }
}

export class StagingGateError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'StagingGateError';
  }
}

export function assertAllowedSourceUrl(url: string): void {
  for (const rule of FORBIDDEN_ENDPOINTS) {
    if (rule.pattern.test(url)) {
      throw new ForbiddenSourceError(
        `Fonte proibida bloqueada (${url}): ${rule.reason}`,
      );
    }
  }
}

export function isCommercialPublicationAllowed(sourceKey: StagingSourceKey): boolean {
  const policy = SOURCE_REGISTRY[sourceKey];
  return (
    policy.commercialUseAllowed === true &&
    policy.productionPublishAllowed === true &&
    policy.researchOnly === false
  );
}
