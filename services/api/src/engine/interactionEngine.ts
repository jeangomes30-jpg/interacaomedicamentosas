/**
 * Motor isolado de interacoes medicamentosas.
 *
 * Garantias arquiteturais (REGRAS.md):
 * - Zero acesso a internet, sockets, fetch, HTTP ou modelos de linguagem (Regra 1).
 * - Consulta exclusivamente os dados estruturados recebidos da base propria (Regra 1).
 * - Par ausente na base retorna exatamente "sem interação conhecida nesta base" (Regra 1).
 * - Linguagem estritamente informativa e de alerta, sem prescricao ou diagnostico (Regra 2).
 * - Alertas graves nunca sao ocultados ou bloqueados (Regra 3).
 * - Fonte e versao da base presentes em cada item do resultado (Regra 4).
 */

import {
  CONDITION_CODE_ALZHEIMER,
  CONDITION_CODE_TEA,
  hasAlzheimerCondition,
  hasTeaCondition,
  SPECIAL_CONDITION_LABELS,
} from '../domain/specialConditions.js';
import {
  INFORMATIVE_DISCLAIMER,
  NO_KNOWN_INTERACTION_MESSAGE,
  SEVERITY_RANK,
  type EngineEvaluationInput,
  type EngineEvaluationResult,
  type EngineMedication,
  type EngineResultItem,
  type EngineResultItemType,
  type EngineResultMedicationRef,
  type SpecialAttentionItem,
  type StructuredDrugInteraction,
  type StructuredSafetyRule,
} from './types.js';

const TYPE_RANK: Record<EngineResultItemType, number> = {
  regra_alergia: 0,
  par_medicamentos: 1,
  regra_gestacao: 2,
  regra_rim: 3,
  regra_figado: 4,
  regra_idade: 5,
};

const RENAL_KEYWORDS = [
  'rim',
  'renal',
  'insuficiencia renal',
  'doenca renal',
  'drc',
  'nefropatia',
  'hemodialise',
];

const HEPATIC_KEYWORDS = [
  'figado',
  'hepatico',
  'hepatica',
  'insuficiencia hepatica',
  'doenca hepatica',
  'cirrose',
  'hepatopatia',
  'esteatose hepatica',
];

function normalizeText(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();
}

function toMedicationRef(med: EngineMedication): EngineResultMedicationRef {
  return {
    id: med.id,
    nome_canonico: med.canonicalName,
    principio_ativo: med.activeIngredient,
  };
}

function pairKey(aId: number, bId: number): string {
  const low = Math.min(aId, bId);
  const high = Math.max(aId, bId);
  return `${low}:${high}`;
}

function hasConditionCategory(
  conditions: string[],
  keywords: string[],
): string | null {
  for (const raw of conditions) {
    const normalized = normalizeText(raw);
    if (!normalized) continue;
    for (const kw of keywords) {
      if (normalized.includes(kw)) {
        return raw;
      }
    }
  }
  return null;
}

function deduplicateMedications(
  medications: EngineMedication[],
): EngineMedication[] {
  const map = new Map<number, EngineMedication>();
  for (const med of medications) {
    if (!map.has(med.id)) {
      map.set(med.id, med);
    }
  }
  return Array.from(map.values()).sort((a, b) => a.id - b.id);
}

function evaluatePairs(
  medications: EngineMedication[],
  interactions: StructuredDrugInteraction[],
  knowledgeBase: { fonte: string; versao: string },
): { items: EngineResultItem[]; totalPairs: number } {
  const activeInteractionMap = new Map<string, StructuredDrugInteraction>();
  for (const record of interactions) {
    if (!record.isActive) continue;
    activeInteractionMap.set(
      pairKey(record.medicationAId, record.medicationBId),
      record,
    );
  }

  const items: EngineResultItem[] = [];
  let totalPairs = 0;

  for (let i = 0; i < medications.length; i += 1) {
    for (let j = i + 1; j < medications.length; j += 1) {
      totalPairs += 1;
      const medA = medications[i];
      const medB = medications[j];
      const match = activeInteractionMap.get(pairKey(medA.id, medB.id));

      if (match) {
        items.push({
          tipo: 'par_medicamentos',
          gravidade: match.severity,
          encontrada: true,
          medicamentos: [toMedicationRef(medA), toMedicationRef(medB)],
          mensagem: match.summary,
          nota_informativa: match.informativeNote,
          fonte: match.sourceName,
          versao_base: match.baseVersion,
        });
      } else {
        items.push({
          tipo: 'par_medicamentos',
          gravidade: 'nenhuma',
          encontrada: false,
          medicamentos: [toMedicationRef(medA), toMedicationRef(medB)],
          mensagem: NO_KNOWN_INTERACTION_MESSAGE,
          nota_informativa:
            'A ausencia de registro nesta base nao garante ausencia de risco. Em caso de duvida, consulte um medico ou farmaceutico.',
          fonte: knowledgeBase.fonte,
          versao_base: knowledgeBase.versao,
        });
      }
    }
  }

  return { items, totalPairs };
}

function evaluateProfileRules(
  input: EngineEvaluationInput,
  medications: EngineMedication[],
): EngineResultItem[] {
  const { profile, safetyRules, knowledgeBase } = input;
  const items: EngineResultItem[] = [];

  const rulesByMed = new Map<number, StructuredSafetyRule[]>();
  for (const rule of safetyRules) {
    if (!rule.isActive) continue;
    const list = rulesByMed.get(rule.medicationId) ?? [];
    list.push(rule);
    rulesByMed.set(rule.medicationId, list);
  }

  const normalizedAllergies = profile.alergias
    .map((raw) => ({ raw, norm: normalizeText(raw) }))
    .filter((entry) => entry.norm.length > 0);

  const matchedRenalCondition = hasConditionCategory(
    profile.condicoes,
    RENAL_KEYWORDS,
  );
  const matchedHepaticCondition = hasConditionCategory(
    profile.condicoes,
    HEPATIC_KEYWORDS,
  );

  for (const med of medications) {
    const medRules = rulesByMed.get(med.id) ?? [];
    const medRef = toMedicationRef(med);
    const seenAllergyAlertKeys = new Set<string>();

    // 1. Regras de alergia: regras estruturadas na base + correspondencia direta com o catalogo proprio
    for (const rule of medRules) {
      if (rule.ruleType !== 'alergia' || !rule.matchValue) continue;
      const ruleTarget = normalizeText(rule.matchValue);
      const matched = normalizedAllergies.find(
        (a) => a.norm.includes(ruleTarget) || ruleTarget.includes(a.norm),
      );
      if (matched) {
        const dedupeKey = `${med.id}:rule:${rule.id}`;
        if (!seenAllergyAlertKeys.has(dedupeKey)) {
          seenAllergyAlertKeys.add(dedupeKey);
          items.push({
            tipo: 'regra_alergia',
            gravidade: rule.severity,
            encontrada: true,
            medicamentos: [medRef],
            mensagem: rule.summary,
            nota_informativa: rule.informativeNote,
            regra_aplicada: {
              tipo: 'alergia',
              criterio: `Alergia declarada: ${matched.raw}`,
            },
            fonte: rule.sourceName,
            versao_base: rule.baseVersion,
          });
        }
      }
    }

    const medTokens = [
      med.canonicalName,
      med.activeIngredient,
      ...med.synonyms,
    ].map(normalizeText);

    for (const allergy of normalizedAllergies) {
      const directMatch = medTokens.some(
        (token) =>
          token.length >= 3 &&
          (token.includes(allergy.norm) || allergy.norm.includes(token)),
      );
      if (directMatch) {
        const dedupeKey = `${med.id}:direct:${allergy.norm}`;
        if (!seenAllergyAlertKeys.has(dedupeKey)) {
          seenAllergyAlertKeys.add(dedupeKey);
          items.push({
            tipo: 'regra_alergia',
            gravidade: 'grave',
            encontrada: true,
            medicamentos: [medRef],
            mensagem: `Alerta de alergia: ${med.canonicalName} (${med.activeIngredient}) corresponde a alergia declarada no perfil (${allergy.raw}).`,
            nota_informativa:
              'Informacao de alerta baseada na alergia declarada no perfil e nos dados estruturados do medicamento. Converse com um medico ou farmaceutico.',
            regra_aplicada: {
              tipo: 'alergia',
              criterio: `Correspondencia direta com alergia declarada: ${allergy.raw}`,
            },
            fonte: knowledgeBase.fonte,
            versao_base: knowledgeBase.versao,
          });
        }
      }
    }

    // 2. Regras de idade
    if (profile.idade !== null) {
      for (const rule of medRules) {
        if (rule.ruleType !== 'idade') continue;
        const meetsMin = rule.minAge === null || profile.idade >= rule.minAge;
        const meetsMax = rule.maxAge === null || profile.idade <= rule.maxAge;
        if (meetsMin && meetsMax) {
          items.push({
            tipo: 'regra_idade',
            gravidade: rule.severity,
            encontrada: true,
            medicamentos: [medRef],
            mensagem: rule.summary,
            nota_informativa: rule.informativeNote,
            regra_aplicada: {
              tipo: 'idade',
              criterio: `Idade declarada: ${profile.idade} anos`,
            },
            fonte: rule.sourceName,
            versao_base: rule.baseVersion,
          });
        }
      }
    }

    // 3. Regras de gestacao / lactacao
    if (
      profile.gestanteOuLactante === 'gestante' ||
      profile.gestanteOuLactante === 'lactante'
    ) {
      for (const rule of medRules) {
        if (rule.ruleType !== 'gestacao') continue;
        const target = normalizeText(rule.matchValue ?? 'ambos');
        const matchesStatus =
          target === 'ambos' || target === profile.gestanteOuLactante;
        if (matchesStatus) {
          items.push({
            tipo: 'regra_gestacao',
            gravidade: rule.severity,
            encontrada: true,
            medicamentos: [medRef],
            mensagem: rule.summary,
            nota_informativa: rule.informativeNote,
            regra_aplicada: {
              tipo: 'gestacao',
              criterio: `Status declarado: ${profile.gestanteOuLactante}`,
            },
            fonte: rule.sourceName,
            versao_base: rule.baseVersion,
          });
        }
      }
    }

    // 4. Regras de condicao renal (rim)
    if (matchedRenalCondition) {
      for (const rule of medRules) {
        if (rule.ruleType !== 'rim') continue;
        items.push({
          tipo: 'regra_rim',
          gravidade: rule.severity,
          encontrada: true,
          medicamentos: [medRef],
          mensagem: rule.summary,
          nota_informativa: rule.informativeNote,
          regra_aplicada: {
            tipo: 'rim',
            criterio: `Condicao renal declarada: ${matchedRenalCondition}`,
          },
          fonte: rule.sourceName,
          versao_base: rule.baseVersion,
        });
      }
    }

    // 5. Regras de condicao hepatica (figado)
    if (matchedHepaticCondition) {
      for (const rule of medRules) {
        if (rule.ruleType !== 'figado') continue;
        items.push({
          tipo: 'regra_figado',
          gravidade: rule.severity,
          encontrada: true,
          medicamentos: [medRef],
          mensagem: rule.summary,
          nota_informativa: rule.informativeNote,
          regra_aplicada: {
            tipo: 'figado',
            criterio: `Condicao hepatica declarada: ${matchedHepaticCondition}`,
          },
          fonte: rule.sourceName,
          versao_base: rule.baseVersion,
        });
      }
    }
  }

  return items;
}

function matchesOptionalAgeRange(
  age: number | null,
  minAge: number | null,
  maxAge: number | null,
): boolean {
  if (minAge === null && maxAge === null) return true;
  if (age === null) return false;
  if (minAge !== null && age < minAge) return false;
  if (maxAge !== null && age > maxAge) return false;
  return true;
}

/**
 * Avalia regras ativas de atencao especial (Doenca de Alzheimer e TEA) registradas
 * exclusivamente na base propria estruturada (Regra 1).
 * Se nao houver regra cadastrada na base, retorna lista vazia — nunca inventa aviso.
 */
function evaluateSpecialAttentionRules(
  input: EngineEvaluationInput,
  medications: EngineMedication[],
): SpecialAttentionItem[] {
  const { profile, safetyRules } = input;
  const hasAlzheimer = hasAlzheimerCondition(profile.condicoes);
  const hasTea = hasTeaCondition(profile.condicoes);

  if (!hasAlzheimer && !hasTea) {
    return [];
  }

  const rulesByMed = new Map<number, StructuredSafetyRule[]>();
  for (const rule of safetyRules) {
    if (!rule.isActive) continue;
    if (rule.ruleType !== 'alzheimer' && rule.ruleType !== 'tea') continue;
    const list = rulesByMed.get(rule.medicationId) ?? [];
    list.push(rule);
    rulesByMed.set(rule.medicationId, list);
  }

  const items: SpecialAttentionItem[] = [];

  for (const med of medications) {
    const medRules = rulesByMed.get(med.id) ?? [];
    const medRef = toMedicationRef(med);

    for (const rule of medRules) {
      if (rule.ruleType === 'alzheimer' && hasAlzheimer) {
        if (!matchesOptionalAgeRange(profile.idade, rule.minAge, rule.maxAge)) {
          continue;
        }
        items.push({
          grupo: 'alzheimer',
          grupo_rotulo: SPECIAL_CONDITION_LABELS[CONDITION_CODE_ALZHEIMER],
          medicamento: medRef,
          gravidade: rule.severity,
          resumo: rule.summary,
          nota_informativa: rule.informativeNote,
          criterio: `Condicao de atencao especial: ${SPECIAL_CONDITION_LABELS[CONDITION_CODE_ALZHEIMER]}`,
          source_name: rule.sourceName,
          base_version: rule.baseVersion,
          fonte: rule.sourceName,
          versao_base: rule.baseVersion,
        });
      }

      if (rule.ruleType === 'tea' && hasTea) {
        if (!matchesOptionalAgeRange(profile.idade, rule.minAge, rule.maxAge)) {
          continue;
        }
        const ageRangeNote =
          rule.minAge !== null || rule.maxAge !== null
            ? ` (faixa etaria da regra: ${rule.minAge ?? 0} a ${rule.maxAge ?? '130'} anos; idade do perfil: ${profile.idade} anos)`
            : '';
        items.push({
          grupo: 'tea',
          grupo_rotulo: SPECIAL_CONDITION_LABELS[CONDITION_CODE_TEA],
          medicamento: medRef,
          gravidade: rule.severity,
          resumo: rule.summary,
          nota_informativa: rule.informativeNote,
          criterio: `Condicao de atencao especial: ${SPECIAL_CONDITION_LABELS[CONDITION_CODE_TEA]}${ageRangeNote}`,
          source_name: rule.sourceName,
          base_version: rule.baseVersion,
          fonte: rule.sourceName,
          versao_base: rule.baseVersion,
        });
      }
    }
  }

  return items.sort((a, b) => {
    const sevDiff = SEVERITY_RANK[a.gravidade] - SEVERITY_RANK[b.gravidade];
    if (sevDiff !== 0) return sevDiff;
    const groupDiff = a.grupo.localeCompare(b.grupo);
    if (groupDiff !== 0) return groupDiff;
    return a.medicamento.id - b.medicamento.id;
  });
}

function sortResultItems(items: EngineResultItem[]): EngineResultItem[] {
  return [...items].sort((a, b) => {
    const severityDiff = SEVERITY_RANK[a.gravidade] - SEVERITY_RANK[b.gravidade];
    if (severityDiff !== 0) return severityDiff;

    const typeDiff = TYPE_RANK[a.tipo] - TYPE_RANK[b.tipo];
    if (typeDiff !== 0) return typeDiff;

    const idsA = a.medicamentos.map((m) => m.id).join(',');
    const idsB = b.medicamentos.map((m) => m.id).join(',');
    return idsA.localeCompare(idsB);
  });
}

export function evaluateInteractions(
  input: EngineEvaluationInput,
): EngineEvaluationResult {
  const uniqueMedications = deduplicateMedications(input.medications);
  const { items: pairItems, totalPairs } = evaluatePairs(
    uniqueMedications,
    input.interactions,
    input.knowledgeBase,
  );
  const profileRuleItems = evaluateProfileRules(input, uniqueMedications);
  const specialAttentionItems = evaluateSpecialAttentionRules(
    input,
    uniqueMedications,
  );

  const sortedItems = sortResultItems([...pairItems, ...profileRuleItems]);

  let graves = 0;
  let moderadas = 0;
  let leves = 0;
  let semInteracaoConhecida = 0;

  for (const item of sortedItems) {
    if (item.gravidade === 'grave') graves += 1;
    else if (item.gravidade === 'moderada') moderadas += 1;
    else if (item.gravidade === 'leve') leves += 1;
    else semInteracaoConhecida += 1;
  }

  return {
    aviso_informativo: INFORMATIVE_DISCLAIMER,
    base_conhecimento: {
      fonte: input.knowledgeBase.fonte,
      versao: input.knowledgeBase.versao,
    },
    alertas_graves_bloqueados: false,
    resumo: {
      total_medicamentos: uniqueMedications.length,
      total_pares_avaliados: totalPairs,
      graves,
      moderadas,
      leves,
      sem_interacao_conhecida: semInteracaoConhecida,
      alertas_perfil: profileRuleItems.length,
      atencao_especial: specialAttentionItems.length,
    },
    atencao_especial: specialAttentionItems,
    itens: sortedItems,
  };
}
