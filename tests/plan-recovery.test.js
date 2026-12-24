import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { initPlanAccounting, grantPlan, reserveOriginal, finishReservation } from '../server/plan-accounting.js';
import { createPlanRecovery, completePlanRecovery } from '../server/plan-recovery.js';

const start = Date.parse('2026-01-01T00:00:00.000Z');

function setup() {
  const db = new DatabaseSync(':memory:');
  db.exec(`PRAGMA foreign_keys = ON;
    CREATE TABLE users (id INTEGER PRIMARY KEY AUTOINCREMENT, email TEXT NOT NULL UNIQUE,
      password_hash TEXT NOT NULL, salt TEXT NOT NULL, consent_at TEXT NOT NULL,
      consent_version TEXT NOT NULL, created_at TEXT NOT NULL);
    CREATE TABLE sessions (token_hash TEXT PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE);
    CREATE TABLE password_resets (token_hash TEXT PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE);
    INSERT INTO users (email, password_hash, salt, consent_at, consent_version, created_at)
      VALUES ('user@example.com', 'old', 'old', 'x', 'v1', 'x');`);
  initPlanAccounting(db);
  grantPlan(db, { userId: 1, email: 'user@example.com', plan: 'single', now: start });
  const reservation = reserveOriginal(db, { userId: 1, original: 'первый', now: start });
  finishReservation(db, reservation.token, start);
  db.exec('UPDATE paid_plans SET user_id = 0; DELETE FROM users');
  return db;
}

const credentials = { passwordHash: 'new-hash', salt: 'new-salt', consentVersion: 'v1' };

test('одноразовое подтверждение восстанавливает прежний тариф и квоту', () => {
  const db = setup();
  const token = createPlanRecovery(db, { email: 'user@example.com', now: start });
  assert.match(token, /^[a-f0-9]{64}$/);
  assert.notEqual(db.prepare('SELECT token_hash FROM plan_recovery_tokens').get().token_hash, token);
  const user = completePlanRecovery(db, { token, ...credentials, now: start + 1000 });
  assert.equal(user.email, 'user@example.com');
  const plan = db.prepare('SELECT * FROM paid_plans').get();
  assert.equal(plan.user_id, user.id);
  assert.equal(plan.expires_at, '2026-01-31T00:00:00.000Z');
  assert.throws(() => reserveOriginal(db, { userId: user.id, original: 'второй', now: start + 1000 }), { code: 'PLAN_LIMIT_REACHED' });
  const same = reserveOriginal(db, { userId: user.id, original: 'первый', now: start + 1000 });
  finishReservation(db, same.token, start + 1000);
  assert.throws(() => completePlanRecovery(db, { token, ...credentials, now: start + 2000 }), { code: 'INVALID_RECOVERY_TOKEN' });
  db.close();
});

test('чужой, истёкший и заменённый токены не восстанавливают доступ', () => {
  const db = setup();
  assert.equal(createPlanRecovery(db, { email: 'other@example.com', now: start }), null);
  const old = createPlanRecovery(db, { email: 'user@example.com', now: start });
  const current = createPlanRecovery(db, { email: 'user@example.com', now: start + 1 });
  assert.throws(() => completePlanRecovery(db, { token: old, ...credentials, now: start + 2 }), { code: 'INVALID_RECOVERY_TOKEN' });
  assert.throws(() => completePlanRecovery(db, { token: current, ...credentials, now: start + 31 * 60000 }), { code: 'INVALID_RECOVERY_TOKEN' });
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM users').get().n, 0);
  assert.equal(db.prepare('SELECT user_id FROM paid_plans').get().user_id, 0);
  db.close();
});

test('подтверждение почты возвращает тариф существующему аккаунту и завершает старые сессии', () => {
  const db = setup();
  db.exec("INSERT INTO users (email, password_hash, salt, consent_at, consent_version, created_at) VALUES ('user@example.com', 'other', 'other', 'x', 'v1', 'x')");
  const userId = db.prepare('SELECT id FROM users WHERE email = ?').get('user@example.com').id;
  db.prepare('INSERT INTO sessions VALUES (?, ?)').run('session', userId);
  db.prepare('INSERT INTO password_resets VALUES (?, ?)').run('reset', userId);
  const token = createPlanRecovery(db, { email: 'user@example.com', now: start });
  assert.ok(token);
  assert.equal(db.prepare('SELECT user_id FROM paid_plans').get().user_id, 0);
  const user = completePlanRecovery(db, { token, ...credentials, now: start + 1000 });
  assert.equal(user.id, userId);
  assert.equal(db.prepare('SELECT user_id FROM paid_plans').get().user_id, userId);
  assert.equal(db.prepare('SELECT password_hash FROM users WHERE id = ?').get(userId).password_hash, 'new-hash');
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM sessions').get().n, 0);
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM password_resets').get().n, 0);
  assert.throws(() => reserveOriginal(db, { userId, original: 'второй', now: start + 1000 }), { code: 'PLAN_LIMIT_REACHED' });
  assert.throws(() => completePlanRecovery(db, { token, ...credentials, now: start + 2000 }), { code: 'INVALID_RECOVERY_TOKEN' });
  db.close();
});

test('аккаунт, созданный после запроса письма, получает тариф только после подтверждения', () => {
  const db = setup();
  const token = createPlanRecovery(db, { email: 'user@example.com', now: start });
  db.exec("INSERT INTO users (email, password_hash, salt, consent_at, consent_version, created_at) VALUES ('user@example.com', 'other', 'other', 'x', 'v1', 'x')");
  const userId = db.prepare('SELECT id FROM users WHERE email = ?').get('user@example.com').id;
  assert.equal(db.prepare('SELECT user_id FROM paid_plans').get().user_id, 0);
  assert.equal(completePlanRecovery(db, { token, ...credentials, now: start + 1000 }).id, userId);
  assert.equal(db.prepare('SELECT user_id FROM paid_plans').get().user_id, userId);
  db.close();
});

test('конфликт действующих тарифов не меняет пароль, сессии и сохранённую квоту', () => {
  const db = setup();
  db.exec("INSERT INTO users (email, password_hash, salt, consent_at, consent_version, created_at) VALUES ('user@example.com', 'other', 'other', 'x', 'v1', 'x')");
  const userId = db.prepare('SELECT id FROM users WHERE email = ?').get('user@example.com').id;
  db.prepare('INSERT INTO sessions VALUES (?, ?)').run('session', userId);
  db.prepare('INSERT INTO password_resets VALUES (?, ?)').run('reset', userId);
  db.prepare('INSERT INTO paid_plans (user_id, email, plan, created_at, expires_at) VALUES (?, ?, ?, ?, ?)')
    .run(userId, 'user@example.com', 'session', '2026-01-01T00:00:00.000Z', '2026-01-31T00:00:00.000Z');
  const token = createPlanRecovery(db, { email: 'user@example.com', now: start });
  assert.throws(() => completePlanRecovery(db, { token, ...credentials, now: start + 1000 }), { code: 'RECOVERY_CONFLICT' });
  assert.equal(db.prepare('SELECT password_hash FROM users WHERE id = ?').get(userId).password_hash, 'other');
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM sessions').get().n, 1);
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM password_resets').get().n, 1);
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM paid_originals').get().n, 1);
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM plan_recovery_tokens').get().n, 1);
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM paid_plans WHERE user_id = 0').get().n, 1);
  db.close();
});
