/**
 * Клиент GigaChat API (Сбер).
 *
 * Документация: папка API/ (GigaChat_01_Авторизация.md, GigaChat_02_Генерация_ответа.md,
 * GigaChat_03_Ошибки.md).
 *
 * Безопасность:
 * - ключ авторизации читается только из .env (server/config.js) и нигде не логируется;
 * - токен доступа живёт 30 минут, кэшируется и обновляется за минуту до истечения;
 * - проверка TLS-сертификатов не отключается: к стандартным корням добавляется
 *   корневой сертификат НУЦ Минцифры (certs/russian_trusted_root_ca.crt);
 * - ошибки оборачиваются в GigaChatError без ключей и токенов.
 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import https from 'node:https';
import path from 'node:path';
import tls from 'node:tls';

import {
  ROOT_DIR,
  GIGACHAT_DISABLED,
  GIGACHAT_CRED,
  GIGACHAT_CLIENT_ID,
  GIGACHAT_CLIENT_SECRET,
  GIGACHAT_SCOPE,
  GIGACHAT_MODEL,
  GIGACHAT_OAUTH_URL,
  GIGACHAT_API_URL,
  GIGACHAT_CA_CERT,
  GIGACHAT_CA_CERT_EXPLICIT,
  GIGACHAT_TIMEOUT_MS,
  GIGACHAT_MAX_TOKENS,
} from '../config.js';

const USER_AGENT = 'text-po-chelovecheski/1.0';

export class GigaChatError extends Error {
  constructor(code, message, details = {}) {
    super(message);
    this.name = 'GigaChatError';
    this.code = code;
    this.status = details.status;
    this.apiMessage = details.apiMessage;
  }
}

/** Ключ авторизации: GIGACHAT_CRED либо сборка из Client ID и Client Secret. */
function credentials() {
  if (GIGACHAT_CRED) return GIGACHAT_CRED;
  if (GIGACHAT_CLIENT_ID && GIGACHAT_CLIENT_SECRET) {
    return Buffer.from(`${GIGACHAT_CLIENT_ID}:${GIGACHAT_CLIENT_SECRET}`).toString('base64');
  }
  return '';
}

export function isGigaChatConfigured() {
  return !GIGACHAT_DISABLED && Boolean(credentials());
}

/**
 * Корневые сертификаты: стандартные корни Node + сертификат НУЦ Минцифры.
 * Проверка сертификатов не отключается. Файл читается один раз.
 */
let caCache = null;

function getCaOptions() {
  if (caCache) return caCache;
  if (!GIGACHAT_CA_CERT) return {};
  const resolved = path.isAbsolute(GIGACHAT_CA_CERT)
    ? GIGACHAT_CA_CERT
    : path.resolve(ROOT_DIR, GIGACHAT_CA_CERT);
  if (!fs.existsSync(resolved)) {
    if (GIGACHAT_CA_CERT_EXPLICIT) {
      throw new GigaChatError(
        'GIGACHAT_CA_MISSING',
        'Файл сертификата Минцифры не найден. Проверьте путь GIGACHAT_CA_CERT в .env.',
      );
    }
    // Файла нет по умолчанию — работаем со стандартными корнями.
    return {};
  }
  const extra = fs.readFileSync(resolved, 'utf8');
  caCache = { ca: [...tls.rootCertificates, extra], rejectUnauthorized: true };
  return caCache;
}

function parseJsonSafe(raw) {
  try {
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

/** Минимальный HTTPS-запрос с таймаутом и настраиваемыми корнями. */
function request(urlString, { method = 'GET', headers = {}, body, timeoutMs = GIGACHAT_TIMEOUT_MS } = {}) {
  return new Promise((resolve, reject) => {
    let url;
    try {
      url = new URL(urlString);
    } catch {
      reject(new GigaChatError('GIGACHAT_CONFIG_ERROR', 'Некорректный адрес GigaChat API'));
      return;
    }
    let caOptions = {};
    try {
      caOptions = getCaOptions();
    } catch (err) {
      reject(err);
      return;
    }
    const lib = url.protocol === 'http:' ? http : https;
    const req = lib.request(
      url,
      {
        method,
        headers: {
          ...headers,
          ...(body ? { 'Content-Length': Buffer.byteLength(body) } : {}),
        },
        timeout: timeoutMs,
        ...caOptions,
      },
      (res) => {
        const chunks = [];
        res.on('data', (chunk) => chunks.push(chunk));
        res.on('end', () => {
          resolve({ status: res.statusCode || 0, body: Buffer.concat(chunks).toString('utf8') });
        });
      },
    );
    req.on('timeout', () => {
      req.destroy(new GigaChatError('GIGACHAT_TIMEOUT', 'GigaChat не ответил вовремя'));
    });
    req.on('error', (err) => {
      if (err instanceof GigaChatError) reject(err);
      else reject(new GigaChatError('GIGACHAT_NETWORK_ERROR', 'Не удалось связаться с GigaChat'));
    });
    if (body) req.write(body);
    req.end();
  });
}

/* --------------------------- Токен доступа --------------------------- */

let tokenCache = { token: '', expiresAt: 0 };
let tokenPromise = null;

async function requestAccessToken() {
  const cred = credentials();
  if (!cred) {
    throw new GigaChatError('GIGACHAT_NOT_CONFIGURED', 'Не задан ключ авторизации GigaChat');
  }
  const body = `scope=${encodeURIComponent(GIGACHAT_SCOPE)}`;
  const res = await request(GIGACHAT_OAUTH_URL, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/x-www-form-urlencoded',
      Accept: 'application/json',
      RqUID: crypto.randomUUID(),
      Authorization: `Basic ${cred}`,
      'User-Agent': USER_AGENT,
    },
    body,
    timeoutMs: Math.min(GIGACHAT_TIMEOUT_MS, 15_000),
  });
  const data = parseJsonSafe(res.body);
  if (res.status < 200 || res.status >= 300 || !data || typeof data.access_token !== 'string') {
    throw new GigaChatError(
      'GIGACHAT_AUTH_ERROR',
      'GigaChat отклонил ключ авторизации',
      { status: res.status },
    );
  }
  const expiresAt = Number(data.expires_at) || Date.now() + 29 * 60 * 1000;
  tokenCache = { token: data.access_token, expiresAt };
  return tokenCache.token;
}

export async function getAccessToken() {
  if (tokenCache.token && Date.now() < tokenCache.expiresAt - 60_000) {
    return tokenCache.token;
  }
  if (!tokenPromise) {
    tokenPromise = requestAccessToken().finally(() => {
      tokenPromise = null;
    });
  }
  return tokenPromise;
}

export function resetAccessToken() {
  tokenCache = { token: '', expiresAt: 0 };
}

/* ------------------------------ Генерация ------------------------------ */

async function sendChatRequest(token, payload, timeoutMs) {
  return request(GIGACHAT_API_URL, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Accept: 'application/json',
      Authorization: `Bearer ${token}`,
      'User-Agent': USER_AGENT,
    },
    body: JSON.stringify(payload),
    timeoutMs,
  });
}

/**
 * Запрос к чат-дополнению. При 401 (истёкший токен) обновляет токен и
 * повторяет запрос один раз.
 * @returns {Promise<{content: string, usage: object|null, finishReason: string|null}>}
 */
export async function chatCompletion(systemPrompt, userText, options = {}) {
  // С запасом на полный пересказ без сокращений: ~1,2 токена на знак + 1000.
  const maxTokens = options.maxTokens
    || Math.min(GIGACHAT_MAX_TOKENS, Math.max(1024, Math.ceil(userText.length * 1.2) + 1000));
  const payload = {
    model: GIGACHAT_MODEL,
    messages: [
      { role: 'system', content: systemPrompt },
      { role: 'user', content: userText },
    ],
    temperature: options.temperature ?? 0.25,
    max_tokens: maxTokens,
  };

  const timeoutMs = options.timeoutHint
    ? Math.min(GIGACHAT_TIMEOUT_MS, Math.max(3000, options.timeoutHint))
    : GIGACHAT_TIMEOUT_MS;

  let res = await sendChatRequest(await getAccessToken(), payload, timeoutMs);
  if (res.status === 401) {
    resetAccessToken();
    res = await sendChatRequest(await getAccessToken(), payload, timeoutMs);
  }

  const data = parseJsonSafe(res.body);
  if (res.status < 200 || res.status >= 300) {
    throw new GigaChatError(
      'GIGACHAT_API_ERROR',
      'GigaChat вернул ошибку',
      { status: res.status },
    );
  }
  const choice = data && Array.isArray(data.choices) ? data.choices[0] : null;
  const content = choice && choice.message && typeof choice.message.content === 'string'
    ? choice.message.content
    : '';
  if (!content.trim()) {
    throw new GigaChatError('GIGACHAT_EMPTY_RESPONSE', 'GigaChat вернул пустой ответ');
  }
  return {
    content,
    usage: data.usage || null,
    finishReason: choice ? choice.finish_reason || null : null,
  };
}