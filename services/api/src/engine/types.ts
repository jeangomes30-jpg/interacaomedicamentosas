/**
 * Tipos do motor isolado de interacoes medicamentosas.
 * Este modulo NAO possui acesso a internet, banco ou modelos de linguagem (Regra 1).
 */

export type InteractionSeverity = 'grave' | 'moderada' | 'leve' | 'nenhuma';
export type KnownSeverity = 'grave' | 'moderada' | 'leve';
export type SafetyRuleType =
  | 'idade'
  | 'alergia'
  | 'gestacao'
  | 'rim'
  | 'figado'
  | 'alzheimer'
  | 'tea';

export type SpecialAttentionGroup = 'alzheimer' | 'tea';

export type EngineResultItemType =
  | 'par_medicamentos'
  | 'regra_alergia'
  | 'regra_gestacao'
  | 'regra_rim'
  | 'regra_figado'
  | 'regra_idade';

export const NO_KNOWN_INTERACTION_MESSAGE = 'sem interação conhecida nesta base';

export const INFORMATIVE_DISCLAIMER =
  'Este aplicativo apenas informa e alerta com base em nossa base estruturada. Nunca diagnostica, prescreve ou manda parar, trocar ou ajustar qualquer medicamento. Em caso de duvida, consulte um medico ou farmaceutico.';

export const SEVERITY_RANK: Record<InteractionSeverity, number> = {
  grave: 0,
  moderada: 1,
  leve: 2,
  nenhuma: 3,
};

export interface KnowledgeBaseMetadata {
  fonte: string;
  versao: string;
}

export interface EngineMedication {
  id: number;
  canonicalName: string;
  activeIngredient: string;
  synonyms: string[];
}

export interface EngineHealthProfile {
  id: string;
  apelido: string;
  idade: number | null;
  alergias: string[];
  condicoes: string[];
  gestanteOuLactante: 'nao' | 'gestante' | 'lactante' | 'nao_informado';
}

export interface StructuredDrugInteraction {
  id: number;
  medicationAId: number;
  medicationBId: number;
  severity: KnownSeverity;
  summary: string;
  informativeNote: string;
  sourceName: string;
  baseVersion: string;
  isActive: boolean;
}

export interface StructuredSafetyRule {
  id: number;
  medicationId: number;
  ruleType: SafetyRuleType;
  severity: KnownSeverity;
  minAge: number | null;
  maxAge: number | null;
  matchValue: string | null;
  summary: string;
  informativeNote: string;
  sourceName: string;
  baseVersion: string;
  isActive: boolean;
}

export interface EngineEvaluationInput {
  profile: EngineHealthProfile;
  medications: EngineMedication[];
  interactions: StructuredDrugInteraction[];
  safetyRules: StructuredSafetyRule[];
  knowledgeBase: KnowledgeBaseMetadata;
}

export interface EngineResultMedicationRef {
  id: number;
  nome_canonico: string;
  principio_ativo: string;
}

export interface EngineResultItem {
  tipo: EngineResultItemType;
  gravidade: InteractionSeverity;
  encontrada: boolean;
  medicamentos: EngineResultMedicationRef[];
  mensagem: string;
  nota_informativa: string;
  regra_aplicada?: {
    tipo: SafetyRuleType;
    criterio: string;
  };
  fonte: string;
  versao_base: string;
}

export interface SpecialAttentionItem {
  grupo: SpecialAttentionGroup;
  grupo_rotulo: string;
  medicamento: EngineResultMedicationRef;
  gravidade: KnownSeverity;
  resumo: string;
  nota_informativa: string;
  criterio: string;
  source_name: string;
  base_version: string;
  fonte: string;
  versao_base: string;
}

export interface EngineEvaluationResult {
  aviso_informativo: string;
  base_conhecimento: KnowledgeBaseMetadata;
  alertas_graves_bloqueados: false;
  resumo: {
    total_medicamentos: number;
    total_pares_avaliados: number;
    graves: number;
    moderadas: number;
    leves: number;
    sem_interacao_conhecida: number;
    alertas_perfil: number;
    atencao_especial: number;
  };
  atencao_especial: SpecialAttentionItem[];
  itens: EngineResultItem[];
}
