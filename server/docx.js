import {
  Document, Packer, Paragraph, TextRun, HeadingLevel, AlignmentType,
  BorderStyle, NumberFormat, LineRuleType, Footer, PageNumber,
} from 'docx';

// Оформление по требованиям к рефератам и курсовым работам:
// Times New Roman 14 пт, полуторный интервал, абзацный отступ 1,25 см,
// выравнивание по ширине, поля: левое 30 мм, правое 15 мм, верхнее и нижнее 20 мм.
const ACADEMIC_FONT = 'Times New Roman';
const ACADEMIC_FONT_SIZE = 28; // 14 пт (в половинных пунктах)
const LINE_SPACING = 360; // 1,5 интервала (240 — одинарный)
const FIRST_LINE_INDENT = 709; // 1,25 см в twips
const PAGE_MARGINS = { top: 1134, bottom: 1134, left: 1701, right: 850 }; // 20 / 20 / 30 / 15 мм

function decodeEntities(text) {
  return text
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&#x27;/g, "'");
}

function cleanRuns(runs) {
  const out = runs.filter((r) => r.text !== '' || r.break);
  if (!out.length) return [];
  out[0] = { ...out[0], text: out[0].text.replace(/^\s+/, '') };
  out[out.length - 1] = { ...out[out.length - 1], text: out[out.length - 1].text.replace(/\s+$/, '') };
  return out.filter((r) => r.text !== '' || r.break);
}

/**
 * Разбирает HTML редактора в простые блоки: абзацы, заголовки, списки, цитаты.
 */
export function parseEditorHtml(html) {
  const blocks = [];
  let current = null;
  let bold = 0;
  let italic = 0;
  const listStack = [];

  const startBlock = (type, extra = {}) => {
    if (current) finishBlock();
    current = { type, runs: [], ...extra };
  };
  const finishBlock = () => {
    if (!current) return;
    const runs = cleanRuns(current.runs);
    if (runs.length) blocks.push({ ...current, runs });
    current = null;
  };
  const addText = (raw) => {
    const text = decodeEntities(raw).replace(/\s+/g, ' ');
    if (!text) return;
    if (!current) current = { type: 'p', runs: [] };
    current.runs.push({ text, bold: bold > 0, italic: italic > 0 });
  };

  const tokenRe = /(<\/?[a-zA-Z][^>]*>)|([^<]+)/g;
  let m;
  while ((m = tokenRe.exec(String(html || '')))) {
    if (m[2] !== undefined) {
      addText(m[2]);
      continue;
    }
    const tagMatch = m[1].match(/^<\/?([a-zA-Z0-9]+)/);
    if (!tagMatch) continue;
    const tag = tagMatch[1].toLowerCase();
    const closing = m[1].startsWith('</');

    if (tag === 'strong' || tag === 'b') {
      bold = Math.max(0, bold + (closing ? -1 : 1));
    } else if (tag === 'em' || tag === 'i') {
      italic = Math.max(0, italic + (closing ? -1 : 1));
    } else if (tag === 'br') {
      if (!current) current = { type: 'p', runs: [] };
      current.runs.push({ text: '', break: true });
    } else if (tag === 'ul' || tag === 'ol') {
      if (closing) listStack.pop();
      else listStack.push(tag);
    } else if (tag === 'li') {
      if (closing) finishBlock();
      else startBlock('li', { listType: listStack[listStack.length - 1] || 'ul' });
    } else if (tag === 'h2' || tag === 'h3' || tag === 'h4') {
      if (closing) finishBlock();
      else startBlock(tag);
    } else if (tag === 'blockquote') {
      if (closing) finishBlock();
      else startBlock('quote');
    } else if (tag === 'p') {
      if (closing) finishBlock();
      else startBlock('p');
    } else if (tag === 'div') {
      if (closing) finishBlock();
      else if (!current) startBlock('p');
    }
  }
  finishBlock();
  return blocks;
}

function toTextRuns(runs) {
  return runs.map((r) => new TextRun({
    text: r.text,
    bold: r.bold || undefined,
    italics: r.italic || undefined,
    font: ACADEMIC_FONT,
    size: ACADEMIC_FONT_SIZE,
    ...(r.break ? { break: 1 } : {}),
  }));
}

/**
 * Генерирует docx из HTML редактора (или из простых абзацев)
 * с оформлением по требованиям к рефератам и курсовым работам.
 */
export async function buildDocxFromHtml(html, title = 'Результат обработки', { watermark = false } = {}) {
  const blocks = parseEditorHtml(html);
  const children = [];

  for (const block of blocks) {
    const runs = toTextRuns(block.runs);
    if (block.type === 'h2' || block.type === 'h3' || block.type === 'h4') {
      const level = block.type === 'h2' ? HeadingLevel.HEADING_2 : block.type === 'h3' ? HeadingLevel.HEADING_3 : HeadingLevel.HEADING_4;
      children.push(new Paragraph({
        heading: level,
        children: runs,
        alignment: AlignmentType.CENTER,
        spacing: { line: LINE_SPACING, lineRule: LineRuleType.AUTO, before: 240, after: 240 },
        indent: { firstLine: 0 },
      }));
    } else if (block.type === 'li' && block.listType === 'ol') {
      children.push(new Paragraph({
        children: runs,
        numbering: { reference: 'ordered-list', level: 0 },
        alignment: AlignmentType.JUSTIFIED,
        spacing: { line: LINE_SPACING, lineRule: LineRuleType.AUTO, after: 0 },
      }));
    } else if (block.type === 'li') {
      children.push(new Paragraph({
        children: runs,
        bullet: { level: 0 },
        alignment: AlignmentType.JUSTIFIED,
        spacing: { line: LINE_SPACING, lineRule: LineRuleType.AUTO, after: 0 },
      }));
    } else if (block.type === 'quote') {
      children.push(new Paragraph({
        children: runs,
        alignment: AlignmentType.JUSTIFIED,
        indent: { left: FIRST_LINE_INDENT, firstLine: FIRST_LINE_INDENT },
        border: {
          left: { style: BorderStyle.SINGLE, size: 8, color: '999999', space: 8 },
        },
        spacing: { line: LINE_SPACING, lineRule: LineRuleType.AUTO, after: 120 },
      }));
    } else {
      children.push(new Paragraph({
        children: runs,
        alignment: AlignmentType.JUSTIFIED,
        indent: { firstLine: FIRST_LINE_INDENT },
        spacing: { line: LINE_SPACING, lineRule: LineRuleType.AUTO, after: 0 },
      }));
    }
  }

  if (!children.length) {
    children.push(new Paragraph({ children: [new TextRun({ text: '', font: ACADEMIC_FONT, size: ACADEMIC_FONT_SIZE })] }));
  }

  const doc = new Document({
    creator: 'Текст по-человечески',
    title,
    description: 'Результат обработки текста',
    styles: {
      default: {
        document: {
          run: { font: ACADEMIC_FONT, size: ACADEMIC_FONT_SIZE },
          paragraph: { spacing: { line: LINE_SPACING, lineRule: LineRuleType.AUTO } },
        },
        heading2: { run: { font: ACADEMIC_FONT, size: ACADEMIC_FONT_SIZE, bold: true } },
        heading3: { run: { font: ACADEMIC_FONT, size: ACADEMIC_FONT_SIZE, bold: true } },
        heading4: { run: { font: ACADEMIC_FONT, size: ACADEMIC_FONT_SIZE, bold: true } },
      },
    },
    numbering: {
      config: [
        {
          reference: 'ordered-list',
          levels: [
            {
              level: 0,
              format: NumberFormat.DECIMAL,
              text: '%1.',
              alignment: AlignmentType.START,
              style: { paragraph: { indent: { left: 720, hanging: 360 } } },
            },
          ],
        },
      ],
    },
    sections: [{
      properties: {
        page: { margin: PAGE_MARGINS },
      },
      footers: {
        default: new Footer({
          children: [
            ...(watermark ? [new Paragraph({
              alignment: AlignmentType.CENTER,
              children: [new TextRun({ text: 'Text-Forme · бесплатная версия', font: ACADEMIC_FONT, size: 20 })],
            })] : []),
            new Paragraph({
              alignment: AlignmentType.CENTER,
              spacing: { line: LINE_SPACING, lineRule: LineRuleType.AUTO },
              indent: { firstLine: 0 },
              children: [
                new TextRun({
                  children: [PageNumber.CURRENT],
                  font: ACADEMIC_FONT,
                  size: ACADEMIC_FONT_SIZE,
                }),
              ],
            }),
          ],
        }),
      },
      children,
    }],
  });

  return Packer.toBuffer(doc);
}
