import test from 'node:test';
import assert from 'node:assert/strict';
import {
  extractNumbers, extractNames, extractSignificantTokens, extractDates, verifyFacts,
} from '../server/factcheck/factcheck.js';

test('числа: даты, время, суммы, проценты, разряды', () => {
  const numbers = extractNumbers('15.05.2025 в 10:30 было 5 000 000 рублей и 12,5%, а также 95 баллов.');
  assert.ok(numbers.includes('15.05.2025'));
  assert.ok(numbers.includes('10:30'));
  assert.ok(numbers.includes('5000000'));
  assert.ok(numbers.includes('12,5'));
  assert.ok(numbers.includes('95'));
});

test('число с пробелом и без пробела считаются одинаковыми', () => {
  const facts = verifyFacts('Бюджет 5 000 рублей.', 'Бюджет составил 5000 рублей.');
  assert.equal(facts.verified, true, JSON.stringify(facts.discrepancies));
});

test('потеря числа фиксируется', () => {
  const facts = verifyFacts('В 2024 году было 95 студентов.', 'В прошлом году было много студентов.');
  assert.equal(facts.verified, false);
  const values = facts.discrepancies.map((d) => d.value);
  assert.ok(values.includes('2024'));
  assert.ok(values.includes('95'));
});

test('длинное число проверяется целиком с границами', () => {
  const number = '7'.repeat(2000);
  assert.equal(verifyFacts(number, number).verified, true);
  assert.equal(verifyFacts(number, `1${number}1`).verified, false);
  assert.equal(verifyFacts(number, '123').verified, false);
});

test('изменение числа фиксируется', () => {
  const facts = verifyFacts('В 2024 году было 95 студентов.', 'В 2024 году было 96 студентов.');
  assert.equal(facts.verified, false);
  assert.ok(facts.discrepancies.some((d) => d.value === '95'));
});

test('имена собственные извлекаются, служебные слова — нет', () => {
  const names = extractNames('Иван Петров учился в Москве. Однако студенты МГУ написали работу.');
  assert.ok(names.has('иван'));
  assert.ok(names.has('петров'));
  assert.ok(names.has('москве'));
  assert.ok(names.has('мгу'));
  assert.ok(!names.has('однако'));
  assert.ok(!names.has('студенты'));
});

test('имя в начале предложения распознаётся', () => {
  const tokens = extractSignificantTokens('Москва — столица России.');
  const values = tokens.map((t) => t.value);
  assert.ok(values.includes('москва'), JSON.stringify(values));
  assert.ok(values.includes('россии'), JSON.stringify(values));
});

test('потеря имени фиксируется, изменение падежа — нет', () => {
  const lost = verifyFacts('Иван Петров приехал в Москву.', 'Он приехал в город.');
  assert.equal(lost.verified, false);
  assert.ok(lost.discrepancies.some((d) => d.value === 'иван'));

  const caseChange = verifyFacts('Студент Иван Петров приехал в Москву.', 'Студент Иван Петров приехал в Москве.');
  assert.equal(caseChange.verified, true, JSON.stringify(caseChange.discrepancies));
});

test('аббревиатуры проверяются точно', () => {
  const ok = verifyFacts('Он учится в МГУ.', 'Он учится в МГУ.');
  assert.equal(ok.verified, true);
  const lost = verifyFacts('Он учится в МГУ.', 'Он учится в университете.');
  assert.equal(lost.verified, false);
  assert.ok(lost.discrepancies.some((d) => d.value === 'мгу'));
});

test('текст без значимых токенов считается проверенным', () => {
  const facts = verifyFacts('Это простой текст без чисел и имён.', 'Это простой текст без чисел и имён.');
  assert.equal(facts.verified, true);
});

test('даты извлекаются в разных форматах в единый ключ', () => {
  const dates = extractDates('15.05.2026, 2026-05-15, 15 мая 2026 года, 01/02/2025');
  assert.ok(dates.has('2026-05-15'));
  assert.ok(dates.has('2025-02-01'));
});

test('дата в другом формате не считается потерянной', () => {
  const facts = verifyFacts('Собрание прошло 15.05.2026.', 'Собрание прошло 15 мая 2026 года.');
  assert.equal(facts.verified, true, JSON.stringify(facts.discrepancies));
});

test('словесная дата и числовая дата считаются одной датой', () => {
  const facts = verifyFacts('Приказ от 15 мая 2026 года.', 'Приказ от 15.05.2026.');
  assert.equal(facts.verified, true, JSON.stringify(facts.discrepancies));
});

test('изменение даты в другом формате фиксируется', () => {
  const facts = verifyFacts('Собрание прошло 15.05.2026.', 'Собрание прошло 15 мая 2025 года.');
  assert.equal(facts.verified, false);
  assert.ok(facts.discrepancies.some((d) => d.value === '15.05.2026'));
});

test('пропуск даты фиксируется', () => {
  const facts = verifyFacts('Собрание прошло 15.05.2026.', 'Собрание прошло.');
  assert.equal(facts.verified, false);
  assert.ok(facts.discrepancies.some((d) => d.value === '15.05.2026'));
});
