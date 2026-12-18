import { splitSentences } from '../rewriting/engine.js';
import {
  NATURAL_RULES, SIMPLE_RULES, WARM_RULES, BUSINESS_RULES,
} from '../rewriting/strategies.js';

const NUM_RE = /\b\d{1,2}[./-]\d{1,2}[./-]\d{2,4}\b|\b\d{1,2}:\d{2}\b|\b\d{1,3}(?:[ \u00A0]\d{3})+(?:[.,]\d+)?\b|\b\d+(?:[.,]\d+)?\b/g;

// Служебные слова и слова из словаря замен не считаются именами собственными.
const STOP_WORDS = new Set([
  'я', 'он', 'она', 'они', 'мы', 'вы', 'ты', 'оно', 'это', 'этот', 'эта', 'эти',
  'тот', 'та', 'те', 'однако', 'но', 'и', 'а', 'также', 'кроме', 'помимо', 'поэтому',
  'таким', 'получается', 'вывод', 'например', 'важно', 'следует', 'необходимо',
  'нужно', 'стоит', 'сейчас', 'сегодня', 'в', 'на', 'по', 'из', 'для', 'с', 'к', 'у',
  'о', 'об', 'от', 'до', 'при', 'после', 'перед', 'между', 'через', 'если', 'когда',
  'чтобы', 'как', 'что', 'который', 'которая', 'которые', 'которое', 'данный',
  'данная', 'данное', 'его', 'её', 'их', 'всё', 'все', 'некоторые', 'многие',
  'большинство', 'хочу', 'давайте', 'отмечу', 'короче', 'показать', 'рассказать',
  'убрать', 'ребята', 'вместе', 'теперь', 'далее', 'затем',
]);
for (const rules of [NATURAL_RULES, SIMPLE_RULES, WARM_RULES, BUSINESS_RULES]) {
  for (const [from] of rules) {
    for (const word of from.split(/[\s,]+/)) {
      if (word.length > 1) STOP_WORDS.add(word.toLowerCase());
    }
  }
}

function normalizeName(word) {
  return word.toLowerCase().replace(/ё/g, 'е');
}

function normalizeNumber(value) {
  return value.replace(/[ \u00A0]/g, '');
}

/* --------------------------- Даты в разных форматах --------------------------- */

const MONTHS_GENITIVE = {
  января: 1, февраля: 2, марта: 3, апреля: 4, мая: 5, июня: 6,
  июля: 7, августа: 8, сентября: 9, октября: 10, ноября: 11, декабря: 12,
};

const NUM_DATE_SOURCE = '\\b(\\d{1,2})[./-](\\d{1,2})[./-](\\d{2,4})\\b';
const ISO_DATE_SOURCE = '\\b(\\d{4})-(\\d{2})-(\\d{2})\\b';
const WORD_DATE_SOURCE = `\\b(\\d{1,2})\\s+(${Object.keys(MONTHS_GENITIVE).join('|')})\\s+(\\d{4})\\b`;

function pad2(value) {
  return String(value).padStart(2, '0');
}

/** Канонический ключ даты YYYY-MM-DD или null, если дата некорректна. */
function canonicalDate(day, month, year) {
  const d = Number(day);
  const m = Number(month);
  let y = Number(year);
  if (y < 100) y += 2000;
  if (!Number.isInteger(d) || !Number.isInteger(m) || !Number.isInteger(y)) return null;
  if (d < 1 || d > 31 || m < 1 || m > 12 || y < 1900 || y > 2100) return null;
  return `${y}-${pad2(m)}-${pad2(d)}`;
}

/**
 * Извлекает даты из текста в разных форматах: 15.05.2026, 15/05/2026,
 * 2026-05-15, «15 мая 2026 года». Возвращает Map: YYYY-MM-DD -> исходное написание.
 */
export function extractDates(text) {
  const found = new Map();
  const str = String(text || '');
  let m;
  const numRe = new RegExp(NUM_DATE_SOURCE, 'g');
  while ((m = numRe.exec(str))) {
    const key = canonicalDate(m[1], m[2], m[3]);
    if (key && !found.has(key)) found.set(key, m[0]);
  }
  const isoRe = new RegExp(ISO_DATE_SOURCE, 'g');
  while ((m = isoRe.exec(str))) {
    const key = canonicalDate(m[3], m[2], m[1]);
    if (key && !found.has(key)) found.set(key, m[0]);
  }
  const wordRe = new RegExp(WORD_DATE_SOURCE, 'gi');
  while ((m = wordRe.exec(str))) {
    const month = MONTHS_GENITIVE[m[2].toLowerCase()];
    const key = canonicalDate(m[1], month, m[3]);
    if (key && !found.has(key)) found.set(key, m[0]);
  }
  return found;
}

/** Если число — дата вида DD.MM.YYYY, возвращает её канонический ключ. */
function dateKeyFromNumber(value) {
  const m = /^(\d{1,2})[./-](\d{1,2})[./-](\d{2,4})$/.exec(String(value));
  return m ? canonicalDate(m[1], m[2], m[3]) : null;
}

export function extractNumbers(text) {
  const found = new Set();
  const re = new RegExp(NUM_RE.source, 'g');
  let m;
  while ((m = re.exec(text))) {
    found.add(normalizeNumber(m[0]));
  }
  return [...found];
}

export function extractNames(text) {
  const names = new Map(); // value -> { exact: boolean }
  const flat = text.replace(/\n+/g, ' ');
  const sentences = splitSentences(flat);
  for (const sentence of sentences) {
    const tokens = [];
    const re = /[A-Za-zА-Яа-яЁё][A-Za-zА-Яа-яЁё-]*/g;
    let m;
    while ((m = re.exec(sentence))) {
      tokens.push(m[0]);
    }
    for (let i = 0; i < tokens.length; i++) {
      const word = tokens[i];
      if (!/^[A-ZА-ЯЁ]/.test(word)) continue;
      if (word === 'Я') continue;
      const isFirst = i === 0;
      const prevCap = i > 0 && /^[A-ZА-ЯЁ]/.test(tokens[i - 1]);
      const nextCap = i + 1 < tokens.length && /^[A-ZА-ЯЁ]/.test(tokens[i + 1]);
      const isAbbr = word.length >= 2 && word === word.toUpperCase() && /[А-ЯЁA-Z]/.test(word);
      const lower = normalizeName(word);
      if (isFirst && !prevCap && !nextCap && !isAbbr) {
        // Первое слово предложения считаем именем, только если оно не служебное
        if (STOP_WORDS.has(lower)) continue;
      }
      if (isFirst && STOP_WORDS.has(lower) && !isAbbr) continue;
      if (!isFirst && STOP_WORDS.has(lower) && !isAbbr) continue;
      const exact = isAbbr;
      if (!names.has(lower)) names.set(lower, { exact });
    }
    // Аббревиатуры внутри предложения
    const abbrRe = /\b[А-ЯЁA-Z]{2,}\b/g;
    while ((m = abbrRe.exec(sentence))) {
      const lower = normalizeName(m[0]);
      if (!names.has(lower)) names.set(lower, { exact: true });
    }
  }
  return names;
}

/**
 * Извлекает значимые токены: числа (включая даты, время, суммы) и имена собственные.
 */
export function extractSignificantTokens(text) {
  const tokens = [];
  for (const value of extractNumbers(text)) {
    tokens.push({ value, kind: 'number' });
  }
  for (const [value, meta] of extractNames(text)) {
    tokens.push({ value, kind: 'name', exact: meta.exact });
  }
  return tokens;
}

function normalizeForSearch(text) {
  return String(text)
    .toLowerCase()
    .replace(/ё/g, 'е')
    .replace(/(\d)[ \u00A0](?=\d)/g, '$1');
}

function escapeRegExp(str) {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function containsToken(normalizedResult, token) {
  if (token.kind === 'number') {
    const value = normalizeNumber(token.value);
    const re = new RegExp(`(?<!\\d)${escapeRegExp(value)}(?!\\d)`);
    return re.test(normalizedResult);
  }
  if (token.exact) {
    const re = new RegExp(`(?<![а-яa-z])${escapeRegExp(token.value)}(?![а-яa-z])`);
    return re.test(normalizedResult);
  }
  const base = token.value;
  const prefix = base.length <= 3 ? base : base.slice(0, Math.max(3, base.length - 2));
  const re = new RegExp(`(?<![а-яa-z])${escapeRegExp(prefix)}`);
  return re.test(normalizedResult);
}

/**
 * Проверяет, что все числа и имена собственные из оригинала сохранились в результате.
 * @returns {{verified: boolean, checked: number, discrepancies: Array<{value: string, kind: string, reason: string}>}}
 */
export function verifyFacts(original, result) {
  const tokens = extractSignificantTokens(original);
  const normalizedResult = normalizeForSearch(result);
  const resultDates = extractDates(result);
  const discrepancies = [];
  for (const token of tokens) {
    let present;
    if (token.kind === 'number') {
      // Даты сравниваем в каноническом виде: 15.05.2026 == «15 мая 2026 года».
      const dateKey = dateKeyFromNumber(token.value);
      present = dateKey ? resultDates.has(dateKey) : containsToken(normalizedResult, token);
    } else {
      present = containsToken(normalizedResult, token);
    }
    if (!present) {
      discrepancies.push({ value: token.value, kind: token.kind, reason: 'missing' });
    }
  }
  return {
    verified: discrepancies.length === 0,
    checked: tokens.length,
    discrepancies,
  };
}
