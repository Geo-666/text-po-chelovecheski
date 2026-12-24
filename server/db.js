import fs from 'node:fs';
import crypto from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { DATA_DIR, DB_PATH, IS_AMVERA, TTL_MS } from './config.js';
import { initPlanAccounting, cleanupPlanAccounting } from './plan-accounting.js';

fs.mkdirSync(DATA_DIR, { recursive: true });
export const db = new DatabaseSync(DB_PATH);

// Amvera не рекомендует WAL на постоянном хранилище: там используем DELETE.
const JOURNAL_MODES = new Set(['WAL', 'DELETE', 'TRUNCATE', 'PERSIST', 'MEMORY']);
const requestedJournal = (process.env.SQLITE_JOURNAL_MODE || '').toUpperCase();
const journalMode = JOURNAL_MODES.has(requestedJournal)
  ? requestedJournal
  : (IS_AMVERA ? 'DELETE' : 'WAL');
db.exec(`PRAGMA journal_mode = ${journalMode};`);
db.exec('PRAGMA foreign_keys = ON;');
initPlanAccounting(db);

db.exec(`
CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  email TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  salt TEXT NOT NULL,
  consent_at TEXT NOT NULL,
  consent_version TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS sessions (
  token_hash TEXT PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at TEXT NOT NULL,
  expires_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS documents (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER REFERENCES users(id) ON DELETE CASCADE,
  filename TEXT NOT NULL,
  mime TEXT NOT NULL,
  size INTEGER NOT NULL,
  content_text TEXT NOT NULL,
  created_at TEXT NOT NULL,
  expires_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS processing_jobs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  style TEXT NOT NULL,
  original_text TEXT NOT NULL,
  result_html TEXT NOT NULL,
  result_text TEXT NOT NULL,
  facts_verified INTEGER NOT NULL DEFAULT 1,
  discrepancies TEXT NOT NULL DEFAULT '[]',
  status TEXT NOT NULL DEFAULT 'done',
  duration_ms INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  expires_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_jobs_user ON processing_jobs(user_id, created_at DESC);

CREATE TABLE IF NOT EXISTS expired_jobs (
  id INTEGER PRIMARY KEY,
  user_id INTEGER NOT NULL,
  expired_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS analytics_events (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER,
  event TEXT NOT NULL,
  meta TEXT NOT NULL DEFAULT '{}',
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_events_name ON analytics_events(event, created_at);

CREATE TABLE IF NOT EXISTS usage_log (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER,
  user_email TEXT,
  style TEXT NOT NULL,
  engine TEXT NOT NULL,
  tokens_prompt INTEGER NOT NULL DEFAULT 0,
  tokens_completion INTEGER NOT NULL DEFAULT 0,
  tokens_total INTEGER NOT NULL DEFAULT 0,
  duration_ms INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_usage_created ON usage_log(created_at DESC);

-- Подписчики на автоуведомления VK-бота о каждом запросе.
-- peer_id — диалог (пользователь или беседа), куда бот присылает уведомления.
CREATE TABLE IF NOT EXISTS vk_subscribers (
  peer_id INTEGER PRIMARY KEY,
  added_at TEXT NOT NULL
);

-- Одноразовые токены восстановления пароля (хранится SHA-256 от токена).
CREATE TABLE IF NOT EXISTS password_resets (
  token_hash TEXT PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  used_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_resets_user ON password_resets(user_id, created_at DESC);

-- Счётчик по email: живёт дольше аккаунта и не сбрасывается
-- при удалении аккаунта. Запись удаляется через TTL от последней генерации.
CREATE TABLE IF NOT EXISTS email_usage (
  email TEXT PRIMARY KEY,
  generations INTEGER NOT NULL DEFAULT 0,
  last_generated_at TEXT NOT NULL,
  expires_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_email_usage_expires ON email_usage(expires_at);

-- Уникальные оригиналы, обработанные email: лимит считается по количеству
-- разных оригиналов, а не по числу вызовов обработки. Один оригинал можно
-- бесплатно обработать во всех стилях.
CREATE TABLE IF NOT EXISTS email_originals (
  email TEXT NOT NULL,
  original_hash TEXT NOT NULL,
  created_at TEXT NOT NULL,
  PRIMARY KEY (email, original_hash)
);
CREATE TABLE IF NOT EXISTS free_reservations (
  email TEXT PRIMARY KEY,
  token TEXT NOT NULL UNIQUE,
  expires_at TEXT NOT NULL
);
`);

export const nowIso = () => new Date().toISOString();
export const expiryIso = (fromMs = Date.now()) => new Date(fromMs + TTL_MS).toISOString();

/** Нормализация email для счётчика генераций (то же правило, что и при входе). */
function usageEmail(email) {
  return String(email || '').trim().toLowerCase();
}

/**
 * Сколько уникальных оригиналов уже обработал email. Записи с истёкшим TTL
 * не учитываются (их удаляет cleanupExpired, но проверка не должна зависеть
 * от его запуска).
 */
export function getEmailGenerations(email) {
  const key = usageEmail(email);
  if (!key) return 0;
  const row = db.prepare('SELECT generations, expires_at FROM email_usage WHERE email = ?').get(key);
  if (!row) return 0;
  if (row.expires_at <= nowIso()) return 0;
  return Number(row.generations) || 0;
}

/** Хэш оригинала: по нему определяется, обрабатывался ли этот текст ранее. */
export function hashOriginal(text) {
  return crypto.createHash('sha256').update(String(text ?? ''), 'utf8').digest('hex');
}

/** Актуальная (не истёкшая) запись счётчика email или null. */
function activeEmailUsage(key, nowStr = nowIso()) {
  const row = db.prepare('SELECT generations, expires_at FROM email_usage WHERE email = ?').get(key);
  if (!row) return null;
  if (row.expires_at <= nowStr) return null;
  return row;
}

/** true, если этот оригинал данным email ещё не обрабатывался (в пределах TTL). */
export function isNewEmailOriginal(email, text) {
  const key = usageEmail(email);
  if (!key) return true;
  if (!activeEmailUsage(key)) return true;
  const row = db.prepare('SELECT 1 AS found FROM email_originals WHERE email = ? AND original_hash = ?')
    .get(key, hashOriginal(text));
  return !row;
}

export function reserveFreeOriginal(email, text, limit) {
  const key = usageEmail(email);
  const token = crypto.randomUUID();
  const now = nowIso();
  db.exec('BEGIN IMMEDIATE');
  try {
    db.prepare('DELETE FROM free_reservations WHERE email = ? AND expires_at <= ?').run(key, now);
    if (db.prepare('SELECT 1 FROM free_reservations WHERE email = ?').get(key)) {
      throw Object.assign(new Error('Дождитесь завершения текущей обработки.'), { code: 'PLAN_BUSY' });
    }
    if (isNewEmailOriginal(key, text) && getEmailGenerations(key) >= limit) {
      throw Object.assign(new Error('Рекомендуем приобрести платную версию.'), { code: 'FREE_LIMIT_REACHED' });
    }
    db.prepare('INSERT INTO free_reservations (email, token, expires_at) VALUES (?, ?, ?)')
      .run(key, token, new Date(Date.now() + 300000).toISOString());
    db.exec('COMMIT');
    return token;
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
}

export function cancelFreeReservation(token) {
  db.prepare('DELETE FROM free_reservations WHERE token = ?').run(token);
}

/**
 * Фиксирует обработку оригинала email. Новый оригинал увеличивает счётчик
 * и продлевает TTL на 10 дней; повторный оригинал (другой стиль) счётчик
 * не меняет, но TTL продлевает.
 */
export function recordEmailOriginal(email, text, now = Date.now()) {
  const key = usageEmail(email);
  if (!key) return 0;
  const nowStr = new Date(now).toISOString();
  const expiresAt = new Date(now + TTL_MS).toISOString();
  const hash = hashOriginal(text);
  const usage = activeEmailUsage(key, nowStr);
  if (!usage) {
    // Срок хранения истёк — старые оригиналы больше не учитываются.
    db.prepare('DELETE FROM email_originals WHERE email = ?').run(key);
    db.prepare(`
      INSERT INTO email_usage (email, generations, last_generated_at, expires_at)
      VALUES (?, 1, ?, ?)
      ON CONFLICT(email) DO UPDATE SET
        generations = 1,
        last_generated_at = excluded.last_generated_at,
        expires_at = excluded.expires_at
    `).run(key, nowStr, expiresAt);
    db.prepare('INSERT OR IGNORE INTO email_originals (email, original_hash, created_at) VALUES (?, ?, ?)')
      .run(key, hash, nowStr);
    return 1;
  }
  const exists = db.prepare('SELECT 1 AS found FROM email_originals WHERE email = ? AND original_hash = ?')
    .get(key, hash);
  if (!exists) {
    db.prepare('INSERT OR IGNORE INTO email_originals (email, original_hash, created_at) VALUES (?, ?, ?)')
      .run(key, hash, nowStr);
    db.prepare(`
      UPDATE email_usage
      SET generations = generations + 1, last_generated_at = ?, expires_at = ?
      WHERE email = ?
    `).run(nowStr, expiresAt, key);
  } else {
    db.prepare('UPDATE email_usage SET last_generated_at = ?, expires_at = ? WHERE email = ?')
      .run(nowStr, expiresAt, key);
  }
  const row = db.prepare('SELECT generations FROM email_usage WHERE email = ?').get(key);
  return Number(row?.generations) || 0;
}

export function trackEvent(userId, event, meta = {}) {
  try {
    db.prepare('INSERT INTO analytics_events (user_id, event, meta, created_at) VALUES (?, ?, ?, ?)')
      .run(userId ?? null, event, JSON.stringify(meta), nowIso());
  } catch {
    // Аналитика не должна ломать основной сценарий
  }
}

/**
 * Учёт запросов на обработку: кто, когда и сколько токенов потрачено.
 * Нужен для VK-бота и отчётности. Тексты и документы здесь не хранятся.
 */
export function recordUsage({
  userId = null,
  userEmail = null,
  style = 'natural',
  engine = 'rules',
  tokensPrompt = 0,
  tokensCompletion = 0,
  tokensTotal = 0,
  durationMs = 0,
  createdAt = nowIso(),
} = {}) {
  try {
    const total = Number.isFinite(tokensTotal) && tokensTotal > 0
      ? tokensTotal
      : (Number(tokensPrompt) || 0) + (Number(tokensCompletion) || 0);
    db.prepare(`
      INSERT INTO usage_log (
        user_id, user_email, style, engine,
        tokens_prompt, tokens_completion, tokens_total, duration_ms, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      userId ?? null,
      userEmail ? String(userEmail) : null,
      String(style || 'natural'),
      String(engine || 'rules'),
      Math.max(0, Number(tokensPrompt) || 0),
      Math.max(0, Number(tokensCompletion) || 0),
      Math.max(0, Number(total) || 0),
      Math.max(0, Number(durationMs) || 0),
      createdAt,
    );
  } catch {
    // Учёт не должен ломать обработку текста
  }
}

/** Сводка по регистрациям: всего пользователей и сколько добавилось за период. */
export function getRegistrationStats(sinceDays = 7) {
  const days = Math.min(Math.max(Number(sinceDays) || 7, 1), 90);
  const since = new Date(Date.now() - days * 24 * 60 * 60 * 1000).toISOString();
  const total = Number(db.prepare('SELECT COUNT(*) AS c FROM users').get()?.c || 0);
  const recent = Number(db.prepare(
    "SELECT COUNT(*) AS c FROM analytics_events WHERE event = 'register' AND created_at >= ?",
  ).get(since)?.c || 0);
  return { total, recent, sinceDays: days };
}

/** Последние регистрации (новые сверху): время, email, сколько запросов сделал пользователь. */
export function getRecentRegistrations(limit = 10) {
  const safeLimit = Math.min(Math.max(Number(limit) || 10, 1), 100);
  return db.prepare(`
    SELECT e.created_at, u.email,
           (SELECT COUNT(*) FROM processing_jobs j WHERE j.user_id = e.user_id) AS jobs
    FROM analytics_events e
    LEFT JOIN users u ON u.id = e.user_id
    WHERE e.event = 'register'
    ORDER BY e.created_at DESC, e.id DESC
    LIMIT ?
  `).all(safeLimit);
}

/** Последние запросы (новые сверху) для отчёта VK-бота. */
export function getRecentUsage(limit = 10) {
  const safeLimit = Math.min(Math.max(Number(limit) || 10, 1), 100);
  return db.prepare(`
    SELECT id, user_id, user_email, style, engine,
           tokens_prompt, tokens_completion, tokens_total, duration_ms, created_at
    FROM usage_log
    ORDER BY created_at DESC, id DESC
    LIMIT ?
  `).all(safeLimit);
}

/** Сводка по запросам: всего запросов, токенов, последний запрос. */
export function getUsageStats() {
  const row = db.prepare(`
    SELECT COUNT(*) AS total_requests,
           COALESCE(SUM(tokens_total), 0) AS total_tokens,
           MAX(created_at) AS last_request_at
    FROM usage_log
  `).get();
  return {
    totalRequests: Number(row.total_requests) || 0,
    totalTokens: Number(row.total_tokens) || 0,
    lastRequestAt: row.last_request_at || null,
  };
}

/** Подписка диалога VK на автоуведомления о запросах. */export function addVkSubscriber(peerId) {
  const id = Number(peerId);
  if (!Number.isFinite(id) || id <= 0) return false;
  try {
    db.prepare('INSERT OR IGNORE INTO vk_subscribers (peer_id, added_at) VALUES (?, ?)')
      .run(id, nowIso());
    return true;
  } catch {
    return false;
  }
}

export function removeVkSubscriber(peerId) {
  const id = Number(peerId);
  if (!Number.isFinite(id) || id <= 0) return false;
  try {
    db.prepare('DELETE FROM vk_subscribers WHERE peer_id = ?').run(id);
    return true;
  } catch {
    return false;
  }
}

export function isVkSubscriber(peerId) {
  const id = Number(peerId);
  if (!Number.isFinite(id) || id <= 0) return false;
  try {
    const row = db.prepare('SELECT 1 AS ok FROM vk_subscribers WHERE peer_id = ?').get(id);
    return Boolean(row);
  } catch {
    return false;
  }
}

export function getVkSubscribers() {
  try {
    return db.prepare('SELECT peer_id FROM vk_subscribers ORDER BY added_at ASC, peer_id ASC')
      .all()
      .map((row) => Number(row.peer_id));
  } catch {
    return [];
  }
}

/**
 * Удаляет записи с истёкшим сроком хранения (TTL) и оставляет tombstone,
 * чтобы пользователь увидел состояние «Истёк срок хранения».
 */
export function cleanupExpired(now = Date.now()) {
  const nowStr = new Date(now).toISOString();
  const expiredJobs = db.prepare('SELECT id, user_id FROM processing_jobs WHERE expires_at <= ?').all(nowStr);
  const insertTomb = db.prepare('INSERT OR REPLACE INTO expired_jobs (id, user_id, expired_at) VALUES (?, ?, ?)');
  for (const row of expiredJobs) {
    insertTomb.run(row.id, row.user_id, nowStr);
  }
  const delJobs = db.prepare('DELETE FROM processing_jobs WHERE expires_at <= ?').run(nowStr);
  const delDocs = db.prepare('DELETE FROM documents WHERE expires_at <= ?').run(nowStr);
  const delSessions = db.prepare('DELETE FROM sessions WHERE expires_at <= ?').run(nowStr);
  db.prepare('DELETE FROM free_reservations WHERE expires_at <= ?').run(nowStr);
  const paidPlans = cleanupPlanAccounting(db, now);
  const delEmailOriginals = db.prepare(
    'DELETE FROM email_originals WHERE email IN (SELECT email FROM email_usage WHERE expires_at <= ?)',
  ).run(nowStr);
  const delEmailUsage = db.prepare('DELETE FROM email_usage WHERE expires_at <= ?').run(nowStr);
  return {
    jobs: delJobs.changes,
    documents: delDocs.changes,
    sessions: delSessions.changes,
    emailUsage: delEmailUsage.changes,
    emailOriginals: delEmailOriginals.changes,
    paidPlans,
  };
}

/**
 * Полностью удаляет все аккаунты пользователей и связанные с ними данные:
 * сессии, документы, историю обработок, tombstone-записи, токены сброса,
 * аналитику и журнал запросов. Подписчики VK-бота не затрагиваются.
 */
export function wipeAllUsers() {
  const counts = {};
  const del = (key, sql) => { counts[key] = db.prepare(sql).run().changes; };
  db.exec('BEGIN');
  try {
    del('passwordResets', 'DELETE FROM password_resets');
    del('sessions', 'DELETE FROM sessions');
    del('documents', 'DELETE FROM documents');
    del('processingJobs', 'DELETE FROM processing_jobs');
    del('expiredJobs', 'DELETE FROM expired_jobs');
    del('analyticsEvents', 'DELETE FROM analytics_events');
    del('usageLog', 'DELETE FROM usage_log');
    del('freeReservations', 'DELETE FROM free_reservations');
    del('emailOriginals', 'DELETE FROM email_originals');
    del('emailUsage', 'DELETE FROM email_usage');
    db.prepare('UPDATE paid_plans SET user_id = 0 WHERE user_id <> 0').run();
    del('users', 'DELETE FROM users');
    try { db.exec('DELETE FROM sqlite_sequence'); } catch { /* таблицы может не быть */ }
    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
  return counts;
}

export function startCleanupJob(intervalMs = 60 * 60 * 1000) {
  const run = () => {
    try {
      const res = cleanupExpired();
      if (res.jobs || res.documents || res.sessions || res.emailUsage || res.emailOriginals) {
        console.log(`[cleanup] удалено: записей ${res.jobs}, документов ${res.documents}, сессий ${res.sessions}, счётчиков email ${res.emailUsage}, оригиналов email ${res.emailOriginals}`);
      }
    } catch (err) {
      console.error('[cleanup] ошибка:', err.message);
    }
  };
  run();
  const timer = setInterval(run, intervalMs);
  timer.unref?.();
  return timer;
}
