/**
 * Переписывание текста нейросетью GigaChat с сохранением фактов.
 *
 * Схема: промпт с инвариантами -> GigaChat -> очистка ответа -> авто-сверка
 * фактов. Если факты потеряны — одна повторная попытка с указанием пропусков.
 * Если нейросеть недоступна — автоматический откат на движок на правилах.
 *
 * Физлицам GigaChat доступен один параллельный поток, поэтому запросы
 * сериализуются через очередь.
 */
import {
  cleanupText, escapeHtml, normalizeInput, splitParagraphs, splitSentences, rewrite as rulesRewrite,
} from '../rewriting/engine.js';
import { verifyFacts } from '../factcheck/factcheck.js';
import { chatCompletion, isGigaChatConfigured, GigaChatError } from './gigachat.js';

const STYLE_INSTRUCTIONS = {
  natural: 'живая, естественная речь без канцелярита и штампов',
  simple: 'простые понятные предложения и ясные формулировки, без усложнений',
  warm: 'дружелюбный, человечный, тёплый тон',
  business: 'деловой, собранный тон, по делу, без лишних слов, но со всеми мыслями',
};

/* --------------------- Определение языка исходного текста --------------------- */

const LANGUAGE_NAMES = {
  ru: 'русском',
  en: 'английском',
  fr: 'французском',
  es: 'испанском',
  pt: 'португальском',
};

const LANGUAGE_TITLES = {
  ru: 'русский',
  en: 'английский',
  fr: 'французский',
  es: 'испанский',
  pt: 'португальский',
};

// Служебные слова для грубой оценки языка по латинице. Модель всё равно
// перепроверяет язык сама, но явное название в промпте снижает риск перевода.
const LATIN_HINTS = {
  en: [
    'the', 'and', 'is', 'are', 'was', 'were', 'of', 'to', 'in', 'that', 'it', 'for',
    'with', 'on', 'as', 'this', 'be', 'have', 'has', 'not', 'but', 'from', 'or', 'by',
    'at', 'an', 'they', 'we', 'you', 'he', 'she', 'will', 'would', 'can', 'could',
    'should', 'there', 'their', 'its', 'which', 'who', 'what', 'when', 'where', 'how',
    'all', 'some', 'more', 'most', 'than', 'then', 'so', 'if', 'about', 'after',
    'before', 'into', 'over', 'under', 'also', 'however', 'therefore', 'because', 'while',
  ],
  fr: [
    'le', 'la', 'les', 'des', 'un', 'une', 'est', 'sont', 'dans', 'pour', 'avec', 'sur',
    'pas', 'que', 'qui', 'mais', 'comme', 'plus', 'au', 'aux', 'du', 'de', 'et', 'en',
    'il', 'elle', 'nous', 'vous', 'ce', 'cette', 'ces', 'être', 'avoir', 'fait', 'très',
    'aussi', 'encore', 'déjà', 'toujours', 'jamais', 'tout', 'tous', 'toute', 'toutes',
    'autre', 'autres', 'même', 'chaque', 'plusieurs', 'quelques', 'alors', 'ainsi', 'puis',
    'ensuite', 'enfin',
  ],
  es: [
    'el', 'la', 'los', 'las', 'un', 'una', 'unos', 'unas', 'del', 'al', 'en', 'con',
    'sin', 'por', 'para', 'sobre', 'hasta', 'desde', 'contra', 'según', 'y', 'e', 'o',
    'u', 'pero', 'sino', 'aunque', 'porque', 'como', 'cuando', 'donde', 'que', 'quien',
    'cual', 'lo', 'le', 'les', 'se', 'su', 'sus', 'mi', 'mis', 'tu', 'tus', 'es', 'son',
    'era', 'fueron', 'ser', 'estar', 'está', 'están', 'hay', 'ha', 'han', 'tiene',
    'tienen', 'hacer', 'hace', 'más', 'menos', 'muy', 'también', 'todavía', 'ya',
    'siempre', 'nunca', 'nada', 'todo', 'todos', 'toda', 'todas', 'otro', 'otra', 'mismo',
    'cada', 'varios', 'entonces', 'así', 'luego', 'después', 'antes', 'ahora', 'hoy',
  ],
  pt: [
    'o', 'a', 'os', 'as', 'um', 'uma', 'uns', 'umas', 'do', 'da', 'dos', 'das', 'em',
    'no', 'na', 'nos', 'nas', 'com', 'sem', 'por', 'pelo', 'pela', 'para', 'sobre',
    'entre', 'até', 'desde', 'durante', 'contra', 'segundo', 'e', 'ou', 'mas', 'porém',
    'porque', 'como', 'quando', 'onde', 'se', 'que', 'quem', 'qual', 'quais', 'cujo',
    'cuja', 'lhe', 'lhes', 'seu', 'sua', 'seus', 'suas', 'meu', 'minha', 'é', 'são',
    'era', 'foram', 'ser', 'estar', 'está', 'estão', 'há', 'tem', 'têm', 'ter', 'fazer',
    'faz', 'fazem', 'mais', 'menos', 'muito', 'também', 'ainda', 'já', 'sempre', 'nunca',
    'tudo', 'todo', 'todos', 'toda', 'todas', 'outro', 'outra', 'mesmo', 'mesma', 'cada',
    'vários', 'algumas', 'alguns', 'então', 'assim', 'depois', 'antes', 'agora', 'hoje',
  ],
};

/**
 * Определяет язык текста среди поддерживаемых: ru, en, fr, es, pt.
 * Возвращает null, если в тексте нет букв.
 */
export function detectTextLanguage(text) {
  const str = String(text || '');
  const allLetters = str.match(/\p{L}/gu) || [];
  if (!allLetters.length) return null;
  const cyrillic = allLetters.filter((ch) => /[А-Яа-яЁё]/.test(ch)).length;
  if (cyrillic / allLetters.length >= 0.5) return 'ru';

  const words = str.toLowerCase().match(/[a-zà-öø-ÿœ]+/g) || [];
  const scores = { en: 0, fr: 0, es: 0, pt: 0 };
  for (const [lang, hints] of Object.entries(LATIN_HINTS)) {
    const set = new Set(hints);
    for (const word of words) {
      if (set.has(word)) scores[lang] += 1;
    }
  }
  const lower = str.toLowerCase();
  if (/[ñ¿¡]/.test(lower)) scores.es += 3;
  if (/[ãõ]/.test(lower)) scores.pt += 3;
  if (/œ/.test(lower)) scores.fr += 3;
  if (/ç/.test(lower)) {
    scores.pt += 1;
    scores.fr += 1;
  }

  let best = 'en';
  let bestScore = scores.en;
  for (const lang of ['fr', 'es', 'pt']) {
    if (scores[lang] > bestScore) {
      best = lang;
      bestScore = scores[lang];
    }
  }
  return best;
}

/** Письменность текста: 'cyr' для кириллицы, 'lat' для латиницы, null — букв нет. */
function scriptOf(text) {
  const letters = String(text || '').match(/\p{L}/gu) || [];
  if (!letters.length) return null;
  const cyrillic = letters.filter((ch) => /[А-Яа-яЁё]/.test(ch)).length;
  return cyrillic / letters.length >= 0.5 ? 'cyr' : 'lat';
}

function scriptMatches(original, result) {
  const a = scriptOf(original);
  const b = scriptOf(result);
  return !a || !b || a === b;
}

const BASE_INVARIANTS = [
  'Обязательные правила:',
  '- Сохрани смысл, факты, имена собственные, названия организаций, аббревиатуры, числа, даты, время, суммы, проценты и единицы измерения без изменений.',
  '- Не добавляй новых фактов и не удаляй существующие. Не меняй авторскую позицию.',
  '- Не сокращай текст: сохрани все мысли, детали и примеры исходного текста. Не пересказывай и не выбрасывай предложения.',
  '- Длина результата должна быть примерно такой же, как у исходного текста (допустимое отклонение — до 15%).',
  '- Не используй Markdown, заголовки, списки и пояснения.',
  '- Верни только переписанный текст на том же языке, на котором написан исходный (русский, английский, французский, испанский или португальский). Не переводи текст на другой язык.',
  '- Сохрани деление на абзацы, если оно есть в исходном тексте.',
].join('\n');

// Для нерусских языков промпт строится на английском: длинный русский промпт
// подталкивает GigaChat переводить латинский текст на русский.
const STYLE_INSTRUCTIONS_EN = {
  natural: 'lively, natural speech without bureaucratic clichés or stock phrases',
  simple: 'simple, clear sentences and plain wording, nothing complicated',
  warm: 'a friendly, human, warm tone',
  business: 'a businesslike, concise tone, to the point, without extra words, but keeping all the ideas',
};

const BASE_INVARIANTS_EN = [
  'Mandatory rules:',
  '- Keep the meaning, facts, proper names, organization names, abbreviations, numbers, dates, times, amounts, percentages and units of measurement unchanged.',
  '- Do not add new facts and do not remove existing ones. Do not change the author\'s position.',
  '- Do not shorten the text: keep every idea, detail and example of the source text. Do not summarize or drop sentences.',
  '- The result length must be approximately the same as the source text (deviation up to 15%).',
  '- Do not use Markdown, headings, lists or explanations.',
  '- Return only the rewritten text in the same language as the source text. Do not translate it into another language.',
  '- Keep the paragraph breaks if the source text has them.',
].join('\n');

const LANGUAGE_EN_NAMES = {
  en: 'English',
  fr: 'French',
  es: 'Spanish',
  pt: 'Portuguese',
};

export function buildSystemPrompt(style, missingFacts, options = {}) {
  const language = options.language && LANGUAGE_TITLES[options.language] ? options.language : null;
  if (language && language !== 'ru') {
    const title = LANGUAGE_EN_NAMES[language];
    const styleText = STYLE_INSTRUCTIONS_EN[style] || STYLE_INSTRUCTIONS_EN.natural;
    const lines = [
      `You are a text editor. Rewrite the user's text in the following style: ${styleText}.`,
      `The source text is written in ${title}. Reply ONLY with the rewritten text in ${title}. Do not translate the text into another language.`,
      BASE_INVARIANTS_EN,
    ];
    if (options.partial) {
      lines.push('This is a part of a longer text. Rewrite it in full, sentence by sentence, without summarizing or omitting anything.');
    }
    if (missingFacts && missingFacts.length) {
      lines.push(
        'Last time you changed or lost this data. Keep it verbatim:',
        `- ${missingFacts.slice(0, 20).join('; ')}.`,
      );
    }
    return lines.join('\n');
  }

  const styleText = STYLE_INSTRUCTIONS[style] || STYLE_INSTRUCTIONS.natural;
  const lines = [
    `Ты — редактор текста. Перепиши текст пользователя на том же языке, на котором он написан, в заданном стиле: ${styleText}.`,
    BASE_INVARIANTS,
  ];
  if (language) {
    const title = LANGUAGE_TITLES[language];
    const name = LANGUAGE_NAMES[language];
    lines.push(
      `Язык исходного текста — ${title}. Ответ должен быть строго на ${name} языке: не переводи текст и не меняй язык.`,
    );
  }
  if (options.partial) {
    lines.push(
      'Это часть большого текста. Перепиши её целиком, предложение за предложением, ничего не обобщая и не пропуская.',
    );
  }
  if (missingFacts && missingFacts.length) {
    lines.push(
      'В прошлый раз ты изменил или потерял эти данные. Обязательно сохрани их дословно:',
      `- ${missingFacts.slice(0, 20).join('; ')}.`,
    );
  }
  return lines.join('\n');
}

/**
 * Делит текст на фрагменты до maxChars, чтобы нейросеть не сжимала длинный
 * текст целиком: абзацы группируются, а слишком большой абзац режется по
 * предложениям (и, в крайнем случае, по словам).
 */
export function splitIntoChunks(text, maxChars = 2000) {
  const chunks = [];
  let current = '';
  const flush = () => {
    if (current.trim()) chunks.push(current.trim());
    current = '';
  };
  const addParagraph = (paragraph) => {
    if (current && current.length + 2 + paragraph.length > maxChars) flush();
    current = current ? `${current}\n\n${paragraph}` : paragraph;
  };

  for (const paragraph of splitParagraphs(text)) {
    if (paragraph.length <= maxChars) {
      addParagraph(paragraph);
      continue;
    }
    flush();
    let part = '';
    const flushPart = () => {
      if (part.trim()) chunks.push(part.trim());
      part = '';
    };
    for (const sentence of splitSentences(paragraph)) {
      if (sentence.length > maxChars) {
        flushPart();
        let wordPart = '';
        for (const word of sentence.split(/\s+/)) {
          if (wordPart && wordPart.length + 1 + word.length > maxChars) {
            chunks.push(wordPart);
            wordPart = '';
          }
          wordPart = wordPart ? `${wordPart} ${word}` : word;
        }
        if (wordPart) chunks.push(wordPart);
        continue;
      }
      if (part && part.length + 1 + sentence.length > maxChars) flushPart();
      part = part ? `${part} ${sentence}` : sentence;
    }
    flushPart();
  }
  flush();
  return chunks;
}

/** Убирает обрамление ```...``` и лишние пробелы, если модель их вернула. */
function stripCodeFence(text) {
  let result = text.trim();
  const match = result.match(/^```[a-zA-Zа-яА-Я]*\s*\n([\s\S]*?)\n```$/);
  if (match) result = match[1].trim();
  return result;
}

function toParagraphs(content) {
  return splitParagraphs(stripCodeFence(content))
    .map((p) => cleanupText(p.replace(/[ ]{2,}/g, ' ')))
    .filter(Boolean);
}

function buildResult(paragraphs) {
  return {
    text: paragraphs.join('\n\n'),
    html: paragraphs.map((p) => `<p>${escapeHtml(p)}</p>`).join(''),
    paragraphs,
  };
}

/** Складывает расход токенов нескольких запросов (первая попытка + повтор). */
function addUsage(a, b) {
  if (!a && !b) return null;
  if (!a) return b;
  if (!b) return a;
  const prompt = (Number(a.prompt_tokens) || 0) + (Number(b.prompt_tokens) || 0);
  const completion = (Number(a.completion_tokens) || 0) + (Number(b.completion_tokens) || 0);
  const total = (Number(a.total_tokens) || 0) + (Number(b.total_tokens) || 0);
  return {
    prompt_tokens: prompt,
    completion_tokens: completion,
    total_tokens: total || prompt + completion,
  };
}

/* ------------------------- Очередь запросов ------------------------- */

let queue = Promise.resolve();

/** Выполняет задачу по очереди: у физлиц один параллельный поток (429). */
function enqueue(task) {
  const run = queue.then(task, task);
  queue = run.catch(() => {});
  return run;
}

/**
 * Переписывает текст через GigaChat.
 * @param {string} text исходный текст
 * @param {'natural'|'simple'|'warm'|'business'} style
 * @param {{deadlineMs?: number, strict?: boolean}} [options] бюджет времени на всю операцию;
 *   strict: true — не откатываться на правила, а пробросить ошибку
 * @returns {Promise<{text: string, html: string, paragraphs: string[],
 *   engine: 'gigachat'|'rules', fallback: boolean, fallbackReason: string|null,
 *   usage: object|null}>}
 */
export async function rewriteWithAi(text, style, options = {}) {
  const deadline = options.deadlineMs ? Date.now() + options.deadlineMs : Date.now() + 25_000;

  if (!isGigaChatConfigured()) {
    return {
      ...rulesRewrite(text, style),
      engine: 'rules',
      fallback: false,
      fallbackReason: 'gigachat_not_configured',
      usage: null,
    };
  }

  try {
    return await enqueue(async () => {
      const normalized = normalizeInput(text);
      const language = detectTextLanguage(normalized);
      const chunks = splitIntoChunks(normalized);
      const partial = chunks.length > 1;
      const paragraphs = [];
      let usage = null;

      for (const chunk of chunks) {
        const first = await chatCompletion(buildSystemPrompt(style, null, { partial, language }), chunk, {
          timeoutHint: Math.max(3000, deadline - Date.now()),
        });
        if (first.finishReason === 'length') {
          console.warn('[gigachat] ответ упёрся в лимит токенов — результат может быть короче исходного');
        }
        usage = addUsage(usage, first.usage);
        let partParagraphs = toParagraphs(first.content);
        if (!partParagraphs.length) {
          throw new GigaChatError('GIGACHAT_EMPTY_RESPONSE', 'GigaChat вернул пустой ответ');
        }
        // Модель иногда переводит текст на русский вопреки промпту — такой ответ не принимаем.
        if (!scriptMatches(chunk, partParagraphs.join('\n\n'))) {
          const retryLang = await chatCompletion(
            buildSystemPrompt(style, null, { partial, language }),
            chunk,
          );
          usage = addUsage(usage, retryLang.usage);
          const retryLangParagraphs = toParagraphs(retryLang.content);
          if (retryLangParagraphs.length && scriptMatches(chunk, retryLangParagraphs.join('\n\n'))) {
            partParagraphs = retryLangParagraphs;
          } else {
            throw new GigaChatError('GIGACHAT_LANGUAGE_MISMATCH', 'GigaChat перевёл текст на другой язык');
          }
        }

        // Одна повторная попытка с явным указанием потерянных данных — только для этого фрагмента.
        let facts = verifyFacts(chunk, partParagraphs.join('\n\n'));
        if (!facts.verified) {
          const retry = await chatCompletion(
            buildSystemPrompt(style, facts.discrepancies.map((d) => d.value || d.name || ''), { partial, language }),
            chunk,
          );
          usage = addUsage(usage, retry.usage);
          const retryParagraphs = toParagraphs(retry.content);
          if (retryParagraphs.length) {
            const retryFacts = verifyFacts(chunk, retryParagraphs.join('\n\n'));
            if (retryFacts.verified && scriptMatches(chunk, retryParagraphs.join('\n\n'))) {
              partParagraphs = retryParagraphs;
              facts = retryFacts;
            }
          }
        }
        paragraphs.push(...partParagraphs);
      }

      return {
        ...buildResult(paragraphs),
        engine: 'gigachat',
        fallback: false,
        fallbackReason: null,
        usage,
      };
    });
  } catch (err) {
    if (options.strict) throw err;
    // Откат на правила: сервис не должен падать из-за недоступности нейросети.
    return {
      ...rulesRewrite(text, style),
      engine: 'rules',
      fallback: true,
      fallbackReason: err instanceof GigaChatError ? err.code : 'GIGACHAT_ERROR',
      usage: null,
    };
  }
}

export { GigaChatError, isGigaChatConfigured };