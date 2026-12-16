import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';

const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'tph-vk-'));
process.env.DATA_DIR = TMP;
process.env.DB_PATH = path.join(TMP, 'test.db');

const {
  recordUsage, getRecentUsage, getUsageStats,
  addVkSubscriber, removeVkSubscriber, isVkSubscriber, getVkSubscribers,
} = await import('../server/db.js');
const {
  pluralTokens, formatUsageLine, formatStatsMessage, formatLastMessage,
  formatHelpMessage, formatNewRequestMessage,
} = await import('../server/vk/format.js');
const { buildReply, notifyUsage } = await import('../server/vk/bot.js');

test.after(() => {
  try {
    fs.rmSync(TMP, { recursive: true, force: true });
  } catch {
    // ignore
  }
});

test('склонение слова «токен»', () => {
  assert.equal(pluralTokens(0), 'токенов');
  assert.equal(pluralTokens(1), 'токен');
  assert.equal(pluralTokens(2), 'токена');
  assert.equal(pluralTokens(5), 'токенов');
  assert.equal(pluralTokens(11), 'токенов');
  assert.equal(pluralTokens(21), 'токен');
  assert.equal(pluralTokens(1234), 'токена');
});

test('usage_log: запись и сводка кто/когда/сколько токенов', () => {
  recordUsage({
    userId: 1,
    userEmail: 'student@example.com',
    style: 'natural',
    engine: 'gigachat',
    tokensPrompt: 100,
    tokensCompletion: 200,
    tokensTotal: 300,
    durationMs: 1200,
    createdAt: '2026-12-15T16:20:00.000Z',
  });
  recordUsage({
    userId: null,
    userEmail: null,
    style: 'simple',
    engine: 'rules',
    tokensPrompt: 0,
    tokensCompletion: 0,
    tokensTotal: 0,
    durationMs: 3,
    createdAt: '2026-12-15T16:25:00.000Z',
  });

  const stats = getUsageStats();
  assert.equal(stats.totalRequests, 2);
  assert.equal(stats.totalTokens, 300);
  assert.equal(stats.lastRequestAt, '2026-12-15T16:25:00.000Z');

  const recent = getRecentUsage(10);
  assert.equal(recent.length, 2);
  assert.equal(recent[0].user_email, null);
  assert.equal(recent[1].user_email, 'student@example.com');
});

test('строка запроса содержит кто, когда и токены', () => {
  const line = formatUsageLine({
    user_email: 'student@example.com',
    tokens_total: 1234,
    engine: 'gigachat',
    style: 'natural',
    created_at: '2026-12-15T16:20:00.000Z',
  }, 1, 'Europe/Moscow');
  assert.match(line, /^1\. 15\.12\.2026, 19:20 — student@example\.com — 1[\s\u00A0]234 токена \(GigaChat, Естественный\)$/);
});

test('гость отображается без email', () => {
  const line = formatUsageLine({
    user_email: null,
    tokens_total: 0,
    engine: 'rules',
    style: 'simple',
    created_at: '2026-12-15T16:25:00.000Z',
  }, null, 'Europe/Moscow');
  assert.match(line, /^15\.12\.2026, 19:25 — Гость — 0 токенов \(правила, Простой\)$/);
});

test('сообщение статистики и последних запросов', () => {
  const recent = getRecentUsage(10);
  const stats = getUsageStats();
  const statsMessage = formatStatsMessage(stats, recent, 'Europe/Moscow');
  assert.match(statsMessage, /Всего запросов: 2/);
  assert.match(statsMessage, /Потрачено токенов: 300/);
  assert.match(statsMessage, /student@example\.com — 300 токенов/);
  assert.match(statsMessage, /Гость — 0 токенов/);

  const lastMessage = formatLastMessage(recent, 'Europe/Moscow');
  assert.match(lastMessage, /Последние 2:/);
  assert.equal(formatLastMessage([], 'Europe/Moscow'), 'Запросов пока нет. Обработайте текст в приложении — запись появится здесь.');
});

test('справка перечисляет команды', () => {
  const help = formatHelpMessage();
  assert.match(help, /статистика/);
  assert.match(help, /последние/);
  assert.match(help, /помощь/);
});

test('бот отвечает на команды статистики, последних и помощи', () => {
  const stats = buildReply('статистика');
  assert.match(stats, /Всего запросов:/);
  assert.match(stats, /Потрачено токенов:/);
  assert.match(stats, /student@example\.com/);

  const last = buildReply('/последние@club1');
  assert.match(last, /student@example\.com/);

  const help = buildReply('помощь');
  assert.match(help, /Команды:/);
  assert.match(help, /подписаться/);
  assert.match(buildReply(''), /Команды:/);
});

test('подписка на автоуведомления: включить, статус, выключить', () => {
  const peerId = 555001;
  assert.equal(isVkSubscriber(peerId), false);

  const on = buildReply('подписаться', peerId);
  assert.match(on, /Уведомления включены/);
  assert.equal(isVkSubscriber(peerId), true);
  assert.ok(getVkSubscribers().includes(peerId));

  const status = buildReply('уведомления', peerId);
  assert.match(status, /включены/);

  const off = buildReply('отписаться', peerId);
  assert.match(off, /Уведомления выключены/);
  assert.equal(isVkSubscriber(peerId), false);

  const statusOff = buildReply('уведомления', peerId);
  assert.match(statusOff, /выключены/);

  assert.equal(addVkSubscriber(-1), false);
  assert.equal(removeVkSubscriber('abc'), false);
});

test('текст автоуведомления о новом запросе', () => {
  const msg = formatNewRequestMessage({
    user_email: 'student@example.com',
    tokens_total: 327,
    engine: 'gigachat',
    style: 'warm',
    created_at: '2026-12-15T16:20:00.000Z',
  }, 'Europe/Moscow');
  assert.match(msg, /^Новый запрос в приложении «Текст по-человечески»\n\n/);
  assert.match(msg, /15\.12\.2026, 19:20 — student@example\.com — 327 токенов \(GigaChat, Тёплый\)$/);
});

test('без настроенного VK-бота автоуведомление ничего не делает', async () => {
  assert.equal(await notifyUsage({
    user_email: null,
    tokens_total: 0,
    engine: 'rules',
    style: 'simple',
    created_at: new Date().toISOString(),
  }), false);
});