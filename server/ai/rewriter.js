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
  cleanupText, escapeHtml, normalizeInput, splitParagraphs, rewrite as rulesRewrite,
} from '../rewriting/engine.js';
import { verifyFacts } from '../factcheck/factcheck.js';
import { chatCompletion, isGigaChatConfigured, GigaChatError } from './gigachat.js';

const STYLE_INSTRUCTIONS = {
  natural: 'живая, естественная речь без канцелярита и штампов',
  simple: 'простые короткие предложения, понятные формулировки',
  warm: 'дружелюбный, человечный, тёплый тон',
  business: 'деловой, лаконичный тон, по делу',
};

const BASE_INVARIANTS = [
  'Обязательные правила:',
  '- Сохрани смысл, факты, имена собственные, названия организаций, аббревиатуры, числа, даты, время, суммы, проценты и единицы измерения без изменений.',
  '- Не добавляй новых фактов и не удаляй существующие. Не меняй авторскую позицию.',
  '- Не используй Markdown, заголовки, списки и пояснения.',
  '- Верни только переписанный текст на русском языке.',
  '- Сохрани деление на абзацы, если оно есть в исходном тексте.',
].join('\n');

function buildSystemPrompt(style, missingFacts) {
  const styleText = STYLE_INSTRUCTIONS[style] || STYLE_INSTRUCTIONS.natural;
  const lines = [
    `Ты — редактор русского текста. Перепиши текст пользователя в заданном стиле: ${styleText}.`,
    BASE_INVARIANTS,
  ];
  if (missingFacts && missingFacts.length) {
    lines.push(
      'В прошлый раз ты изменил или потерял эти данные. Обязательно сохрани их дословно:',
      `- ${missingFacts.slice(0, 20).join('; ')}.`,
    );
  }
  return lines.join('\n');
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
      const first = await chatCompletion(buildSystemPrompt(style), normalized, {
        timeoutHint: Math.max(3000, deadline - Date.now()),
      });
      let paragraphs = toParagraphs(first.content);
      if (!paragraphs.length) {
        throw new GigaChatError('GIGACHAT_EMPTY_RESPONSE', 'GigaChat вернул пустой ответ');
      }

      let usage = first.usage || null;
      let facts = verifyFacts(normalized, paragraphs.join('\n\n'));
      if (!facts.verified) {
        // Одна повторная попытка с явным указанием потерянных данных.
        const retry = await chatCompletion(
          buildSystemPrompt(style, facts.discrepancies.map((d) => d.value || d.name || '')),
          normalized,
        );
        usage = addUsage(usage, retry.usage);
        const retryParagraphs = toParagraphs(retry.content);
        if (retryParagraphs.length) {
          const retryFacts = verifyFacts(normalized, retryParagraphs.join('\n\n'));
          if (retryFacts.verified) {
            paragraphs = retryParagraphs;
            facts = retryFacts;
          }
        }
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