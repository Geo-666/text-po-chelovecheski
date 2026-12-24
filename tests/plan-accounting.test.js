import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { initPlanAccounting, grantPlan, reserveOriginal, finishReservation, cancelReservation, cleanupPlanAccounting } from '../server/plan-accounting.js';

const start = Date.parse('2026-01-01T00:00:00.000Z');

function setup() {
  const db = new DatabaseSync(':memory:');
  db.exec("CREATE TABLE users (id INTEGER PRIMARY KEY, email TEXT NOT NULL); INSERT INTO users VALUES (1, 'user@example.com'), (2, 'other@example.com')");
  initPlanAccounting(db);
  return db;
}

for (const { plan, texts, days } of [
  { plan: 'single', texts: 1, days: 30 },
  { plan: 'session', texts: 5, days: 30 },
  { plan: 'term', texts: 10, days: 120 },
  { plan: 'halfyear', texts: 15, days: 180 },
]) {
  test(`тариф ${plan}: квота разных оригиналов и срок действия`, () => {
    const db = setup();
    try {
      grantPlan(db, { userId: 1, email: 'user@example.com', plan, now: start });
      for (let i = 0; i < texts; i++) {
        const reservation = reserveOriginal(db, { userId: 1, original: `оригинал ${i}`, now: start });
        finishReservation(db, reservation.token, start);
      }
      assert.throws(() => reserveOriginal(db, { userId: 1, original: 'новый оригинал', now: start }), { code: 'PLAN_LIMIT_REACHED' });
      const repeat = reserveOriginal(db, { userId: 1, original: 'оригинал 0', now: start + days * 86400000 - 1 });
      finishReservation(db, repeat.token, start + days * 86400000 - 1);
      assert.equal(db.prepare('SELECT COUNT(*) AS n FROM paid_originals').get().n, texts);
      assert.throws(() => reserveOriginal(db, { userId: 1, original: 'оригинал 0', now: start + days * 86400000 }), { code: 'NO_ACTIVE_PLAN' });
    } finally {
      db.close();
    }
  });
}

test('очистка удаляет истёкший тариф и квоту, сохраняя активный и текущую обработку', () => {
  const db = setup();
  db.exec('PRAGMA foreign_keys = ON');
  const expiredId = grantPlan(db, { userId: 1, email: 'user@example.com', plan: 'single', now: start });
  const original = reserveOriginal(db, { userId: 1, original: 'текст', now: start });
  finishReservation(db, original.token, start);
  const end = start + 30 * 86400000;
  const pending = reserveOriginal(db, { userId: 1, original: 'текст', now: end - 60000 });
  const activeId = grantPlan(db, { userId: 2, email: 'other@example.com', plan: 'single', now: end });
  cleanupPlanAccounting(db, end);
  assert.ok(db.prepare('SELECT 1 FROM paid_plans WHERE id = ?').get(expiredId));
  finishReservation(db, pending.token, end + 1000);
  cleanupPlanAccounting(db, end + 1000);
  assert.equal(db.prepare('SELECT 1 FROM paid_plans WHERE id = ?').get(expiredId), undefined);
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM paid_originals WHERE plan_id = ?').get(expiredId).n, 0);
  assert.ok(db.prepare('SELECT 1 FROM paid_plans WHERE id = ?').get(activeId));
  db.close();
});

test('два процесса не расходуют одну платную квоту дважды', { timeout: 10000 }, async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tph-plan-race-'));
  const filename = path.join(dir, 'test.db');
  const db = new DatabaseSync(filename);
  const children = [];
  try {
    db.exec("CREATE TABLE users (id INTEGER PRIMARY KEY, email TEXT NOT NULL); INSERT INTO users VALUES (1, 'user@example.com')");
    initPlanAccounting(db);
    grantPlan(db, { userId: 1, email: 'user@example.com', plan: 'single', now: start });
    const script = `
      import { DatabaseSync } from 'node:sqlite';
      import { reserveOriginal, finishReservation } from ${JSON.stringify(new URL('../server/plan-accounting.js', import.meta.url).href)};
      const db = new DatabaseSync(process.argv[1]);
      db.exec('PRAGMA busy_timeout = 5000');
      process.send('ready');
      process.on('message', () => {
        try {
          const reservation = reserveOriginal(db, { userId: 1, original: process.argv[2], now: ${start} });
          finishReservation(db, reservation.token, ${start});
          process.send({ status: 'saved' });
        } catch (err) {
          process.send({ status: err.code || 'UNKNOWN' });
        } finally { db.close(); }
      });
    `;
    function runChild(text) {
      const child = spawn(process.execPath, ['--input-type=module', '-e', script, filename, text], {
        stdio: ['ignore', 'ignore', 'pipe', 'ipc'],
      });
      children.push(child);
      let stderr = '';
      child.stderr.on('data', chunk => { stderr += chunk; });
      let readyResolve;
      let resultResolve;
      let reject;
      const ready = new Promise((resolve, fail) => { readyResolve = resolve; reject = fail; });
      const result = new Promise((resolve, fail) => { resultResolve = resolve; child.on('error', fail); });
      child.on('error', reject);
      child.on('message', message => {
        if (message === 'ready') readyResolve();
        else { resultResolve(message); child.disconnect(); }
      });
      child.on('exit', code => { if (code !== 0) reject(new Error(`child exited ${code}: ${stderr}`)); });
      return { child, ready, result };
    }
    const first = runChild('первый оригинал');
    const second = runChild('второй оригинал');
    await Promise.all([first.ready, second.ready]);
    first.child.send('start');
    second.child.send('start');
    const outcomes = await Promise.all([first.result, second.result]);
    assert.equal(outcomes.filter(item => item.status === 'saved').length, 1);
    assert.ok(outcomes.some(item => ['PLAN_BUSY', 'PLAN_LIMIT_REACHED'].includes(item.status)), JSON.stringify(outcomes));
    assert.equal(db.prepare('SELECT COUNT(*) AS n FROM paid_originals').get().n, 1);
  } finally {
    for (const child of children) child.kill();
    db.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('выдача тарифа требует соответствия аккаунта и адреса', () => {
  const db = setup();
  assert.throws(() => grantPlan(db, { userId: 2, email: 'user@example.com', plan: 'single', now: start }), { code: 'INVALID_PLAN_OWNER' });
  assert.throws(() => grantPlan(db, { userId: 3, email: 'user@example.com', plan: 'single', now: start }), { code: 'INVALID_PLAN_OWNER' });
  assert.ok(grantPlan(db, { userId: 1, email: 'user@example.com', plan: 'single', now: start }));
  db.close();
});

test('тариф не действует для аккаунта с тем же id и другим email', () => {
  const db = setup();
  grantPlan(db, { userId: 1, email: 'user@example.com', plan: 'single', now: start });
  db.prepare('UPDATE users SET email = ? WHERE id = ?').run('new-owner@example.com', 1);
  assert.throws(() => reserveOriginal(db, { userId: 1, original: 'текст', now: start }), { code: 'NO_ACTIVE_PLAN' });
  db.close();
});

test('резервирование одного оригинала защищает квоту и ошибка освобождает её', () => {
  const db = setup();
  const id = grantPlan(db, { userId: 1, email: 'user@example.com', plan: 'single', now: start });
  const first = reserveOriginal(db, { userId: 1, original: 'первый', now: start });
  assert.equal(first.planId, id);
  assert.throws(() => reserveOriginal(db, { userId: 1, original: 'второй', now: start }), { code: 'PLAN_BUSY' });
  cancelReservation(db, first.token);
  const second = reserveOriginal(db, { userId: 1, original: 'второй', now: start });
  finishReservation(db, second.token, start);
  assert.throws(() => reserveOriginal(db, { userId: 1, original: 'первый', now: start }), { code: 'PLAN_LIMIT_REACHED' });
  const repeat = reserveOriginal(db, { userId: 1, original: 'второй', now: start + 11 * 86400000 });
  finishReservation(db, repeat.token, start + 11 * 86400000);
  assert.throws(() => reserveOriginal(db, { userId: 1, original: 'второй', now: start + 31 * 86400000 }), { code: 'NO_ACTIVE_PLAN' });
  db.close();
});

test('нельзя затереть действующий тариф и получить его по чужому id', () => {
  const db = setup();
  grantPlan(db, { userId: 1, email: 'user@example.com', plan: 'session', now: start });
  assert.throws(() => grantPlan(db, { userId: 1, email: 'user@example.com', plan: 'single', now: start }), { code: 'ACTIVE_PLAN_EXISTS' });
  assert.throws(() => reserveOriginal(db, { userId: 2, original: 'текст', now: start }), { code: 'NO_ACTIVE_PLAN' });
  assert.throws(() => grantPlan(db, { userId: 2, email: 'user@example.com', plan: 'single', now: start }), { code: 'ACTIVE_PLAN_EXISTS' });
  db.close();
});

test('результат и списание квоты сохраняются одной транзакцией', () => {
  const db = setup();
  db.exec('CREATE TABLE results (text TEXT NOT NULL)');
  grantPlan(db, { userId: 1, email: 'user@example.com', plan: 'single', now: start });
  const reservation = reserveOriginal(db, { userId: 1, original: 'первый', now: start });
  assert.throws(() => finishReservation(db, reservation.token, start, () => {
    db.prepare('INSERT INTO results VALUES (?)').run('результат');
    throw new Error('ошибка сохранения');
  }));
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM results').get().n, 0);
  cancelReservation(db, reservation.token);
  const other = reserveOriginal(db, { userId: 1, original: 'второй', now: start });
  const value = finishReservation(db, other.token, start, () => {
    db.prepare('INSERT INTO results VALUES (?)').run('результат');
    return 42;
  });
  assert.equal(value, 42);
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM results').get().n, 1);
  assert.throws(() => reserveOriginal(db, { userId: 1, original: 'первый', now: start }), { code: 'PLAN_LIMIT_REACHED' });
  db.close();
});
