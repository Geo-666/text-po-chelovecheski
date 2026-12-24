import { parseEditorHtml } from './docx.js';

function escapeHtml(text) {
  return String(text)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function runsToHtml(runs) {
  return runs.map((run) => {
    if (run.break) return '<br>';
    let out = escapeHtml(run.text);
    if (run.italic) out = `<em>${out}</em>`;
    if (run.bold) out = `<strong>${out}</strong>`;
    return out;
  }).join('');
}

/**
 * Приводит HTML редактора к разметке академического документа
 * (реферат / курсовая работа): абзацы, заголовки по центру, списки, цитаты.
 * Оформление задаётся классами acad-* в public/styles.css.
 */
export function formatAcademicHtml(html) {
  const blocks = parseEditorHtml(html);
  const parts = [];
  let openList = null;

  const closeList = () => {
    if (openList) {
      parts.push(`</${openList}>`);
      openList = null;
    }
  };

  for (const block of blocks) {
    if (block.type === 'li') {
      const tag = block.listType === 'ol' ? 'ol' : 'ul';
      if (openList !== tag) {
        closeList();
        parts.push(`<${tag} class="acad-list">`);
        openList = tag;
      }
      parts.push(`<li class="acad-li">${runsToHtml(block.runs)}</li>`);
      continue;
    }

    closeList();
    const content = runsToHtml(block.runs);

    if (block.type === 'h2' || block.type === 'h3' || block.type === 'h4') {
      const level = block.type === 'h2' ? 2 : block.type === 'h3' ? 3 : 4;
      parts.push(`<h${level} class="acad-heading">${content}</h${level}>`);
    } else if (block.type === 'quote') {
      parts.push(`<blockquote class="acad-quote">${content}</blockquote>`);
    } else {
      parts.push(`<p class="acad-p">${content}</p>`);
    }
  }
  closeList();

  return `<article class="acad-page">${parts.join('')}</article>`;
}
