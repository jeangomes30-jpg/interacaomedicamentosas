import type {
  SevereReviewQueueItem,
  StagingSafetyRuleRecord,
} from '../pipeline/types.js';

export interface SpecialAttentionReviewPdfInput {
  batchId: string;
  targetVersion: string;
  activeProductionVersion: string;
  generatedAtIso: string;
  documentsCollected: number;
  medicationsNormalized: number;
  rejectedCount: number;
  alzheimerItems: Array<{
    code: string;
    reviewId: number;
    rule: StagingSafetyRuleRecord;
  }>;
  teaItems: Array<{
    code: string;
    reviewId: number;
    rule: StagingSafetyRuleRecord;
  }>;
}

interface PdfLine {
  text: string;
  font: 'F1' | 'F2';
  size: number;
  spaceAfter: number;
}

function toPdfWinAnsiEscaped(input: string): string {
  const sanitized = input
    .replace(/\u2014|\u2013/g, '-')
    .replace(/\u2022/g, '*')
    .replace(/\u2018|\u2019/g, "'")
    .replace(/\u201C|\u201D/g, '"')
    .replace(/\r?\n/g, ' ');

  let out = '';
  for (let i = 0; i < sanitized.length; i += 1) {
    const code = sanitized.charCodeAt(i);
    if (code === 0x5c) {
      out += '\\\\';
    } else if (code === 0x28) {
      out += '\\(';
    } else if (code === 0x29) {
      out += '\\)';
    } else if (code >= 0x20 && code <= 0x7e) {
      out += sanitized[i];
    } else if (code >= 0xa0 && code <= 0xff) {
      out += `\\${code.toString(8).padStart(3, '0')}`;
    } else {
      out += '?';
    }
  }
  return out;
}

function wrapText(text: string, maxChars: number): string[] {
  const words = text.trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return [''];
  const lines: string[] = [];
  let current = '';
  for (const word of words) {
    if (!current) {
      current = word;
    } else if (current.length + 1 + word.length <= maxChars) {
      current += ` ${word}`;
    } else {
      lines.push(current);
      current = word;
    }
  }
  if (current) lines.push(current);
  return lines;
}

function pushWrapped(
  target: PdfLine[],
  text: string,
  options: {
    font?: 'F1' | 'F2';
    size?: number;
    maxChars?: number;
    spaceAfter?: number;
  } = {},
): void {
  const font = options.font ?? 'F1';
  const size = options.size ?? 9.5;
  const maxChars = options.maxChars ?? 88;
  const spaceAfter = options.spaceAfter ?? 3;
  const wrapped = wrapText(text, maxChars);

  wrapped.forEach((line, idx) => {
    target.push({
      text: line,
      font,
      size,
      spaceAfter: idx === wrapped.length - 1 ? spaceAfter : 1.8,
    });
  });
}

function pushRuleBlock(
  lines: PdfLine[],
  entry: { code: string; reviewId: number; rule: StagingSafetyRuleRecord },
): void {
  const r = entry.rule;
  const sevLabel = r.severity.toUpperCase();
  const ageText =
    r.minAge !== null || r.maxAge !== null
      ? ` | Faixa etaria da bula: ${r.minAge ?? 0} a ${r.maxAge ?? 17} anos`
      : '';

  pushWrapped(
    lines,
    `${entry.code} (Review #${entry.reviewId}) - ${r.medicationName} | Gravidade proposta: [${sevLabel}]${ageText}`,
    { font: 'F2', size: 10, maxChars: 84, spaceAfter: 2 },
  );
  pushWrapped(
    lines,
    `Identificadores oficiais: RxCUI=${r.medicationRxcui ?? 'N/A'} | Registro ANVISA=${r.medicationAnvisa ?? 'N/A'} | Versao staging=${r.baseVersion}`,
    { font: 'F1', size: 8.5, maxChars: 96, spaceAfter: 2 },
  );
  pushWrapped(lines, `Regra / Risco: ${r.summary}`, {
    font: 'F1',
    size: 9,
    maxChars: 92,
    spaceAfter: 2,
  });
  pushWrapped(
    lines,
    `Fonte oficial e referencia: ${r.sourceName} | ${r.documentReference}`,
    { font: 'F1', size: 8.5, maxChars: 96, spaceAfter: 2 },
  );
  pushWrapped(lines, `Trecho oficial da bula: "${r.evidenceExcerpt}"`, {
    font: 'F1',
    size: 8.8,
    maxChars: 94,
    spaceAfter: 2,
  });
  pushWrapped(lines, `Nota informativa proposta: ${r.informativeNote}`, {
    font: 'F1',
    size: 8.5,
    maxChars: 96,
    spaceAfter: 3,
  });
  pushWrapped(
    lines,
    'Decisao clinica: [ ] Aprovar   [ ] Rejeitar   [ ] Ajustar (gravidade/texto): __________________________________',
    { font: 'F2', size: 8.5, maxChars: 98, spaceAfter: 9 },
  );
}

/**
 * Monta os grupos A (Alzheimer) e T (TEA) a partir da fila de revisao humana
 * e das regras candidatas validas em staging.
 */
export function buildSpecialAttentionPdfInput(options: {
  batchId: string;
  targetVersion: string;
  activeProductionVersion: string;
  documentsCollected: number;
  medicationsNormalized: number;
  rules: StagingSafetyRuleRecord[];
  reviews: SevereReviewQueueItem[];
}): SpecialAttentionReviewPdfInput {
  const reviewByRuleId = new Map<string, SevereReviewQueueItem>();
  for (const rev of options.reviews) {
    if (rev.safetyRuleCandidateId) {
      reviewByRuleId.set(rev.safetyRuleCandidateId, rev);
    }
  }

  const severityOrder: Record<string, number> = {
    grave: 0,
    moderada: 1,
    leve: 2,
  };

  const validQueued = options.rules
    .filter((r) => r.validationStatus === 'valido' && reviewByRuleId.has(r.id))
    .sort((a, b) => {
      const sevDiff =
        (severityOrder[a.severity] ?? 9) - (severityOrder[b.severity] ?? 9);
      if (sevDiff !== 0) return sevDiff;
      return a.medicationName.localeCompare(b.medicationName);
    });

  const alzheimerItems = validQueued
    .filter((r) => r.ruleType === 'alzheimer')
    .map((rule, idx) => ({
      code: `A${idx + 1}`,
      reviewId: reviewByRuleId.get(rule.id)!.id,
      rule,
    }));

  const teaItems = validQueued
    .filter((r) => r.ruleType === 'tea')
    .map((rule, idx) => ({
      code: `T${idx + 1}`,
      reviewId: reviewByRuleId.get(rule.id)!.id,
      rule,
    }));

  return {
    batchId: options.batchId,
    targetVersion: options.targetVersion,
    activeProductionVersion: options.activeProductionVersion,
    generatedAtIso: new Date().toISOString(),
    documentsCollected: options.documentsCollected,
    medicationsNormalized: options.medicationsNormalized,
    rejectedCount: options.rules.filter((r) => r.validationStatus !== 'valido')
      .length,
    alzheimerItems,
    teaItems,
  };
}

/**
 * Gera PDF 1.4 multi-pagina pronto para revisao assinada por medico/farmaceutico
 * (revisao-atencao-especial-alzheimer-tea.pdf).
 */
export function generateSpecialAttentionReviewPdf(
  input: SpecialAttentionReviewPdfInput,
): Buffer {
  const lines: PdfLine[] = [];

  pushWrapped(
    lines,
    'InteracaoMed - Folha de Revisao Clinica: Atencao Especial (Alzheimer e TEA)',
    { font: 'F2', size: 14, maxChars: 68, spaceAfter: 6 },
  );
  pushWrapped(
    lines,
    `Lote em staging: ${input.batchId} | Versao alvo: ${input.targetVersion} | Status: AGUARDANDO REVISAO HUMANA`,
    { font: 'F2', size: 9.2, maxChars: 94, spaceAfter: 3 },
  );
  pushWrapped(
    lines,
    `Versao publicada atualmente em producao (inalterada): ${input.activeProductionVersion} | Gerado em (UTC): ${input.generatedAtIso}`,
    { font: 'F1', size: 8.8, maxChars: 96, spaceAfter: 3 },
  );
  pushWrapped(
    lines,
    `Fontes oficiais utilizadas: openFDA Drug Labeling, DailyMed SPL (LOINC 34066-1 / 43685-7 / 34082-8 / 34081-0), RxNorm (rxcui) e ANVISA Dados Abertos.`,
    { font: 'F1', size: 8.8, maxChars: 96, spaceAfter: 3 },
  );
  pushWrapped(
    lines,
    `Resumo da carga: ${input.documentsCollected} documentos oficiais coletados | ${input.medicationsNormalized} medicamentos normalizados | Parte A (Alzheimer): ${input.alzheimerItems.length} itens | Parte B (TEA): ${input.teaItems.length} itens | Rejeitadas na validacao automatica: ${input.rejectedCount}`,
    { font: 'F1', size: 8.8, maxChars: 96, spaceAfter: 8 },
  );

  pushWrapped(lines, 'GOVERNANCA OBRIGATORIA (REGRAS.md)', {
    font: 'F2',
    size: 10,
    spaceAfter: 2,
  });
  pushWrapped(
    lines,
    'Regra 1: somente texto oficial estruturado (nenhuma regra inventada). Regra 2: linguagem estritamente informativa e de alerta (nunca diagnostica, prescreve ou manda parar/trocar/ajustar medicamento). Regra 5: nenhum item abaixo vai para producao sem decisao humana assinada.',
    { font: 'F1', size: 8.5, maxChars: 96, spaceAfter: 10 },
  );

  // PARTE A - ALZHEIMER
  pushWrapped(
    lines,
    `PARTE A - DOENCA DE ALZHEIMER / DEMENCIA EM IDOSOS (${input.alzheimerItems.length} itens)`,
    { font: 'F2', size: 11.5, maxChars: 80, spaceAfter: 6 },
  );
  if (input.alzheimerItems.length === 0) {
    pushWrapped(
      lines,
      'nenhuma regra valida encontrada para Alzheimer nesta carga.',
      { font: 'F2', size: 9.5, spaceAfter: 10 },
    );
  } else {
    for (const item of input.alzheimerItems) {
      pushRuleBlock(lines, item);
    }
  }

  // PARTE B - TEA
  pushWrapped(
    lines,
    `PARTE B - TEA (TRANSTORNO DO ESPECTRO AUTISTA) / USO PEDIATRICO EM CRIANCAS (${input.teaItems.length} itens)`,
    { font: 'F2', size: 11.5, maxChars: 80, spaceAfter: 6 },
  );
  if (input.teaItems.length === 0) {
    pushWrapped(
      lines,
      'nenhuma regra valida encontrada para TEA nesta carga.',
      { font: 'F2', size: 9.5, spaceAfter: 10 },
    );
  } else {
    for (const item of input.teaItems) {
      pushRuleBlock(lines, item);
    }
  }

  // FOLHA DE ASSINATURA
  pushWrapped(lines, 'DECLARACAO E ASSINATURA DO REVISOR CLINICO (REGRA 5)', {
    font: 'F2',
    size: 11,
    spaceAfter: 5,
  });
  pushWrapped(
    lines,
    'Declaro que revisei os itens acima extraidos de bulas oficiais em staging e que somente os itens marcados como APROVADOS (ou AJUSTADOS conforme observacao) estao autorizados para publicacao na base estruturada do InteracaoMed.',
    { font: 'F1', size: 9, maxChars: 94, spaceAfter: 10 },
  );
  pushWrapped(
    lines,
    'Nome completo do medico / farmaceutico: ___________________________________________________',
    { font: 'F1', size: 9.5, spaceAfter: 8 },
  );
  pushWrapped(
    lines,
    'Registro profissional (CRM / CRF / UF): _______________________   Data: ____/____/________',
    { font: 'F1', size: 9.5, spaceAfter: 10 },
  );
  pushWrapped(
    lines,
    'Assinatura: ______________________________________________________________________________',
    { font: 'F1', size: 9.5, spaceAfter: 6 },
  );

  // Paginacao A4 (595 x 842 pt)
  const pageWidth = 595;
  const pageHeight = 842;
  const marginX = 44;
  const topY = 795;
  const bottomY = 58;

  const pages: Array<Array<{ y: number; line: PdfLine }>> = [];
  let currentPage: Array<{ y: number; line: PdfLine }> = [];
  let cursorY = topY;

  for (const line of lines) {
    const lineHeight = line.size + 3.6 + line.spaceAfter;
    if (cursorY - lineHeight < bottomY && currentPage.length > 0) {
      pages.push(currentPage);
      currentPage = [];
      cursorY = topY;
    }
    currentPage.push({ y: cursorY, line });
    cursorY -= lineHeight;
  }
  if (currentPage.length > 0 || pages.length === 0) {
    pages.push(currentPage);
  }

  const objects: string[] = [];
  const pageObjectIds: number[] = [];
  const totalPages = pages.length;

  for (let p = 0; p < totalPages; p += 1) {
    const pageObjId = 5 + p * 2;
    const contentObjId = 6 + p * 2;
    pageObjectIds.push(pageObjId);

    const streamCommands: string[] = [];
    for (const entry of pages[p]) {
      if (!entry.line.text) continue;
      streamCommands.push(
        `BT /${entry.line.font} ${entry.line.size} Tf ${marginX} ${entry.y.toFixed(1)} Td (${toPdfWinAnsiEscaped(entry.line.text)}) Tj ET`,
      );
    }

    const footer = `Pagina ${p + 1} de ${totalPages} | Staging ${input.targetVersion} (NAO PUBLICADO - Regra 5) | Producao ativa: ${input.activeProductionVersion}`;
    streamCommands.push(
      `BT /F1 7.8 Tf ${marginX} 30 Td (${toPdfWinAnsiEscaped(footer)}) Tj ET`,
    );

    const streamContent = `${streamCommands.join('\n')}\n`;
    const streamLength = Buffer.byteLength(streamContent, 'latin1');

    const pageObj = `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${pageWidth} ${pageHeight}] /Resources << /Font << /F1 3 0 R /F2 4 0 R >> >> /Contents ${contentObjId} 0 R >>`;
    const contentObj = `<< /Length ${streamLength} >>\nstream\n${streamContent}endstream`;
    objects.push(pageObj, contentObj);
  }

  const allObjects: string[] = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    `<< /Type /Pages /Kids [${pageObjectIds.map((id) => `${id} 0 R`).join(' ')}] /Count ${totalPages} >>`,
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>',
    ...objects,
  ];

  let pdf = '%PDF-1.4\n%\xE2\xE3\xCF\xD3\n';
  const offsets: number[] = [0];
  for (let i = 0; i < allObjects.length; i += 1) {
    offsets.push(Buffer.byteLength(pdf, 'latin1'));
    pdf += `${i + 1} 0 obj\n${allObjects[i]}\nendobj\n`;
  }

  const xrefOffset = Buffer.byteLength(pdf, 'latin1');
  pdf += `xref\n0 ${allObjects.length + 1}\n`;
  pdf += '0000000000 65535 f \n';
  for (let i = 1; i < offsets.length; i += 1) {
    pdf += `${String(offsets[i]).padStart(10, '0')} 00000 n \n`;
  }
  pdf += `trailer\n<< /Size ${allObjects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`;
  return Buffer.from(pdf, 'latin1');
}
