import crypto from 'node:crypto';
import { getPlanDefinition } from './plans.js';

const DAY_MS = 24 * 60 * 60 * 1000;
const RESERVATION_MS = 5 * 60 * 1000;

function error(code) {
  return Object.assign(new Error(code), { code });
}

function transaction(db, fn) {
  db.exec('BEGIN IMMEDIATE');
  try {
    const result = fn();
    db.exec('COMMIT');
    return result;
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
}

export function initPlanAccounting(db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS paid_plans (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL,
      email TEXT NOT NULL,
      plan TEXT NOT NULL,
      created_at TEXT NOT NULL,
      expires_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_paid_plans_email ON paid_plans(email, expires_at);
    CREATE TABLE IF NOT EXISTS paid_originals (
      plan_id INTEGER NOT NULL REFERENCES paid_plans(id) ON DELETE CASCADE,
      original_hash TEXT NOT NULL,
      created_at TEXT NOT NULL,
      PRIMARY KEY (plan_id, original_hash)
    );
    CREATE TABLE IF NOT EXISTS plan_reservations (
      token TEXT PRIMARY KEY,
      plan_id INTEGER NOT NULL REFERENCES paid_plans(id) ON DELETE CASCADE,
      original_hash TEXT NOT NULL,
      expires_at TEXT NOT NULL,
      UNIQUE (plan_id)
    );
    CREATE TABLE IF NOT EXISTS plan_recovery_tokens (
      token_hash TEXT PRIMARY KEY,
      plan_id INTEGER NOT NULL UNIQUE REFERENCES paid_plans(id) ON DELETE CASCADE,
      expires_at TEXT NOT NULL
    );
  `);
}

export function grantPlan(db, { userId, email, plan, now = Date.now() }) {
  const definition = getPlanDefinition(plan);
  const key = String(email || '').trim().toLowerCase();
  if (!Number.isSafeInteger(userId) || userId <= 0 || !key || !definition || plan === 'free') throw error('INVALID_PLAN');
  const at = new Date(now).toISOString();
  return transaction(db, () => {
    if (db.prepare('SELECT 1 FROM paid_plans WHERE email = ? AND expires_at > ?').get(key, at)) throw error('ACTIVE_PLAN_EXISTS');
    if (!db.prepare('SELECT 1 FROM users WHERE id = ? AND email = ?').get(userId, key)) throw error('INVALID_PLAN_OWNER');
    const result = db.prepare('INSERT INTO paid_plans (user_id, email, plan, created_at, expires_at) VALUES (?, ?, ?, ?, ?)')
      .run(userId, key, plan, at, new Date(now + definition.days * DAY_MS).toISOString());
    return Number(result.lastInsertRowid);
  });
}

export function reserveOriginal(db, { userId, original, now = Date.now() }) {
  if (!Number.isSafeInteger(userId) || userId <= 0 || typeof original !== 'string' || !original) throw error('INVALID_INPUT');
  const at = new Date(now).toISOString();
  const hash = crypto.createHash('sha256').update(original, 'utf8').digest('hex');
  return transaction(db, () => {
    const plan = db.prepare(`
      SELECT p.* FROM paid_plans p JOIN users u ON u.id = p.user_id AND u.email = p.email
      WHERE p.user_id = ? AND p.expires_at > ? ORDER BY p.id DESC LIMIT 1
    `).get(userId, at);
    if (!plan) throw error('NO_ACTIVE_PLAN');
    const definition = getPlanDefinition(plan.plan);
    if (!definition || plan.plan === 'free') throw error('INVALID_PLAN');
    db.prepare('DELETE FROM plan_reservations WHERE plan_id = ? AND expires_at <= ?').run(plan.id, at);
    if (db.prepare('SELECT 1 FROM plan_reservations WHERE plan_id = ?').get(plan.id)) throw error('PLAN_BUSY');
    const existing = db.prepare('SELECT 1 FROM paid_originals WHERE plan_id = ? AND original_hash = ?').get(plan.id, hash);
    const count = db.prepare('SELECT COUNT(*) AS count FROM paid_originals WHERE plan_id = ?').get(plan.id).count;
    if (!existing && count >= definition.texts) throw error('PLAN_LIMIT_REACHED');
    const token = crypto.randomUUID();
    db.prepare('INSERT INTO plan_reservations (token, plan_id, original_hash, expires_at) VALUES (?, ?, ?, ?)')
      .run(token, plan.id, hash, new Date(now + RESERVATION_MS).toISOString());
    return { token, planId: plan.id, plan: plan.plan };
  });
}

export function finishReservation(db, token, now = Date.now(), saveResult = () => undefined) {
  const at = new Date(now).toISOString();
  return transaction(db, () => {
    const row = db.prepare('SELECT * FROM plan_reservations WHERE token = ? AND expires_at > ?').get(token, at);
    if (!row) throw error('RESERVATION_EXPIRED');
    const result = saveResult();
    db.prepare('INSERT OR IGNORE INTO paid_originals (plan_id, original_hash, created_at) VALUES (?, ?, ?)')
      .run(row.plan_id, row.original_hash, at);
    db.prepare('DELETE FROM plan_reservations WHERE token = ?').run(token);
    return result;
  });
}

export function cancelReservation(db, token) {
  db.prepare('DELETE FROM plan_reservations WHERE token = ?').run(token);
}

export function cleanupPlanAccounting(db, now = Date.now()) {
  const at = new Date(now).toISOString();
  return transaction(db, () => {
    db.prepare('DELETE FROM plan_reservations WHERE expires_at <= ?').run(at);
    db.prepare('DELETE FROM plan_recovery_tokens WHERE expires_at <= ?').run(at);
    const expired = db.prepare(`
      SELECT id FROM paid_plans
      WHERE expires_at <= ? AND NOT EXISTS (
        SELECT 1 FROM plan_reservations WHERE plan_id = paid_plans.id
      )
    `).all(at);
    const removeOriginals = db.prepare('DELETE FROM paid_originals WHERE plan_id = ?');
    const removeRecovery = db.prepare('DELETE FROM plan_recovery_tokens WHERE plan_id = ?');
    const removePlan = db.prepare('DELETE FROM paid_plans WHERE id = ?');
    for (const plan of expired) {
      removeOriginals.run(plan.id);
      removeRecovery.run(plan.id);
      removePlan.run(plan.id);
    }
    return expired.length;
  });
}
