import crypto from 'node:crypto';
import { db, nowIso, trackEvent, getEmailGenerations } from './db.js';
import {
  COOKIE_NAME, CONSENT_VERSION, SESSION_TTL_MS, COOKIE_SECURE, FREE_GENERATIONS_LIMIT,
} from './config.js';
import { parseCookies, sendError } from './http.js';

const SCRYPT_KEYLEN = 64;

export function hashPassword(password, salt) {
  return crypto.scryptSync(password, salt, SCRYPT_KEYLEN).toString('hex');
}

export function normalizeEmail(email) {
  return String(email || '').trim().toLowerCase();
}

export function isValidEmail(email) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email) && email.length <= 254;
}

export function registerUser({ email, password, consent }) {
  const normalized = normalizeEmail(email);
  if (!isValidEmail(normalized)) {
    const err = new Error('Укажите корректный email');
    err.code = 'INVALID_EMAIL';
    throw err;
  }
  if (typeof password !== 'string' || password.length < 8) {
    const err = new Error('Пароль должен быть не короче 8 символов');
    err.code = 'WEAK_PASSWORD';
    throw err;
  }
  if (password.length > 200) {
    const err = new Error('Слишком длинный пароль');
    err.code = 'INVALID_PASSWORD';
    throw err;
  }
  if (consent !== true) {
    const err = new Error('Нужно согласие на обработку персональных данных');
    err.code = 'CONSENT_REQUIRED';
    throw err;
  }
  const existing = db.prepare('SELECT id FROM users WHERE email = ?').get(normalized);
  if (existing) {
    const err = new Error('Аккаунт с таким email уже существует');
    err.code = 'EMAIL_TAKEN';
    throw err;
  }
  // Лимит бесплатной версии по email: даже после удаления аккаунта
  // повторная регистрация с тем же email блокируется. Считаются уникальные
  // оригиналы, обработанные этим email.
  if (getEmailGenerations(normalized) >= FREE_GENERATIONS_LIMIT) {
    const err = new Error('Рекомендуем приобрести платную версию.');
    err.code = 'FREE_LIMIT_REACHED';
    throw err;
  }
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = hashPassword(password, salt);
  const now = nowIso();
  const info = db.prepare(`
    INSERT INTO users (email, password_hash, salt, consent_at, consent_version, created_at)
    VALUES (?, ?, ?, ?, ?, ?)
  `).run(normalized, hash, salt, now, CONSENT_VERSION, now);
  const id = Number(info.lastInsertRowid);
  trackEvent(id, 'register', {});
  return { id, email: normalized, consent_at: now, consent_version: CONSENT_VERSION, created_at: now };
}

export function authenticate({ email, password }) {
  const normalized = normalizeEmail(email);
  const user = db.prepare('SELECT * FROM users WHERE email = ?').get(normalized);
  if (!user) {
    const err = new Error('Неверный email или пароль');
    err.code = 'INVALID_CREDENTIALS';
    throw err;
  }
  const candidate = Buffer.from(hashPassword(String(password || ''), user.salt), 'hex');
  const expected = Buffer.from(user.password_hash, 'hex');
  if (candidate.length !== expected.length || !crypto.timingSafeEqual(candidate, expected)) {
    const err = new Error('Неверный email или пароль');
    err.code = 'INVALID_CREDENTIALS';
    throw err;
  }
  trackEvent(user.id, 'login', {});
  return user;
}

function hashToken(token) {
  return crypto.createHash('sha256').update(token).digest('hex');
}

export function createSession(userId) {
  const token = crypto.randomBytes(32).toString('hex');
  const now = Date.now();
  db.prepare('INSERT INTO sessions (token_hash, user_id, created_at, expires_at) VALUES (?, ?, ?, ?)')
    .run(hashToken(token), userId, new Date(now).toISOString(), new Date(now + SESSION_TTL_MS).toISOString());
  return token;
}

/** Запрос пришёл по HTTPS: напрямую или через reverse-proxy (Amvera/Render). */
function isHttpsRequest(req) {
  if (!req) return false;
  if (req.secure) return true;
  const proto = String(req.headers?.['x-forwarded-proto'] || '').split(',')[0].trim().toLowerCase();
  return proto === 'https';
}

/** Secure ставим при HTTPS-запросе или если публичный адрес приложения https. */
function cookieSecurity(req) {
  return COOKIE_SECURE || isHttpsRequest(req) ? '; Secure' : '';
}

export function setSessionCookie(res, token, req) {
  res.setHeader(
    'Set-Cookie',
    `${COOKIE_NAME}=${encodeURIComponent(token)}; HttpOnly; Path=/; SameSite=Lax${cookieSecurity(req)}; Max-Age=${Math.floor(SESSION_TTL_MS / 1000)}`,
  );
}

export function clearSessionCookie(res, req) {
  res.setHeader('Set-Cookie', `${COOKIE_NAME}=; HttpOnly; Path=/; SameSite=Lax${cookieSecurity(req)}; Max-Age=0`);
}

export function destroySession(req, res) {
  const token = parseCookies(req)[COOKIE_NAME];
  if (token) {
    db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(hashToken(token));
  }
  clearSessionCookie(res, req);
}

export function getUserByRequest(req) {
  const token = parseCookies(req)[COOKIE_NAME];
  if (!token) return null;
  const row = db.prepare(`
    SELECT u.id, u.email, u.consent_at, u.consent_version, u.created_at, s.expires_at
    FROM sessions s JOIN users u ON u.id = s.user_id
    WHERE s.token_hash = ?
  `).get(hashToken(token));
  if (!row) return null;
  if (row.expires_at <= nowIso()) {
    db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(hashToken(token));
    return null;
  }
  return {
    id: row.id,
    email: row.email,
    consent_at: row.consent_at,
    consent_version: row.consent_version,
    created_at: row.created_at,
  };
}

export function optionalAuth(req, _res, next) {
  req.user = getUserByRequest(req);
  next();
}

/* ---------------------- Восстановление пароля ---------------------- */

const MIN_PASSWORD_LENGTH = 8;
const MAX_PASSWORD_LENGTH = 200;

export function validatePassword(password) {
  if (typeof password !== 'string' || password.length < MIN_PASSWORD_LENGTH) {
    const err = new Error('Пароль должен быть не короче 8 символов');
    err.code = 'WEAK_PASSWORD';
    throw err;
  }
  if (password.length > MAX_PASSWORD_LENGTH) {
    const err = new Error('Слишком длинный пароль');
    err.code = 'INVALID_PASSWORD';
    throw err;
  }
  return password;
}

/** Создаёт одноразовый токен восстановления пароля. Возвращает сырой токен. */
export function createPasswordReset(userId, ttlMs) {
  const token = crypto.randomBytes(32).toString('hex');
  const now = Date.now();
  // Одноразовость: прошлые неиспользованные токены пользователя сбрасываются.
  db.prepare('DELETE FROM password_resets WHERE user_id = ? AND used_at IS NULL').run(userId);
  db.prepare(`
    INSERT INTO password_resets (token_hash, user_id, created_at, expires_at, used_at)
    VALUES (?, ?, ?, ?, NULL)
  `).run(
    hashToken(token),
    userId,
    new Date(now).toISOString(),
    new Date(now + ttlMs).toISOString(),
  );
  return token;
}

/** Проверяет токен восстановления. Возвращает запись или бросает INVALID_RESET_TOKEN. */
export function findPasswordReset(token) {
  const raw = String(token || '').trim();
  const invalid = () => {
    const err = new Error('Ссылка недействительна или истекла. Запросите восстановление заново.');
    err.code = 'INVALID_RESET_TOKEN';
    return err;
  };
  if (!raw || raw.length > 200) throw invalid();
  const row = db.prepare('SELECT * FROM password_resets WHERE token_hash = ?').get(hashToken(raw));
  if (!row) throw invalid();
  if (row.used_at) throw invalid();
  if (row.expires_at <= nowIso()) {
    db.prepare('DELETE FROM password_resets WHERE token_hash = ?').run(hashToken(raw));
    throw invalid();
  }
  return row;
}

/** Меняет пароль по одноразовому токену и завершает все сессии пользователя. */
export function resetPasswordWithToken(token, newPassword) {
  const row = findPasswordReset(token);
  validatePassword(newPassword);
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = hashPassword(newPassword, salt);
  db.prepare('UPDATE users SET password_hash = ?, salt = ? WHERE id = ?').run(hash, salt, row.user_id);
  db.prepare('UPDATE password_resets SET used_at = ? WHERE token_hash = ?').run(nowIso(), row.token_hash);
  db.prepare('DELETE FROM sessions WHERE user_id = ?').run(row.user_id);
  trackEvent(row.user_id, 'password_reset', {});
  return row.user_id;
}

export function requireAuth(req, res, next) {
  if (!req.user) {
    return sendError(res, 401, 'AUTH_REQUIRED', 'Войдите, чтобы продолжить');
  }
  next();
}
