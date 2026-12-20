import { STYLES } from '../config.js';
import { getRulesForStyle, STYLE_SENTENCE_PARAMS } from './strategies.js';

const ABBREVIATIONS = new Set([
  'т', 'е', 'д', 'п', 'др', 'пр', 'см', 'ср', 'г', 'гг', 'в', 'вв', 'ул', 'д', 'кв',
  'руб', 'млн', 'млрд', 'тыс', 'им', 'проф', 'акад', 'доц', 'канд', 'ед', 'экз',
  'рис', 'табл', 'стр', 'с', 'п', 'пп', 'ст', 'ч', 'гл', 'разд', 'напр', 'ок', 'т.к',
]);

export function normalizeInput(text) {
  return String(text ?? '')
    .replace(/\r\n?/g, '\n')
    .replace(/\u00A0/g, ' ')
    .replace(/\t/g, ' ')
    .replace(/[ ]+\n/g, '\n')
    .trim();
}

export function splitParagraphs(text) {
  return normalizeInput(text)
    .split(/\n+/)
    .map((p) => p.replace(/[ ]{2,}/g, ' ').trim())
    .filter(Boolean);
}

export function escapeHtml(text) {
  return String(text)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export function capitalizeFirst(text) {
  if (!text) return text;
  const idx = text.search(/[A-Za-zÀ-ÖØ-öø-ÿŒœА-Яа-яЁё]/);
  if (idx === -1) return text;
  return text.slice(0, idx) + text[idx].toUpperCase() + text.slice(idx + 1);
}

/**
 * Делит абзац на предложения, учитывая сокращения, инициалы и числа с точкой.
 */
export function splitSentences(text) {
  const sentences = [];
  let start = 0;
  const isSentenceEnd = '.!?…';
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (!isSentenceEnd.includes(ch)) continue;
    let j = i;
    while (j + 1 < text.length && isSentenceEnd.includes(text[j + 1])) j++;
    const after = text.slice(j + 1);
    const spaceMatch = after.match(/^\s+/);
    const nextChar = spaceMatch ? after[spaceMatch[0].length] : undefined;

    if (!spaceMatch) {
      const nextNoSpace = text[j + 1];
      if (nextNoSpace === undefined) {
        sentences.push(text.slice(start, j + 1).trim());
        start = text.length;
        break;
      }
      const before = text.slice(start, i);
      const rawWord = (before.match(/([A-Za-zÀ-ÖØ-öø-ÿŒœА-Яа-яЁё]+)$/) || [])[1] || '';
      const isInitial = rawWord.length === 1 && /[А-ЯЁA-ZÀ-ÖØ-ÞŒ]/.test(rawWord);
      const isAbbrev = ABBREVIATIONS.has(rawWord.toLowerCase());
      const digitAround = /\d$/.test(before) || /\d/.test(nextNoSpace);
      // Дата, число, инициал или сокращение без пробела — не конец предложения
      if (ch === '.' && (isInitial || isAbbrev || digitAround)) {
        i = j;
        continue;
      }
      if (/[A-ZА-ЯЁÀ-ÖØ-ÞŒ]/.test(nextNoSpace)) {
        sentences.push(text.slice(start, j + 1).trim());
        start = j + 1;
        i = start - 1;
        continue;
      }
      i = j;
      continue;
    }
    if (!nextChar) {
      sentences.push(text.slice(start, j + 1).trim());
      start = text.length;
      break;
    }
    if (!/[A-ZА-ЯЁÀ-ÖØ-ÞŒ«"„\d]/.test(nextChar)) {
      i = j;
      continue;
    }
    if (ch === '.') {
      const before = text.slice(start, i);
      const wordMatch = before.match(/([A-Za-zÀ-ÖØ-öø-ÿŒœА-Яа-яЁё]+)$/);
      const rawWord = wordMatch ? wordMatch[1] : '';
      const word = rawWord.toLowerCase();
      if (ABBREVIATIONS.has(word)) {
        i = j;
        continue;
      }
      if (rawWord.length === 1 && /[А-ЯЁA-ZÀ-ÖØ-ÞŒ]/.test(rawWord)) {
        i = j;
        continue;
      }
      if (/\d$/.test(before) && /\d/.test(nextChar)) {
        i = j;
        continue;
      }
    }
    sentences.push(text.slice(start, j + 1).trim());
    start = j + 1 + spaceMatch[0].length;
    i = start - 1;
  }
  const tail = text.slice(start).trim();
  if (tail) sentences.push(tail);
  return sentences.filter(Boolean);
}

function escapeRegExp(str) {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * Заменяет фразы по словарю. Фрагменты с цифрами, аббревиатуры и слова
 * с заглавной внутри (имена собственные) не изменяются.
 */
export function applyRules(text, rules) {
  let out = text;
  for (const [from, to] of rules) {
    const re = new RegExp(
      `(?<![A-Za-zÀ-ÖØ-öø-ÿŒœА-Яа-яЁё])${escapeRegExp(from)}(?![A-Za-zÀ-ÖØ-öø-ÿŒœА-Яа-яЁё])`,
      'gi',
    );
    out = out.replace(re, (matched) => {
      if (/\d/.test(matched)) return matched;
      if (matched.length > 1 && matched === matched.toUpperCase() && /[А-ЯЁA-ZÀ-ÖØ-ÞŒ]/.test(matched)) {
        return matched;
      }
      if (/[A-ZА-ЯЁÀ-ÖØ-ÞŒ]/.test(matched.slice(1))) return matched;
      const first = matched[0];
      const isCapitalized = first === first.toUpperCase() && first !== first.toLowerCase();
      if (!to) return '';
      if (isCapitalized) {
        const idx = to.search(/[A-Za-zÀ-ÖØ-öø-ÿŒœА-Яа-яЁё]/);
        if (idx === -1) return to;
        return to.slice(0, idx) + to[idx].toUpperCase() + to.slice(idx + 1);
      }
      return to;
    });
  }
  return out;
}

function wordCount(text) {
  return text.split(/\s+/).filter(Boolean).length;
}

function splitLongSentence(sentence, params, depth = 0) {
  const s = sentence.trim();
  if (!s) return [];
  const total = wordCount(s);
  if (total <= params.maxWords || depth >= 4) return [s];

  const candidates = [];
  const addMatches = (re, makeReplacement) => {
    re.lastIndex = 0;
    let m;
    while ((m = re.exec(s))) {
      const before = s.slice(0, m.index);
      const after = s.slice(m.index + m[0].length);
      if (wordCount(before) < 3 || wordCount(after) < 3) continue;
      candidates.push({
        index: m.index,
        end: m.index + m[0].length,
        replacement: makeReplacement(m),
        distance: Math.abs(m.index + m[0].length - s.length / 2),
      });
    }
  };

  addMatches(/,\s+а(?!\s+также)\s+/gi, () => '. А ');
  addMatches(/,\s+но\s+/gi, () => '. Но ');
  addMatches(/,\s+однако\s+/gi, () => '. Однако ');
  addMatches(/,\s+поэтому\s+/gi, () => '. Поэтому ');
  addMatches(/,\s+при этом\s+/gi, () => '. При этом ');
  addMatches(/,\s+так что\s+/gi, () => '. Так что ');
  addMatches(/,\s+зато\s+/gi, () => '. Зато ');
  if (params.breakSemicolon) addMatches(/;\s+/g, () => '. ');
  if (params.breakAnd && total >= params.andMinWords) addMatches(/,\s+и\s+/gi, () => '. И ');

  if (!candidates.length) return [s];
  candidates.sort((a, b) => a.distance - b.distance);
  const c = candidates[0];
  let right = s.slice(c.end);
  if (c.replacement === '. ') right = capitalizeFirst(right);
  const leftPart = `${s.slice(0, c.index)}.`;
  const rightPart = c.replacement + right;
  return [
    ...splitLongSentence(leftPart, params, depth + 1),
    ...splitLongSentence(rightPart, params, depth + 1),
  ];
}

export function cleanupText(text) {
  return text
    .replace(/[ ]{2,}/g, ' ')
    .replace(/\s+([,.;:!?])/g, '$1')
    .replace(/([,;:])(?=[A-Za-zÀ-ÖØ-öø-ÿŒœА-Яа-яЁё«"])/g, '$1 ')
    .replace(/([.!?…])(?=[A-Za-zÀ-ÖØ-öø-ÿŒœА-Яа-яЁё])/g, '$1 ')
    .replace(/([.!?…])\s{2,}/g, '$1 ')
    .trim();
}

/**
 * Переписывает текст в заданном стиле, сохраняя числа, имена и факты.
 * @returns {{text: string, html: string, paragraphs: string[]}}
 */
export function rewrite(text, style) {
  if (!STYLES.includes(style)) {
    const err = new Error('Неизвестный стиль');
    err.code = 'INVALID_STYLE';
    throw err;
  }
  const paragraphs = splitParagraphs(text);
  const rules = getRulesForStyle(style);
  const params = STYLE_SENTENCE_PARAMS[style];

  const outParagraphs = paragraphs
    .map((paragraph) => {
      const sentences = splitSentences(paragraph);
      const rewritten = [];
      for (const sentence of sentences) {
        const replaced = applyRules(sentence, rules);
        rewritten.push(...splitLongSentence(replaced, params));
      }
      return cleanupText(rewritten.join(' '));
    })
    .filter(Boolean);

  // Тёплое вступление — только для русскоязычного текста: в латинице
  // русская фраза выглядела бы чужеродно.
  const letters = outParagraphs.join(' ').match(/\p{L}/gu) || [];
  const cyrillic = letters.filter((ch) => /[А-Яа-яЁё]/.test(ch)).length;
  const isRussian = letters.length > 0 && cyrillic / letters.length >= 0.5;
  if (
    style === 'warm'
    && isRussian
    && outParagraphs.length
    && !/^(уважаем|давайте|здравствуй|привет)/i.test(outParagraphs[0])
    && outParagraphs.join(' ').length > 60
  ) {
    outParagraphs[0] = `Давайте разберёмся. ${capitalizeFirst(outParagraphs[0])}`;
  }

  const resultText = outParagraphs.join('\n\n');
  const resultHtml = outParagraphs.map((p) => `<p>${escapeHtml(p)}</p>`).join('');
  return { text: resultText, html: resultHtml, paragraphs: outParagraphs };
}
