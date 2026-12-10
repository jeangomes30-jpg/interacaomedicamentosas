import type { EngineEvaluationResult } from '../engine/types.js';

export interface ConsultationPdfInput {
  listaNome: string;
  perfilApelido: string;
  plano: string;
  geradoEmIso: string;
  medicamentos: Array<{ nome_canonico: string; principio_ativo: string }>;
  avaliacao: EngineEvaluationResult;
}

interface PdfLine {
  text: string;
  font: 'F1' | 'F2'; // F1 = Helvetica, F2 = Helvetica-Bold
  size: number;
  spaceAfter: number;
}

function toPdfWinAnsiEscaped(input: string): string {
  // Normaliza caracteres fora do WinAnsi/Latin-1 para ASCII seguro mantendo acentos PT-BR (0xA0..0xFF)
  const sanitized = input
    .replace(/\u2014|\u2013/g, '-')
    .replace(/\u2022/g, '*')
    .replace(/\u2018|\u2019/g, "'")
    .replace(/\u201C|\u201D/g, '"');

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
  options: { font?: 'F1' | 'F2'; size?: number; maxChars?: number; spaceAfter?: number } = {},
): void {
  const font = options.font ?? 'F1';
  const size = options.size ?? 10;
  const maxChars = options.maxChars ?? 84;
  const spaceAfter = options.spaceAfter ?? 4;
  const wrapped = wrapText(text, maxChars);

  wrapped.forEach((line, idx) => {
    target.push({
      text: line,
      font,
      size,
      spaceAfter: idx === wrapped.length - 1 ? spaceAfter : 2,
    });
  });
}

/**
 * Gera um PDF 1.4 valido (multi-pagina) com o relatorio informativo da consulta:
 * - Aviso informativo obrigatorio (Regra 2)
 * - Fonte e versao da base no cabecalho, rodape e em cada item (Regra 4)
 * - Itens ordenados por gravidade diretamente a partir do motor isolado (Regra 1)
 */
export function generateConsultationPdf(input: ConsultationPdfInput): Buffer {
  const lines: PdfLine[] = [];

  pushWrapped(
    lines,
    'InteracaoMed - Relatorio Informativo de Interacoes Medicamentosas',
    { font: 'F2', size: 15, maxChars: 62, spaceAfter: 8 },
  );

  pushWrapped(
    lines,
    `Perfil: ${input.perfilApelido} | Lista: ${input.listaNome} | Plano: ${input.plano}`,
    { font: 'F1', size: 10, spaceAfter: 3 },
  );
  pushWrapped(
    lines,
    `Data da consulta (UTC): ${input.geradoEmIso}`,
    { font: 'F1', size: 10, spaceAfter: 3 },
  );
  pushWrapped(
    lines,
    `Fonte da base: ${input.avaliacao.base_conhecimento.fonte} | Versao da base: ${input.avaliacao.base_conhecimento.versao}`,
    { font: 'F2', size: 10, spaceAfter: 10 },
  );

  // Regra 2: Aviso informativo obrigatorio
  pushWrapped(lines, 'AVISO INFORMATIVO OBRIGATORIO', {
    font: 'F2',
    size: 11,
    spaceAfter: 3,
  });
  pushWrapped(lines, input.avaliacao.aviso_informativo, {
    font: 'F1',
    size: 9.5,
    maxChars: 88,
    spaceAfter: 10,
  });

  // Medicamentos avaliados
  pushWrapped(lines, 'MEDICAMENTOS AVALIADOS (BASE PROPRIA)', {
    font: 'F2',
    size: 11,
    spaceAfter: 4,
  });
  for (const med of input.medicamentos) {
    pushWrapped(lines, `- ${med.nome_canonico} (${med.principio_ativo})`, {
      font: 'F1',
      size: 10,
      spaceAfter: 2,
    });
  }
  lines.push({ text: '', font: 'F1', size: 8, spaceAfter: 6 });

  // Resumo
  const r = input.avaliacao.resumo;
  pushWrapped(lines, 'RESUMO DA AVALIACAO', {
    font: 'F2',
    size: 11,
    spaceAfter: 4,
  });
  pushWrapped(
    lines,
    `Total de pares avaliados: ${r.total_pares_avaliados} | Graves: ${r.graves} | Moderadas: ${r.moderadas} | Leves: ${r.leves} | Sem interacao conhecida: ${r.sem_interacao_conhecida} | Alertas de perfil: ${r.alertas_perfil} | Atencao especial: ${r.atencao_especial}`,
    { font: 'F1', size: 10, spaceAfter: 10 },
  );

  // Secao separada: Atencao Especial (Alzheimer / TEA) — apenas quando houver regras registradas na base
  if (input.avaliacao.atencao_especial.length > 0) {
    pushWrapped(lines, 'ATENCAO ESPECIAL (ALZHEIMER / TEA)', {
      font: 'F2',
      size: 11,
      spaceAfter: 6,
    });
    input.avaliacao.atencao_especial.forEach((item, index) => {
      const sevLabel = item.gravidade.toUpperCase();
      pushWrapped(
        lines,
        `${index + 1}. [${sevLabel}] ${item.medicamento.nome_canonico} - ${item.grupo_rotulo}`,
        { font: 'F2', size: 10, spaceAfter: 2 },
      );
      pushWrapped(lines, `Resumo: ${item.resumo}`, {
        font: 'F1',
        size: 9.5,
        spaceAfter: 2,
      });
      pushWrapped(lines, `Criterio: ${item.criterio}`, {
        font: 'F1',
        size: 9,
        spaceAfter: 2,
      });
      pushWrapped(lines, `Nota informativa: ${item.nota_informativa}`, {
        font: 'F1',
        size: 9,
        spaceAfter: 2,
      });
      pushWrapped(
        lines,
        `Fonte: ${item.source_name} | Versao da base: ${item.base_version}`,
        { font: 'F1', size: 8.5, spaceAfter: 8 },
      );
    });
  }

  // Detalhamento ordenado por gravidade
  pushWrapped(lines, 'RESULTADO DETALHADO (ORDENADO POR GRAVIDADE)', {
    font: 'F2',
    size: 11,
    spaceAfter: 6,
  });

  input.avaliacao.itens.forEach((item, index) => {
    const sevLabel = item.gravidade.toUpperCase();
    const medsLabel = item.medicamentos
      .map((m) => m.nome_canonico)
      .join(' + ');
    pushWrapped(
      lines,
      `${index + 1}. [${sevLabel}] ${medsLabel} (${item.tipo})`,
      { font: 'F2', size: 10, spaceAfter: 2 },
    );
    pushWrapped(lines, `Mensagem: ${item.mensagem}`, {
      font: 'F1',
      size: 9.5,
      spaceAfter: 2,
    });
    if (item.regra_aplicada) {
      pushWrapped(
        lines,
        `Regra de perfil (${item.regra_aplicada.tipo}): ${item.regra_aplicada.criterio}`,
        { font: 'F1', size: 9, spaceAfter: 2 },
      );
    }
    pushWrapped(lines, `Nota informativa: ${item.nota_informativa}`, {
      font: 'F1',
      size: 9,
      spaceAfter: 2,
    });
    pushWrapped(
      lines,
      `Fonte: ${item.fonte} | Versao da base: ${item.versao_base}`,
      { font: 'F1', size: 8.5, spaceAfter: 8 },
    );
  });

  // Paginacao A4 (595 x 842 pt)
  const pageWidth = 595;
  const pageHeight = 842;
  const marginX = 48;
  const topY = 790;
  const bottomY = 64;

  const pages: Array<Array<{ y: number; line: PdfLine }>> = [];
  let currentPage: Array<{ y: number; line: PdfLine }> = [];
  let cursorY = topY;

  for (const line of lines) {
    const lineHeight = line.size + 4 + line.spaceAfter;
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

  // Monta objetos PDF 1.4:
  // 1 = Catalog, 2 = Pages, 3 = Font Helvetica, 4 = Font Helvetica-Bold,
  // depois pares (Page obj, Content stream obj) para cada pagina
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

    const footer = `Pagina ${p + 1} de ${totalPages} | ${input.avaliacao.base_conhecimento.fonte} (${input.avaliacao.base_conhecimento.versao})`;
    streamCommands.push(
      `BT /F1 8 Tf ${marginX} 32 Td (${toPdfWinAnsiEscaped(footer)}) Tj ET`,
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
