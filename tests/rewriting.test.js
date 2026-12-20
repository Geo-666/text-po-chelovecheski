import test from 'node:test';
import assert from 'node:assert/strict';
import { rewrite, splitSentences, splitParagraphs } from '../server/rewriting/engine.js';
import { verifyFacts } from '../server/factcheck/factcheck.js';
import { STYLES } from '../server/config.js';

const SAMPLE = `В настоящее время студенты осуществляют исследование, а также представляют собой активную группу. Иван Петров в 2024 году получил 95 баллов, однако данные показатели являются важными.

Необходимо отметить, что 15.05.2025 в Москве прошла конференция, в которой приняли участие 120 человек. Таким образом, в рамках проекта удалось достичь поставленных целей, и это является важным результатом для МГУ.`;

test('все четыре стиля возвращают непустой результат', () => {
  for (const style of STYLES) {
    const result = rewrite(SAMPLE, style);
    assert.ok(result.text.length > 0, `стиль ${style} вернул пустой текст`);
    assert.ok(result.html.startsWith('<p>'), `стиль ${style} не сформировал HTML`);
    assert.ok(result.paragraphs.length >= 2, `стиль ${style} потерял абзацы`);
  }
});

test('инвариант: числа, даты и имена сохраняются во всех стилях', () => {
  for (const style of STYLES) {
    const result = rewrite(SAMPLE, style);
    const facts = verifyFacts(SAMPLE, result.text);
    assert.equal(facts.verified, true, `стиль ${style}: потеряны токены ${JSON.stringify(facts.discrepancies)}`);
    for (const token of ['2024', '95', '15.05.2025', '120', 'Иван', 'Петров', 'Москве', 'МГУ']) {
      assert.ok(result.text.includes(token), `стиль ${style}: в результате нет «${token}»`);
    }
  }
});

test('естественный стиль убирает канцелярит', () => {
  const result = rewrite('В настоящее время необходимо отметить, что данный подход является важным.', 'natural');
  assert.ok(result.text.startsWith('Сейчас'), result.text);
  assert.ok(result.text.includes('важно:'), result.text);
  assert.ok(!result.text.includes('В настоящее время'), result.text);
  assert.ok(!result.text.includes('данный'), result.text);
});

test('простой стиль дробит длинные предложения', () => {
  const long = 'Студенты подготовили доклад, а преподаватели проверили выводы, но итоговую оценку выставили позже, и все участники получили обратную связь в конце семестра.';
  const result = rewrite(long, 'simple');
  const sentences = splitSentences(result.text);
  assert.ok(sentences.length >= 2, `ожидалось разбиение, получено: ${result.text}`);
  assert.equal(verifyFacts(long, result.text).verified, true);
});

test('тёплый стиль смягчает формулировки', () => {
  const result = rewrite('Необходимо отметить, что проблема требует решения. Нужно исправить ошибку.', 'warm');
  const lower = result.text.toLowerCase();
  assert.ok(lower.includes('хочу отметить'), result.text);
  assert.ok(lower.includes('сложность'), result.text);
  assert.ok(lower.includes('неточность'), result.text);
  assert.ok(result.text.startsWith('Давайте разберёмся.'), result.text);
});

test('деловой стиль делает подачу лаконичной и деловой', () => {
  const result = rewrite('Сейчас нужно показать, что мы убрали проблему, поэтому всё работает.', 'business');
  assert.ok(result.text.includes('необходимо'), result.text);
  assert.ok(result.text.includes('продемонстрировать'), result.text);
  assert.ok(result.text.includes('следовательно'), result.text);
  assert.ok(result.text.includes('устранили'), result.text);
});

test('неизвестный стиль — ошибка INVALID_STYLE', () => {
  assert.throws(() => rewrite('Текст для проверки.', 'unknown'), (err) => err.code === 'INVALID_STYLE');
});

test('аббревиатуры, инициалы и сокращения не рвут предложения', () => {
  const sentences = splitSentences('И. И. Иванов родился в 1990 г. в Москве. Он учился в МГУ, т. е. в университете. Затем переехал.');
  assert.equal(sentences.length, 3, JSON.stringify(sentences));
});

test('числа с пробелом и запятой не искажаются', () => {
  const text = 'В 2024 году бюджет составил 5 000 000 рублей, а доля выросла до 12,5%.';
  for (const style of STYLES) {
    const result = rewrite(text, style);
    assert.ok(result.text.includes('2024'), result.text);
    assert.ok(result.text.includes('5 000 000') || result.text.includes('5000000'), result.text);
    assert.ok(result.text.includes('12,5%'), result.text);
    assert.equal(verifyFacts(text, result.text).verified, true);
  }
});

test('промпт нейросети требует сохранять объём текста', async () => {
  const { buildSystemPrompt } = await import('../server/ai/rewriter.js');
  for (const style of STYLES) {
    const prompt = buildSystemPrompt(style);
    assert.match(prompt, /Не сокращай текст/, `стиль ${style}: нет запрета на сокращение`);
    assert.match(prompt, /Длина результата должна быть примерно такой же/, `стиль ${style}: нет требования к длине`);
    assert.ok(!/лаконичный|короткие предложения/i.test(prompt), `стиль ${style}: описание стиля подталкивает к сжатию`);
  }
});

test('длинный текст делится на фрагменты для нейросети', async () => {
  const { splitIntoChunks } = await import('../server/ai/rewriter.js');
  const sentence = 'В 2026 году школа приняла 320 учеников и открыла 12 кабинетов. ';
  const longParagraph = sentence.repeat(100); // ~7000 знаков, один абзац
  const chunks = splitIntoChunks(longParagraph, 2000);
  assert.ok(chunks.length >= 3, `ожидалось несколько фрагментов, получено ${chunks.length}`);
  for (const chunk of chunks) {
    assert.ok(chunk.length <= 2000, `фрагмент длиннее 2000 знаков: ${chunk.length}`);
  }
  const rejoined = chunks.join(' ').replace(/\s+/g, ' ').trim();
  assert.equal(rejoined, longParagraph.replace(/\s+/g, ' ').trim(), 'фрагменты не должны терять текст');

  const short = splitIntoChunks('Короткий текст. Всего два предложения.', 2000);
  assert.equal(short.length, 1);
});

test('разбиение на абзацы сохраняет структуру', () => {
  const paragraphs = splitParagraphs('Первый абзац.\n\nВторой абзац.\nТретья строка.');
  assert.equal(paragraphs.length, 3);
  const result = rewrite('Первый абзац.\n\nВторой абзац.', 'natural');
  assert.equal(result.paragraphs.length, 2);
  assert.equal(result.text, 'Первый абзац.\n\nВторой абзац.');
});

test('промпт нейросети требует сохранить язык исходного текста', async () => {
  const { buildSystemPrompt } = await import('../server/ai/rewriter.js');
  for (const style of STYLES) {
    const prompt = buildSystemPrompt(style);
    assert.match(prompt, /на том же языке/, `стиль ${style}: нет требования сохранить язык`);
    assert.ok(!/только переписанный текст на русском языке/.test(prompt), `стиль ${style}: промпт ограничен русским языком`);
  }
});

test('тексты на английском, французском, испанском и португальском не ломаются движком на правилах', () => {
  const samples = [
    'In 2024 Ivan Petrov received 95 points, however these figures are important.',
    'En 2024, Ivan Petrov a reçu 95 points, cependant ces chiffres sont importants.',
    'En 2024, Ivan Petrov recibió 95 puntos, sin embargo estas cifras son importantes.',
    'Em 2024, Ivan Petrov recebeu 95 pontos, no entanto estes números são importantes.',
  ];
  for (const text of samples) {
    for (const style of STYLES) {
      const result = rewrite(text, style);
      assert.ok(result.text.includes('2024'), `${style}: ${result.text}`);
      assert.ok(result.text.includes('95'), `${style}: ${result.text}`);
      assert.ok(result.text.includes('Petrov'), `${style}: ${result.text}`);
      assert.ok(!result.text.includes('Давайте разберёмся'), `${style}: русская вставка в иноязычный текст`);
      const facts = verifyFacts(text, result.text);
      assert.equal(facts.verified, true, `${style}: потеряны ${JSON.stringify(facts.discrepancies)}`);
    }
  }
});

test('имена с диакритикой сохраняются при проверке фактов', () => {
  const original = 'En 2024, François Dupont a reçu 95 points à Montréal.';
  const facts = verifyFacts(original, 'En 2024, François Dupont a obtenu 95 points à Montréal.');
  assert.equal(facts.verified, true, JSON.stringify(facts.discrepancies));
  const lost = verifyFacts(original, 'En 2024, il a obtenu 95 points.');
  assert.equal(lost.verified, false);
  // Модель может добавить или убрать ударение в имени — это не потеря факта.
  const accentAdded = verifyFacts('En 2024, Ivan Petrov recibió 95 puntos.', 'En 2024, Iván Petróv consiguió 95 puntos.');
  assert.equal(accentAdded.verified, true, JSON.stringify(accentAdded.discrepancies));
});
