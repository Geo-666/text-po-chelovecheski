import express from 'express';
import crypto from 'node:crypto';
import multer from 'multer';
import path from 'node:path';
import fs from 'node:fs';
import {
  PORT, PUBLIC_DIR, DATA_DIR, DB_PATH, MAX_TEXT_CHARS, MAX_HTML_BYTES,
  MAX_PROCESSING_MS, FREE_GENERATIONS_LIMIT, ADMIN_MAX_CHARS, isAdminEmail,
  TTL_DAYS, STYLES, STYLE_LABELS, ALLOWED_EXTENSIONS, GIGACHAT_MODEL,
  APP_BASE_URL, PASSWORD_RESET_TTL_MS, METRICS_TOKEN, APP_VERSION, CONSENT_VERSION,
  RATE_LIMIT_WINDOW_MS, RATE_LIMIT_LOGIN_IP, RATE_LIMIT_LOGIN_EMAIL,
  RATE_LIMIT_FORGOT_IP, RATE_LIMIT_FORGOT_EMAIL,
} from './config.js';
import { createRateLimiter } from './rate-limit.js';
import { reserveOriginal, finishReservation, cancelReservation } from './plan-accounting.js';
import { createPlanRecovery, cancelPlanRecovery, completePlanRecovery } from './plan-recovery.js';
import { getPlanDefinition } from './plans.js';
import {
  db, nowIso, expiryIso, trackEvent, recordUsage,
  cleanupExpired, startCleanupJob, wipeAllUsers,
  getEmailGenerations, recordEmailOriginal, reserveFreeOriginal, cancelFreeReservation,
} from './db.js';
import {
  registerUser, authenticate, createSession, setSessionCookie, destroySession,
  getUserByRequest, optionalAuth, requireAuth, clearSessionCookie,
  createPasswordReset, resetPasswordWithToken, findPasswordReset, isValidEmail,
  validatePassword, hashPassword,
} from './auth.js';
import { sendResetEmail, sendPlanRecoveryEmail, isMailConfigured } from './mail.js';
import { sendError } from './http.js';
import { rewrite } from './rewriting/engine.js';
import { rewriteWithAi, isGigaChatConfigured } from './ai/rewriter.js';
import { startVkBot, stopVkBot, isVkBotConfigured, notifyUsage, notifyRegistration } from './vk/bot.js';
import { verifyFacts } from './factcheck/factcheck.js';
import { buildDocxFromHtml } from './docx.js';
import { formatAcademicHtml } from './academic-format.js';
import { extractTextFromFile, detectFileKind } from './file-text.js';

const app = express();
app.disable('x-powered-by');
app.set('trust proxy', false);

app.use((req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'no-referrer');
  // HSTS: браузеры запоминают, что сайт доступен только по HTTPS.
  res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
  res.setHeader(
    'Content-Security-Policy',
    "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; font-src 'self'; connect-src 'self'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'",
  );
  next();
});

// 50 000 Unicode-знаков могут занимать до 600 000 байт при JSON-экранировании.
app.use('/api/process', express.json({ limit: '600kb' }));
app.use(express.json({ limit: '300kb' }));
app.use(optionalAuth);

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { files: 1 },
});

function apiError(code, message, extra = {}) {
  const err = new Error(message);
  err.code = code;
  err.extra = extra;
  return err;
}

function handleError(err, res) {
  if (err && err.code && typeof err.code === 'string' && !err.code.startsWith('LIMIT_')) {
    const statusMap = {
      EMPTY_TEXT: 400,
      TEXT_TOO_LONG: 400,
      NOT_RUSSIAN: 400,
      UNSUPPORTED_FORMAT: 400,
      FILE_TOO_LARGE: 413,
      INVALID_STYLE: 400,
      INVALID_INPUT: 400,
      INVALID_EMAIL: 400,
      WEAK_PASSWORD: 400,
      CONSENT_REQUIRED: 400,
      EMAIL_TAKEN: 409,
      FREE_LIMIT_REACHED: 403,
      PLAN_LIMIT_REACHED: 403,
      PLAN_BUSY: 409,
      INVALID_CREDENTIALS: 401,
      AUTH_REQUIRED: 401,
      NOT_FOUND: 404,
      EXPIRED: 410,
      INVALID_ENGINE: 400,
      GIGACHAT_NOT_CONFIGURED: 503,
      GIGACHAT_ERROR: 502,
      INVALID_RESET_TOKEN: 400,
      INVALID_RECOVERY_TOKEN: 400,
      RECOVERY_CONFLICT: 409,
      MAIL_NOT_CONFIGURED: 503,
      WEAK_PASSWORD: 400,
      INVALID_PASSWORD: 400,
      MAIL_ERROR: 502,
      PAYLOAD_TOO_LARGE: 413,
      RATE_LIMITED: 429,
    };
    const status = statusMap[err.code] || 400;
    return sendError(res, status, err.code, err.message, err.extra || {});
  }
  console.error('[error]', err);
  return sendError(res, 500, 'INTERNAL_ERROR', 'Что-то пошло не так. Попробуйте ещё раз.');
}

function charCount(text) {
  return Array.from(text).length;
}

function currentOriginals(user) {
  const row = db.prepare(`
    SELECT (SELECT COUNT(*) FROM paid_originals o WHERE o.plan_id = p.id) AS count
    FROM paid_plans p JOIN users u ON u.id = p.user_id AND u.email = p.email
    WHERE p.user_id = ? AND p.expires_at > ? ORDER BY p.id DESC LIMIT 1
  `).get(user.id, nowIso());
  return row ? Number(row.count) : getEmailGenerations(user.email);
}

function activePlanDefinition(userId) {
  const activePlan = db.prepare(`
    SELECT p.plan FROM paid_plans p JOIN users u ON u.id = p.user_id AND u.email = p.email
    WHERE p.user_id = ? AND p.expires_at > ? ORDER BY p.id DESC LIMIT 1
  `).get(userId, nowIso());
  if (!activePlan) return null;
  const definition = getPlanDefinition(activePlan.plan);
  if (!definition || activePlan.plan === 'free') {
    throw apiError('INVALID_PLAN', 'Не удалось определить условия тарифа.');
  }
  return definition;
}

/** Лимит ввода на текст для пользователя: у администратора — платный лимит. */
function maxCharsFor(user) {
  if (isAdminEmail(user?.email)) return ADMIN_MAX_CHARS;
  return activePlanDefinition(user.id)?.maxChars ?? MAX_TEXT_CHARS;
}

const PLAN_LABELS = {
  single: 'Разовый',
  session: 'Сессия',
  term: 'Семестр',
  halfyear: 'Полгода',
};

/** Активный платный тариф с названием и сроком действия или null. */
function activePlanInfo(userId) {
  const plan = db.prepare(`
    SELECT p.plan, p.expires_at FROM paid_plans p JOIN users u ON u.id = p.user_id AND u.email = p.email
    WHERE p.user_id = ? AND p.expires_at > ? ORDER BY p.id DESC LIMIT 1
  `).get(userId, nowIso());
  if (!plan) return null;
  return { key: plan.plan, name: PLAN_LABELS[plan.plan] || plan.plan, expiresAt: plan.expires_at };
}

/** Активная запись бесплатного счётчика email или null. */
function activeEmailUsage(email) {
  const key = String(email || '').trim().toLowerCase();
  if (!key) return null;
  const row = db.prepare('SELECT generations, expires_at FROM email_usage WHERE email = ?').get(key);
  if (!row || row.expires_at <= nowIso()) return null;
  return row;
}

// Поддерживаемые алфавиты: кириллица и латиница с диакритикой
// (английский, французский, испанский, португальский).
const SUPPORTED_LETTER_RE = /[A-Za-zÀ-ÖØ-öø-ÿŒœА-Яа-яЁё]/;

function detectLanguageIssue(text) {
  const allLetters = text.match(/\p{L}/gu) || [];
  if (!allLetters.length) {
    return /\d/.test(text) ? null : 'EMPTY_TEXT';
  }
  const supported = allLetters.filter((ch) => SUPPORTED_LETTER_RE.test(ch)).length;
  return supported / allLetters.length < 0.5 ? 'NOT_RUSSIAN' : null;
}

function validateText(raw, limit = MAX_TEXT_CHARS) {
  const text = String(raw ?? '').replace(/\r\n?/g, '\n').trim();
  if (!text) {
    throw apiError('EMPTY_TEXT', 'Вставьте текст или загрузите документ');
  }
  const length = charCount(text);
  if (length > limit) {
    throw apiError(
      'TEXT_TOO_LONG',
      `Текст содержит ${length} знаков. Сократите его до ${limit} знаков.`,
      { length, limit },
    );
  }
  const issue = detectLanguageIssue(text);
  if (issue === 'EMPTY_TEXT') {
    throw apiError('EMPTY_TEXT', 'Вставьте текст или загрузите документ');
  }
  if (issue === 'NOT_RUSSIAN') {
    throw apiError('NOT_RUSSIAN', 'Поддерживаются русский, английский, французский, испанский и португальский языки. Проверьте текст и попробуйте снова.');
  }
  return text;
}

const ALLOWED_EDITOR_TAGS = new Set(['p', 'h2', 'h3', 'h4', 'strong', 'b', 'em', 'i', 'u', 'ul', 'ol', 'li', 'blockquote', 'br', 'div']);

export function sanitizeEditorHtml(html) {
  const stripped = String(html || '')
    .replace(/<script[\s\S]*?<\/script>/gi, '')
    .replace(/<style[\s\S]*?<\/style>/gi, '')
    .replace(/<iframe[\s\S]*?<\/iframe>/gi, '')
    .replace(/<!--[\s\S]*?-->/g, '');
  return stripped.replace(/<\/?([a-zA-Z0-9]+)[^>]*>/g, (match, tag) => {
    const lower = tag.toLowerCase();
    if (!ALLOWED_EDITOR_TAGS.has(lower)) return '';
    if (lower === 'br') return '<br>';
    const closing = match.startsWith('</');
    return closing ? `</${lower}>` : `<${lower}>`;
  });
}

export function htmlToPlainText(html) {
  return String(html || '')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|h2|h3|h4|blockquote|li|div)>/gi, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/\n{3,}/g, '\n\n')
    .replace(/[ \t]+\n/g, '\n')
    .trim();
}

/** Все неистёкшие результаты для этого оригинала: переключение между стилями. */
function getJobVariants(userId, originalText) {
  if (!userId || !originalText) return [];
  return db.prepare(`
    SELECT id, style FROM processing_jobs
    WHERE user_id = ? AND original_text = ? AND expires_at > ?
    ORDER BY created_at ASC, id ASC
  `).all(userId, originalText, nowIso()).map((row) => ({
    id: row.id,
    style: row.style,
    styleLabel: STYLE_LABELS[row.style] || row.style,
  }));
}

function serializeJob(row, detail = true) {
  const base = {
    id: row.id,
    style: row.style,
    styleLabel: STYLE_LABELS[row.style] || row.style,
    factsVerified: Boolean(row.facts_verified),
    status: row.status,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    expiresAt: row.expires_at,
  };
  if (!detail) {
    return {
      ...base,
      snippet: String(row.result_text || '').replace(/\s+/g, ' ').slice(0, 180),
    };
  }
  return {
    ...base,
    originalText: row.original_text,
    resultHtml: row.result_html,
    resultText: row.result_text,
    discrepancies: safeParseJson(row.discrepancies, []),
    durationMs: row.duration_ms,
    variants: getJobVariants(row.user_id, row.original_text),
  };
}

function safeParseJson(value, fallback) {
  try {
    return JSON.parse(value);
  } catch {
    return fallback;
  }
}

function findOwnedJob(req, id) {
  const numericId = Number(id);
  if (!Number.isInteger(numericId) || numericId <= 0) {
    throw apiError('NOT_FOUND', 'Запись не найдена');
  }
  cleanupExpired();
  const row = db.prepare('SELECT * FROM processing_jobs WHERE id = ? AND user_id = ?').get(numericId, req.user.id);
  if (row) return row;
  const tomb = db.prepare('SELECT id FROM expired_jobs WHERE id = ? AND user_id = ?').get(numericId, req.user.id);
  if (tomb) {
    throw apiError('EXPIRED', 'Эта запись удалена — срок хранения 10 дней истёк');
  }
  throw apiError('NOT_FOUND', 'Запись не найдена');
}

/* --------------------- Защита от перебора (rate limit) --------------------- */

const loginIpLimiter = createRateLimiter({ windowMs: RATE_LIMIT_WINDOW_MS, max: RATE_LIMIT_LOGIN_IP });
const loginEmailLimiter = createRateLimiter({ windowMs: RATE_LIMIT_WINDOW_MS, max: RATE_LIMIT_LOGIN_EMAIL });
const forgotIpLimiter = createRateLimiter({ windowMs: RATE_LIMIT_WINDOW_MS, max: RATE_LIMIT_FORGOT_IP });
const forgotEmailLimiter = createRateLimiter({ windowMs: RATE_LIMIT_WINDOW_MS, max: RATE_LIMIT_FORGOT_EMAIL });

/** IP клиента: за reverse-proxy (Amvera/Render) берём первый адрес X-Forwarded-For. */
function clientIp(req) {
  const forwarded = String(req.headers['x-forwarded-for'] || '').split(',')[0].trim();
  return forwarded || req.socket?.remoteAddress || 'unknown';
}

function emailKey(req) {
  const email = String(req.body?.email || '').trim().toLowerCase().slice(0, 254);
  return email ? `email:${email}` : null;
}

function rateLimit(limiter, keyFn, message) {
  return (req, res, next) => {
    const key = keyFn(req);
    if (!key) return next();
    const result = limiter.consume(key);
    if (!result.allowed) {
      res.setHeader('Retry-After', String(result.retryAfterSec));
      return sendError(res, 429, 'RATE_LIMITED', message, { retryAfterSec: result.retryAfterSec });
    }
    return next();
  };
}

const loginRateLimit = [
  rateLimit(loginIpLimiter, (req) => `ip:${clientIp(req)}`, 'Слишком много попыток входа. Попробуйте через несколько минут.'),
  rateLimit(loginEmailLimiter, emailKey, 'Слишком много попыток входа для этого email. Попробуйте через несколько минут.'),
];

const forgotRateLimit = [
  rateLimit(forgotIpLimiter, (req) => `ip:${clientIp(req)}`, 'Слишком много запросов восстановления. Попробуйте через несколько минут.'),
  rateLimit(forgotEmailLimiter, emailKey, 'Слишком много запросов восстановления для этого email. Попробуйте через несколько минут.'),
];

/* ------------------------------ Auth ------------------------------ */

app.post('/api/auth/register', (req, res) => {
  try {
    const { email, password, consent } = req.body || {};
    const user = registerUser({ email, password, consent });
    const token = createSession(user.id);
    setSessionCookie(res, token, req);
    // Автоуведомление в VK о новом пользователе (в фоне, ответ не задерживает).
    notifyRegistration({ email: user.email, created_at: nowIso() }).catch(() => {});
    res.status(201).json({ user });
  } catch (err) {
    handleError(err, res);
  }
});

app.post('/api/auth/login', ...loginRateLimit, (req, res) => {
  try {
    const { email, password } = req.body || {};
    const user = authenticate({ email, password });
    const token = createSession(user.id);
    setSessionCookie(res, token, req);
    res.json({
      user: {
        id: user.id,
        email: user.email,
        consent_at: user.consent_at,
        consent_version: user.consent_version,
        created_at: user.created_at,
      },
    });
  } catch (err) {
    handleError(err, res);
  }
});

app.post('/api/auth/logout', (req, res) => {
  destroySession(req, res);
  res.json({ ok: true });
});

app.get('/api/auth/me', (req, res) => {
  if (!req.user) return res.json({ user: null, stats: null });
  const jobs = db.prepare('SELECT COUNT(*) AS c FROM processing_jobs WHERE user_id = ?').get(req.user.id).c;
  const documents = db.prepare('SELECT COUNT(*) AS c FROM documents WHERE user_id = ?').get(req.user.id).c;
  const isAdmin = isAdminEmail(req.user.email);
  const plan = activePlanInfo(req.user.id);
  const definition = plan ? getPlanDefinition(plan.key) : null;
  const freeUsage = plan || isAdmin ? null : activeEmailUsage(req.user.email);
  res.json({
    user: req.user,
    stats: {
      jobs: Number(jobs),
      documents: Number(documents),
      originals: currentOriginals(req.user),
      maxTextChars: isAdmin ? ADMIN_MAX_CHARS : (definition?.maxChars ?? MAX_TEXT_CHARS),
      plan: isAdmin
        ? { name: 'Администратор', expiresAt: null, texts: null }
        : (plan ? { name: plan.name, expiresAt: plan.expiresAt, texts: definition?.texts ?? null } : null),
      free: plan || isAdmin ? null : {
        generations: freeUsage ? Number(freeUsage.generations) : 0,
        limit: FREE_GENERATIONS_LIMIT,
        expiresAt: freeUsage ? freeUsage.expires_at : null,
      },
    },
  });
});

/* --------------------- Восстановление платного доступа ---------------------- */

app.post('/api/auth/plan-recovery/request', ...forgotRateLimit, async (req, res) => {
  try {
    const email = String(req.body?.email || '').trim().toLowerCase();
    if (!isValidEmail(email)) throw apiError('INVALID_EMAIL', 'Укажите корректный email');
    if (!isMailConfigured()) throw apiError('MAIL_NOT_CONFIGURED', 'Восстановление временно недоступно.');
    const token = createPlanRecovery(db, { email });
    if (token) {
      const link = `${APP_BASE_URL}/#/plan-recovery?token=${encodeURIComponent(token)}`;
      try {
        await sendPlanRecoveryEmail({ to: email, link });
      } catch {
        cancelPlanRecovery(db, token);
        console.error('Plan recovery email delivery failed');
      }
    }
    return res.json({ ok: true, message: 'Если доступ можно восстановить, на указанный адрес отправлено письмо.' });
  } catch (err) {
    return handleError(err, res);
  }
});

app.post('/api/auth/plan-recovery/complete', ...loginRateLimit, (req, res) => {
  try {
    const { token, password, consent } = req.body || {};
    if (consent !== true) throw apiError('CONSENT_REQUIRED', 'Нужно согласие на обработку персональных данных');
    validatePassword(password);
    const salt = crypto.randomBytes(16).toString('hex');
    const user = completePlanRecovery(db, {
      token, passwordHash: hashPassword(password, salt), salt, consentVersion: CONSENT_VERSION,
    });
    const sessionToken = createSession(user.id);
    setSessionCookie(res, sessionToken, req);
    return res.json({ ok: true, user });
  } catch (err) {
    if (err.code === 'INVALID_RECOVERY_TOKEN') err.message = 'Ссылка недействительна или истекла.';
    if (err.code === 'RECOVERY_CONFLICT') err.message = 'Не удалось восстановить доступ. Обратитесь в поддержку.';
    return handleError(err, res);
  }
});

/* --------------------- Восстановление пароля ---------------------- */

app.post('/api/auth/forgot', ...forgotRateLimit, async (req, res) => {
  try {
    const email = String(req.body?.email || '').trim().toLowerCase();
    if (!isValidEmail(email)) {
      throw apiError('INVALID_EMAIL', 'Укажите корректный email');
    }
    // Ответ одинаковый для существующего и несуществующего email:
    // так нельзя узнать, зарегистрирован ли адрес.
    const user = db.prepare('SELECT id, email FROM users WHERE email = ?').get(email);
    if (user) {
      const token = createPasswordReset(user.id, PASSWORD_RESET_TTL_MS);
      const link = `${APP_BASE_URL}/#/reset?token=${encodeURIComponent(token)}`;
      try {
        const { delivered } = await sendResetEmail({
          to: user.email,
          link,
          expiresMinutes: Math.round(PASSWORD_RESET_TTL_MS / 60000),
        });
        trackEvent(user.id, 'password_reset_requested', { delivered });
        // В режиме разработки (SMTP не настроен) ссылку возвращаем в ответе,
        // чтобы можно было восстановить пароль локально.
        if (!delivered && !isMailConfigured()) {
          return res.json({
            ok: true,
            message: 'SMTP не настроен: письмо не отправлено. Используйте ссылку ниже.',
            devResetLink: link,
          });
        }
      } catch (err) {
        console.error('[mail] не удалось отправить письмо:', err.code || err.message);
        throw apiError('MAIL_ERROR', 'Не удалось отправить письмо. Попробуйте позже.');
      }
    }
    return res.json({
      ok: true,
      message: 'Если такой адрес зарегистрирован, мы отправили письмо со ссылкой для восстановления.',
    });
  } catch (err) {
    return handleError(err, res);
  }
});

app.get('/api/auth/reset/:token', (req, res) => {
  try {
    const row = findPasswordReset(req.params.token);
    const user = db.prepare('SELECT email FROM users WHERE id = ?').get(row.user_id);
    return res.json({ ok: true, email: user?.email || null });
  } catch (err) {
    return handleError(err, res);
  }
});

app.post('/api/auth/reset', async (req, res) => {
  try {
    const token = String(req.body?.token || '').trim();
    const password = req.body?.password;
    const userId = resetPasswordWithToken(token, password);
    const user = db.prepare('SELECT id, email, consent_at, consent_version, created_at FROM users WHERE id = ?').get(userId);
    const sessionToken = createSession(user.id);
    setSessionCookie(res, sessionToken, req);
    return res.json({ ok: true, user });
  } catch (err) {
    return handleError(err, res);
  }
});

/* --------------------------- Документы --------------------------- */

// multer/busboy декодирует имя файла из multipart как latin1, поэтому
// кириллица в UTF-8 превращается в «ÐÑÑÐµÐ´...». Возвращаем исходный вид,
// если строка действительно похожа на UTF-8, ошибочно прочитанный как latin1.
function decodeOriginalName(name) {
  if (!name || !/[\u0080-\u00ff]/.test(name)) return name;
  const utf8 = Buffer.from(name, 'latin1').toString('utf8');
  if (utf8.includes('\uFFFD')) return name;
  return utf8;
}

app.post('/api/documents/upload', requireAuth, (req, res) => {
  upload.single('file')(req, res, async (uploadErr) => {
    if (uploadErr) {
      return sendError(res, 400, 'INVALID_INPUT', 'Не удалось загрузить файл. Попробуйте ещё раз.');
    }
    try {
      if (!req.file) {
        return sendError(res, 400, 'EMPTY_TEXT', 'Выберите файл docx или pdf');
      }
      const filename = decodeOriginalName(req.file.originalname || 'document');
      const ext = (filename.match(/\.[^.]+$/) || [''])[0].toLowerCase();
      if (!ALLOWED_EXTENSIONS.includes(ext)) {
        return sendError(res, 400, 'UNSUPPORTED_FORMAT', 'Поддерживаются только файлы docx и pdf');
      }
      const { kind } = detectFileKind(req.file.buffer, filename);
      if (!kind || (ext === '.docx' && kind !== 'docx') || (ext === '.pdf' && kind !== 'pdf')) {
        return sendError(res, 400, 'UNSUPPORTED_FORMAT', 'Поддерживаются только файлы docx и pdf');
      }
      let text;
      try {
        text = await extractTextFromFile(req.file.buffer, filename);
      } catch (err) {
        if (err.code === 'UNSUPPORTED_FORMAT') throw err;
        return sendError(res, 400, 'UNSUPPORTED_FORMAT', 'Не удалось прочитать файл. Убедитесь, что это корректный docx или pdf.');
      }
      if (!text) {
        return sendError(res, 400, 'EMPTY_TEXT', 'В документе не найдено текста');
      }
      text = validateText(text, maxCharsFor(req.user));
      if (req.user) {
        const now = nowIso();
        db.prepare(`
          INSERT INTO documents (user_id, filename, mime, size, content_text, created_at, expires_at)
          VALUES (?, ?, ?, ?, ?, ?, ?)
        `).run(
          req.user.id,
          filename.slice(0, 255),
          req.file.mimetype || 'application/octet-stream',
          req.file.size,
          text,
          now,
          expiryIso(),
        );
      }
      trackEvent(req.user?.id, 'document_uploaded', { kind, size: req.file.size });
      res.json({ text, filename, size: req.file.size, chars: charCount(text) });
    } catch (err) {
      handleError(err, res);
    }
  });
});

/* --------------------------- Обработка --------------------------- */

app.post('/api/process', requireAuth, async (req, res) => {
  const { text: rawText, style, engine: rawEngine } = req.body || {};
  let reservation = null;
  let freeReservation = null;
  try {
    if (!STYLES.includes(style)) {
      throw apiError('INVALID_STYLE', 'Выберите один из стилей: естественный, простой, тёплый или деловой');
    }
    const engineParam = rawEngine === undefined ? 'auto' : rawEngine;
    if (!['auto', 'rules', 'gigachat'].includes(engineParam)) {
      throw apiError('INVALID_ENGINE', 'Движок обработки: auto, rules или gigachat');
    }
    const planDefinition = activePlanDefinition(req.user.id);
    const text = validateText(rawText, maxCharsFor(req.user));

    // Выбор движка: по умолчанию — нейросеть, если задан ключ, иначе правила.
    let engine = engineParam;
    if (engine === 'auto') {
      engine = isGigaChatConfigured() ? 'gigachat' : 'rules';
    }
    if (engine === 'gigachat' && !isGigaChatConfigured()) {
      throw apiError(
        'GIGACHAT_NOT_CONFIGURED',
        'Нейросеть GigaChat не настроена: впишите GIGACHAT_CRED в файл .env и перезапустите сервер. См. docs/gigachat.md.',
      );
    }

    // Этот оригинал уже обработан в выбранном стиле: возвращаем сохранённый
    // результат без повторной генерации и без списания лимита.
    if (req.user) {
      const existing = db.prepare(`
        SELECT * FROM processing_jobs
        WHERE user_id = ? AND original_text = ? AND style = ? AND expires_at > ?
        ORDER BY created_at DESC, id DESC LIMIT 1
      `).get(req.user.id, text, style, nowIso());
      if (existing) {
        return res.json({
          saved: true,
          job: serializeJob(existing, true),
          originals: currentOriginals(req.user),
        });
      }
    }

    // Лимит бесплатной версии по email (не сбрасывается при удалении аккаунта).
    // Считаются уникальные оригиналы: один и тот же оригинал можно бесплатно
    // обработать во всех оставшихся стилях.
    // Администраторы обрабатываются без списания квоты тарифа.
    if (isAdminEmail(req.user.email)) {
      // квота не расходуется
    } else if (planDefinition) {
      try {
        reservation = reserveOriginal(db, { userId: req.user.id, original: text });
      } catch (err) {
        if (err.code === 'PLAN_LIMIT_REACHED') throw apiError(err.code, 'Лимит оригиналов по тарифу исчерпан.');
        if (err.code === 'PLAN_BUSY') throw apiError(err.code, 'Дождитесь завершения текущей обработки.');
        throw err;
      }
    } else {
      freeReservation = reserveFreeOriginal(req.user.email, text, FREE_GENERATIONS_LIMIT);
    }

    // Другой процесс мог сохранить результат между первым поиском и получением резерва.
    const completed = db.prepare(`
      SELECT * FROM processing_jobs
      WHERE user_id = ? AND original_text = ? AND style = ? AND expires_at > ?
      ORDER BY created_at DESC, id DESC LIMIT 1
    `).get(req.user.id, text, style, nowIso());
    if (completed) {
      if (reservation) cancelReservation(db, reservation.token);
      if (freeReservation) cancelFreeReservation(freeReservation);
      return res.json({ saved: true, job: serializeJob(completed, true), originals: currentOriginals(req.user) });
    }

    trackEvent(req.user?.id, 'process_started', { style, engine });
    const started = Date.now();
    let rewritten;
    let facts;
    try {
      rewritten = engine === 'gigachat'
        ? await rewriteWithAi(text, style, { deadlineMs: MAX_PROCESSING_MS - 5_000, strict: engineParam === 'gigachat' })
        : { ...rewrite(text, style), engine: 'rules', fallback: false, fallbackReason: null };
      if (rewritten.fallback) {
        // В лог попадает только код причины, без ключей и токенов.
        console.warn('[gigachat] откат на правила:', rewritten.fallbackReason);
      }
      facts = verifyFacts(text, rewritten.text);
    } catch (err) {
      trackEvent(req.user?.id, 'process_error', { style, engine, reason: err.name || err.code || 'error' });
      if (err.name === 'GigaChatError') {
        throw apiError(
          'GIGACHAT_ERROR',
          'Нейросеть GigaChat недоступна. Уберите явный выбор движка или попробуйте позже — движок на правилах работает всегда.',
        );
      }
      throw apiError('INTERNAL_ERROR', 'Не получилось обработать текст. Попробуйте ещё раз — текст сохранился.');
    }
    const durationMs = Date.now() - started;
    if (durationMs > MAX_PROCESSING_MS) {
      trackEvent(req.user?.id, 'process_error', { style, engine, reason: 'timeout' });
      throw apiError('INTERNAL_ERROR', 'Обработка заняла слишком много времени. Попробуйте ещё раз.');
    }
    // Учёт: кто, когда и сколько токенов потрачено (для VK-бота и отчётности).
    const usage = rewritten.usage || null;
    const tokensPrompt = Number(usage?.prompt_tokens) || 0;
    const tokensCompletion = Number(usage?.completion_tokens) || 0;
    const tokensTotal = Number(usage?.total_tokens) || tokensPrompt + tokensCompletion;
    const usageRecord = {
      userId: req.user?.id ?? null,
      userEmail: req.user?.email ?? null,
      style,
      engine: rewritten.engine,
      tokensPrompt,
      tokensCompletion,
      tokensTotal,
      durationMs,
      createdAt: nowIso(),
    };
    recordUsage(usageRecord);
    // Автоуведомление в VK о каждом запросе (в фоне, не задерживает ответ).
    notifyUsage({
      user_email: usageRecord.userEmail,
      style: usageRecord.style,
      engine: usageRecord.engine,
      tokens_total: usageRecord.tokensTotal,
      created_at: usageRecord.createdAt,
    }).catch(() => {});
    const now = nowIso();
    const expiresAt = expiryIso();
    let id = null;
    if (req.user) {
      const saveJob = () => db.prepare(`
        INSERT INTO processing_jobs (
          user_id, style, original_text, result_html, result_text,
          facts_verified, discrepancies, status, duration_ms, created_at, updated_at, expires_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, 'done', ?, ?, ?, ?)
      `).run(
        req.user.id,
        style,
        text,
        rewritten.html,
        rewritten.text,
        facts.verified ? 1 : 0,
        JSON.stringify(facts.discrepancies),
        durationMs,
        now,
        now,
        expiresAt,
      );
      let info;
      if (reservation) {
        info = finishReservation(db, reservation.token, Date.now(), saveJob);
        reservation = null;
      } else if (isAdminEmail(req.user.email)) {
        // Администратор: результат сохраняется без резерва и списания квоты.
        info = saveJob();
      } else {
        db.exec('BEGIN IMMEDIATE');
        try {
          const held = db.prepare('SELECT 1 FROM free_reservations WHERE token = ? AND expires_at > ?')
            .get(freeReservation, nowIso());
          if (!held) throw apiError('RESERVATION_EXPIRED', 'Время обработки истекло. Попробуйте ещё раз.');
          recordEmailOriginal(req.user.email, text);
          info = saveJob();
          cancelFreeReservation(freeReservation);
          db.exec('COMMIT');
          freeReservation = null;
        } catch (err) {
          db.exec('ROLLBACK');
          throw err;
        }
      }
      id = Number(info.lastInsertRowid);
    }
    trackEvent(req.user?.id, 'process_success', {
      style, engine: rewritten.engine, duration_ms: durationMs, tokens: tokensTotal, facts_verified: facts.verified, saved: Boolean(req.user),
    });
    const variants = req.user ? getJobVariants(req.user.id, text) : [];
    res.json({
      saved: Boolean(req.user),
      originals: req.user ? currentOriginals(req.user) : 0,
      job: {
        id,
        style,
        styleLabel: STYLE_LABELS[style],
        engine: rewritten.engine,
        originalText: text,
        resultHtml: rewritten.html,
        resultText: rewritten.text,
        factsVerified: facts.verified,
        discrepancies: facts.discrepancies,
        status: 'done',
        createdAt: now,
        updatedAt: now,
        expiresAt: req.user ? expiresAt : null,
        variants,
      },
    });
  } catch (err) {
    if (reservation) cancelReservation(db, reservation.token);
    if (freeReservation) cancelFreeReservation(freeReservation);
    handleError(err, res);
  }
});

/* ----------------------------- История ---------------------------- */

app.get('/api/history', requireAuth, (req, res) => {
  try {
    cleanupExpired();
    const limit = Math.min(Math.max(Number(req.query.limit) || 20, 1), 100);
    const offset = Math.max(Number(req.query.offset) || 0, 0);
    const total = Number(db.prepare('SELECT COUNT(*) AS c FROM processing_jobs WHERE user_id = ?').get(req.user.id).c);
    const rows = db.prepare(`
      SELECT id, style, result_text, facts_verified, status, created_at, updated_at, expires_at
      FROM processing_jobs WHERE user_id = ?
      ORDER BY created_at DESC, id DESC
      LIMIT ? OFFSET ?
    `).all(req.user.id, limit, offset);
    res.json({
      items: rows.map((row) => serializeJob(row, false)),
      total,
      limit,
      offset,
    });
  } catch (err) {
    handleError(err, res);
  }
});

app.get('/api/history/:id', requireAuth, (req, res) => {
  try {
    const row = findOwnedJob(req, req.params.id);
    res.json({ job: serializeJob(row, true) });
  } catch (err) {
    handleError(err, res);
  }
});

app.put('/api/history/:id', requireAuth, (req, res) => {
  try {
    const row = findOwnedJob(req, req.params.id);
    const rawHtml = String(req.body?.resultHtml ?? '');
    if (!rawHtml.trim()) {
      throw apiError('INVALID_INPUT', 'Текст не может быть пустым');
    }
    if (Buffer.byteLength(rawHtml, 'utf8') > MAX_HTML_BYTES) {
      throw apiError('INVALID_INPUT', 'Слишком большой объём текста');
    }
    const safeHtml = sanitizeEditorHtml(rawHtml);
    const plain = htmlToPlainText(safeHtml);
    if (!plain) {
      throw apiError('INVALID_INPUT', 'Текст не может быть пустым');
    }
    const facts = verifyFacts(row.original_text, plain);
    const now = nowIso();
    db.prepare(`
      UPDATE processing_jobs
      SET result_html = ?, result_text = ?, facts_verified = ?, discrepancies = ?, updated_at = ?
      WHERE id = ? AND user_id = ?
    `).run(safeHtml, plain, facts.verified ? 1 : 0, JSON.stringify(facts.discrepancies), now, row.id, req.user.id);
    const updated = db.prepare('SELECT * FROM processing_jobs WHERE id = ?').get(row.id);
    trackEvent(req.user.id, 'job_edited', { job_id: row.id });
    res.json({ job: serializeJob(updated, true) });
  } catch (err) {
    handleError(err, res);
  }
});

app.delete('/api/history/:id', requireAuth, (req, res) => {
  try {
    const row = findOwnedJob(req, req.params.id);
    db.prepare('DELETE FROM processing_jobs WHERE id = ? AND user_id = ?').run(row.id, req.user.id);
    trackEvent(req.user.id, 'job_deleted', { job_id: row.id });
    res.json({ ok: true });
  } catch (err) {
    handleError(err, res);
  }
});

app.delete('/api/history', requireAuth, (req, res) => {
  try {
    cleanupExpired();
    const info = db.prepare('DELETE FROM processing_jobs WHERE user_id = ?').run(req.user.id);
    trackEvent(req.user.id, 'history_cleared', { deleted: Number(info.changes) });
    res.json({ ok: true, deleted: Number(info.changes) });
  } catch (err) {
    handleError(err, res);
  }
});

/* ----------------------------- Экспорт ---------------------------- */

function sendDocx(res, buffer, filename) {
  res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document');
  res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
  res.setHeader('Content-Length', String(buffer.length));
  res.end(buffer);
}

app.get('/api/history/:id/export', requireAuth, async (req, res) => {
  try {
    const row = findOwnedJob(req, req.params.id);
    const buffer = await buildDocxFromHtml(row.result_html, `Результат — ${STYLE_LABELS[row.style] || row.style}`, {
      watermark: !isAdminEmail(req.user.email) && !activePlanDefinition(req.user.id),
    });
    trackEvent(req.user.id, 'export_docx', { job_id: row.id });
    sendDocx(res, buffer, `text-po-chelovecheski-${row.id}.docx`);
  } catch (err) {
    handleError(err, res);
  }
});

app.post('/api/export', requireAuth, async (req, res) => {
  try {
    const rawHtml = String(req.body?.html ?? '');
    if (!rawHtml.trim()) {
      throw apiError('INVALID_INPUT', 'Нет текста для экспорта');
    }
    if (Buffer.byteLength(rawHtml, 'utf8') > MAX_HTML_BYTES) {
      throw apiError('INVALID_INPUT', 'Слишком большой объём текста');
    }
    const safeHtml = sanitizeEditorHtml(rawHtml);
    const title = String(req.body?.title || 'Результат обработки').slice(0, 120);
    const buffer = await buildDocxFromHtml(safeHtml, title, { watermark: !isAdminEmail(req.user?.email) && !activePlanDefinition(req.user.id) });
    trackEvent(req.user?.id, 'export_docx', { job_id: null });
    sendDocx(res, buffer, 'text-po-chelovecheski.docx');
  } catch (err) {
    handleError(err, res);
  }
});

app.post('/api/preview', async (req, res) => {
  try {
    const rawHtml = String(req.body?.html ?? '');
    if (!rawHtml.trim()) {
      throw apiError('INVALID_INPUT', 'Нет текста для предпросмотра');
    }
    if (Buffer.byteLength(rawHtml, 'utf8') > MAX_HTML_BYTES) {
      throw apiError('INVALID_INPUT', 'Слишком большой объём текста');
    }
    const safeHtml = sanitizeEditorHtml(rawHtml);
    res.json({ html: formatAcademicHtml(safeHtml) });
  } catch (err) {
    handleError(err, res);
  }
});

/* ----------------------------- Профиль ---------------------------- */

app.delete('/api/account', requireAuth, (req, res) => {
  try {
    const userId = req.user.id;
    db.exec('BEGIN IMMEDIATE');
    try {
      db.prepare('UPDATE paid_plans SET user_id = 0 WHERE user_id = ?').run(userId);
      db.prepare('DELETE FROM expired_jobs WHERE user_id = ?').run(userId);
      db.prepare('DELETE FROM analytics_events WHERE user_id = ?').run(userId);
      db.prepare('DELETE FROM users WHERE id = ?').run(userId);
      db.exec('COMMIT');
    } catch (err) {
      db.exec('ROLLBACK');
      throw err;
    }
    clearSessionCookie(res, req);
    trackEvent(null, 'account_deleted', {});
    res.json({ ok: true });
  } catch (err) {
    handleError(err, res);
  }
});

/* ----------------------------- Метрики ---------------------------- */

/** Проверяет токен метрик (Authorization: Bearer ... или X-Metrics-Token). */
function isMetricsAuthorized(req) {
  if (!METRICS_TOKEN) return false;
  const header = String(req.headers.authorization || '');
  const bearer = header.toLowerCase().startsWith('bearer ') ? header.slice(7).trim() : '';
  const provided = bearer || String(req.headers['x-metrics-token'] || '').trim();
  if (!provided) return false;
  const a = Buffer.from(provided);
  const b = Buffer.from(METRICS_TOKEN);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

app.get('/api/metrics', (req, res) => {
  // Метрики закрыты: доступны только с токеном METRICS_TOKEN из .env.
  if (!METRICS_TOKEN) {
    return sendError(res, 404, 'NOT_FOUND', 'Метод API не найден');
  }
  if (!isMetricsAuthorized(req)) {
    res.setHeader('WWW-Authenticate', 'Bearer');
    return sendError(res, 401, 'AUTH_REQUIRED', 'Требуется токен метрик');
  }
  try {
    const count = (sql, ...params) => Number(db.prepare(sql).get(...params)?.c || 0);
    const totalUsers = count('SELECT COUNT(*) AS c FROM users');
    const totalJobs = count('SELECT COUNT(*) AS c FROM processing_jobs');
    const started = count("SELECT COUNT(*) AS c FROM analytics_events WHERE event = 'process_started'");
    const success = count("SELECT COUNT(*) AS c FROM analytics_events WHERE event = 'process_success'");
    const errors = count("SELECT COUNT(*) AS c FROM analytics_events WHERE event = 'process_error'");
    const exportsCount = count("SELECT COUNT(*) AS c FROM analytics_events WHERE event = 'export_docx'");
    const avg = db.prepare("SELECT AVG(duration_ms) AS a FROM processing_jobs").get()?.a;
    const active7 = count(
      "SELECT COUNT(DISTINCT COALESCE(user_id, -1)) AS c FROM analytics_events WHERE created_at >= ?",
      new Date(Date.now() - 7 * 24 * 60 * 60 * 1000).toISOString(),
    );
    const returning = count(`
      SELECT COUNT(*) AS c FROM (
        SELECT user_id FROM analytics_events
        WHERE user_id IS NOT NULL
        GROUP BY user_id
        HAVING COUNT(DISTINCT substr(created_at, 1, 10)) >= 2
      )
    `);
    const totalWithEvents = count(
      'SELECT COUNT(DISTINCT user_id) AS c FROM analytics_events WHERE user_id IS NOT NULL',
    );
    res.json({
      totalUsers,
      totalJobs,
      processStarted: started,
      processSuccess: success,
      processErrors: errors,
      successRate: success + errors > 0 ? Number((success / (success + errors)).toFixed(4)) : null,
      avgProcessingMs: avg != null ? Math.round(avg) : null,
      exports: exportsCount,
      activeUsersLast7Days: active7,
      retention: totalWithEvents > 0 ? Number((returning / totalWithEvents).toFixed(4)) : null,
      ttlDays: TTL_DAYS,
      generatedAt: nowIso(),
    });
  } catch (err) {
    handleError(err, res);
  }
});

app.get('/api/health', (_req, res) => {
  res.json({
    ok: true,
    version: APP_VERSION,
    ttlDays: TTL_DAYS,
    maxTextChars: MAX_TEXT_CHARS,
    ai: {
      enabled: isGigaChatConfigured(),
      model: isGigaChatConfigured() ? GIGACHAT_MODEL : null,
    },
  });
});

/* --------------------------- Статика SPA -------------------------- */

app.use(express.static(PUBLIC_DIR, {
  extensions: ['html'],
  setHeaders(res, filePath) {
    if (filePath.endsWith('.woff2')) {
      res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
    }
  },
}));

app.use('/api', (_req, res) => {
  sendError(res, 404, 'NOT_FOUND', 'Метод API не найден');
});

app.get('*', (_req, res) => {
  res.sendFile(path.join(PUBLIC_DIR, 'index.html'));
});

/* --------------------- Обработка ошибок Express -------------------- */

// Ошибки express.json (переполнение тела, некорректный JSON) приходят сюда
// и отдаются как JSON без HTML-стектрейса.
app.use((err, _req, res, next) => {
  if (res.headersSent) return next(err);
  if (err?.type === 'entity.too.large' || err?.status === 413 || err?.statusCode === 413) {
    return sendError(res, 413, 'PAYLOAD_TOO_LARGE', 'Слишком большой запрос. Уменьшите размер текста или файла.');
  }
  if (err instanceof SyntaxError && err?.type === 'entity.parse.failed') {
    return sendError(res, 400, 'INVALID_INPUT', 'Некорректный JSON в запросе.');
  }
  console.error('[error]', err);
  return sendError(res, 500, 'INTERNAL_ERROR', 'Что-то пошло не так. Попробуйте ещё раз.');
});

/* ----------------------------- Запуск ----------------------------- */

if (!fs.existsSync(PUBLIC_DIR)) {
  console.warn('Папка public не найдена');
}

// Полная очистка базы по запросу: задайте WIPE_USERS=<метка> в .env или
// в панели переменных хостинга и перезапустите приложение. Повторно не
// сработает, пока метка не изменится (маркер хранится в DATA_DIR).
const wipeTag = (process.env.WIPE_USERS || '').trim();
if (wipeTag) {
  const markerPath = path.join(DATA_DIR, '.wipe-users-marker');
  let applied = '';
  try { applied = fs.readFileSync(markerPath, 'utf8').trim(); } catch { /* маркера ещё нет */ }
  if (applied !== wipeTag) {
    try {
      const counts = wipeAllUsers();
      fs.writeFileSync(markerPath, wipeTag);
      console.log('[wipe] все аккаунты удалены:', JSON.stringify(counts));
    } catch (err) {
      console.error('[wipe] ошибка очистки:', err.message);
    }
  }
}

const server = app.listen(PORT, () => {
  console.log(`«Текст по-человечески» запущен: http://localhost:${PORT}`);
  console.log(`База данных: ${DB_PATH}`);
  if (process.env.WIPE_USERS && String(process.env.WIPE_USERS).trim()) {
    console.log('[wipe] переменная WIPE_USERS задана — очистка выполнится только при новой метке.');
  }
  console.log(`TTL хранения: ${TTL_DAYS} дн. Лимиты: ${MAX_TEXT_CHARS} знаков.`);
  console.log(isGigaChatConfigured()
    ? `Нейросеть GigaChat: подключена, модель ${GIGACHAT_MODEL}.`
    : 'Нейросеть GigaChat: не настроена, используется движок на правилах (GIGACHAT_CRED в .env).');
  if (isVkBotConfigured()) {
    startVkBot();
  } else {
    console.log('VK-бот: не настроен (VK_GROUP_TOKEN и VK_GROUP_ID в .env).');
  }
});

server.on('close', () => {
  stopVkBot();
});

startCleanupJob();

export { app, server };
