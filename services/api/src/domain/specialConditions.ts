/**
 * Codigos padronizados de condicoes de atencao especial (Prompt 17).
 * Permanecem armazenados dentro do campo criptografado `condicoes_enc` do perfil (LGPD).
 */

export const CONDITION_CODE_ALZHEIMER = 'doenca_alzheimer';
export const CONDITION_CODE_TEA = 'tea_transtorno_espectro_autista';

export const SPECIAL_CONDITION_LABELS: Record<string, string> = {
  [CONDITION_CODE_ALZHEIMER]: 'Doença de Alzheimer',
  [CONDITION_CODE_TEA]: 'TEA — Transtorno do Espectro Autista',
};

function normalizeToken(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();
}

export function isAlzheimerText(raw: string): boolean {
  const norm = normalizeToken(raw);
  if (!norm) return false;
  return (
    norm === CONDITION_CODE_ALZHEIMER ||
    norm === 'alzheimer' ||
    norm === 'doenca de alzheimer' ||
    norm === 'mal de alzheimer' ||
    /\balzheimer\b/.test(norm)
  );
}

export function isTeaText(raw: string): boolean {
  const norm = normalizeToken(raw);
  if (!norm) return false;
  return (
    norm === CONDITION_CODE_TEA ||
    norm === 'tea' ||
    norm === 'autismo' ||
    norm === 'transtorno do espectro autista' ||
    norm === 'espectro autista' ||
    /\b(tea|autismo|espectro autista)\b/.test(norm)
  );
}

/**
 * Normaliza variacoes digitadas em `condicoes` para os codigos padronizados
 * `doenca_alzheimer` e `tea_transtorno_espectro_autista`, preservando todas
 * as demais condicoes ja informadas pelo usuario sem apagar nenhuma.
 */
export function normalizeHealthConditions(rawConditions: string[]): string[] {
  const result: string[] = [];
  const seenNormalized = new Set<string>();

  for (const item of rawConditions) {
    const trimmed = item.trim();
    if (!trimmed) continue;

    let canonical = trimmed;
    if (isAlzheimerText(trimmed)) {
      canonical = CONDITION_CODE_ALZHEIMER;
    } else if (isTeaText(trimmed)) {
      canonical = CONDITION_CODE_TEA;
    }

    const dedupeKey = normalizeToken(canonical);
    if (!seenNormalized.has(dedupeKey)) {
      seenNormalized.add(dedupeKey);
      result.push(canonical);
    }
  }

  return result;
}

export function hasAlzheimerCondition(conditions: string[]): boolean {
  return conditions.some(isAlzheimerText);
}

export function hasTeaCondition(conditions: string[]): boolean {
  return conditions.some(isTeaText);
}
