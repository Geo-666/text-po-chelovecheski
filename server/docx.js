import {
  Document, Packer, Paragraph, TextRun, HeadingLevel, AlignmentType,
  BorderStyle, NumberFormat,
} from 'docx';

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
    ...(r.break ? { break: 1 } : {}),
  }));
}

/**
 * Генерирует docx из HTML редактора (или из простых абзацев).
 */
export async function buildDocxFromHtml(html, title = 'Результат обработки') {
  const blocks = parseEditorHtml(html);
  const children = [];

  for (const block of blocks) {
    const runs = toTextRuns(block.runs);
    if (block.type === 'h2') {
      children.push(new Paragraph({ heading: HeadingLevel.HEADING_2, children: runs, spacing: { before: 240, after: 120 } }));
    } else if (block.type === 'h3') {
      children.push(new Paragraph({ heading: HeadingLevel.HEADING_3, children: runs, spacing: { before: 200, after: 100 } }));
    } else if (block.type === 'h4') {
      children.push(new Paragraph({ heading: HeadingLevel.HEADING_4, children: runs, spacing: { before: 160, after: 80 } }));
    } else if (block.type === 'li' && block.listType === 'ol') {
      children.push(new Paragraph({
        children: runs,
        numbering: { reference: 'ordered-list', level: 0 },
        spacing: { after: 80 },
      }));
    } else if (block.type === 'li') {
      children.push(new Paragraph({ children: runs, bullet: { level: 0 }, spacing: { after: 80 } }));
    } else if (block.type === 'quote') {
      children.push(new Paragraph({
        children: runs,
        indent: { left: 480 },
        border: {
          left: { style: BorderStyle.SINGLE, size: 12, color: 'FFD166', space: 8 },
        },
        spacing: { after: 200 },
      }));
    } else {
      children.push(new Paragraph({ children: runs, spacing: { after: 200 }, alignment: AlignmentType.LEFT }));
    }
  }

  if (!children.length) {
    children.push(new Paragraph({ children: [new TextRun('')] }));
  }

  const doc = new Document({
    creator: 'Текст по-человечески',
    title,
    description: 'Результат обработки текста',
    styles: {
      default: {
        document: {
          run: { font: 'Golos Text', size: 24 },
        },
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
    sections: [{ properties: {}, children }],
  });

  return Packer.toBuffer(doc);
}
