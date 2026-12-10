export type PlanCode = 'gratuito' | 'premium' | 'familiar' | 'profissional';
export type PaidPlanCode = 'premium' | 'familiar' | 'profissional';

export interface PlanPolicy {
  codigo: PlanCode;
  nome: string;
  tier: number;
  maxPerfisSaude: number;
  maxListasPorPerfil: number;
  maxMedicamentosPorLista: number;
  permiteExportarPdf: boolean;
  /** Regra 3 de REGRAS.md: alerta grave nunca fica atras de pagamento, em nenhum plano. */
  alertasGravesLiberados: true;
}

export const PLAN_POLICIES: Record<PlanCode, PlanPolicy> = {
  gratuito: {
    codigo: 'gratuito',
    nome: 'Gratuito',
    tier: 0,
    maxPerfisSaude: 1,
    maxListasPorPerfil: 1,
    maxMedicamentosPorLista: 5,
    permiteExportarPdf: false,
    alertasGravesLiberados: true,
  },
  premium: {
    codigo: 'premium',
    nome: 'Premium',
    tier: 1,
    maxPerfisSaude: 2,
    maxListasPorPerfil: 5,
    maxMedicamentosPorLista: 20,
    permiteExportarPdf: true,
    alertasGravesLiberados: true,
  },
  familiar: {
    codigo: 'familiar',
    nome: 'Familiar',
    tier: 2,
    maxPerfisSaude: 6,
    maxListasPorPerfil: 10,
    maxMedicamentosPorLista: 30,
    permiteExportarPdf: true,
    alertasGravesLiberados: true,
  },
  profissional: {
    codigo: 'profissional',
    nome: 'Profissional',
    tier: 3,
    maxPerfisSaude: 50,
    maxListasPorPerfil: 20,
    maxMedicamentosPorLista: 50,
    permiteExportarPdf: true,
    alertasGravesLiberados: true,
  },
};

export const STORE_PRODUCT_TO_PLAN: Record<string, PaidPlanCode> = {
  interacaomed_premium_mensal: 'premium',
  interacaomed_premium_anual: 'premium',
  interacaomed_familiar_mensal: 'familiar',
  interacaomed_familiar_anual: 'familiar',
  interacaomed_profissional_mensal: 'profissional',
  interacaomed_profissional_anual: 'profissional',
};

export function isPlanCode(value: string): value is PlanCode {
  return (
    value === 'gratuito' ||
    value === 'premium' ||
    value === 'familiar' ||
    value === 'profissional'
  );
}

export function isPaidPlanCode(value: string): value is PaidPlanCode {
  return (
    value === 'premium' || value === 'familiar' || value === 'profissional'
  );
}

export function getPlanPolicy(plan: PlanCode): PlanPolicy {
  return PLAN_POLICIES[plan];
}

export function serializePlanPolicy(policy: PlanPolicy) {
  return {
    codigo: policy.codigo,
    nome: policy.nome,
    max_perfis_saude: policy.maxPerfisSaude,
    max_listas_por_perfil: policy.maxListasPorPerfil,
    max_medicamentos_por_lista: policy.maxMedicamentosPorLista,
    permite_exportar_pdf: policy.permiteExportarPdf,
    alertas_graves_liberados: policy.alertasGravesLiberados,
  };
}
