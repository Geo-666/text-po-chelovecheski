import path from 'node:path';
import { fileURLToPath } from 'node:url';
import fs from 'node:fs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const ROOT_DIR = path.resolve(__dirname, '..');
try {
  process.loadEnvFile(path.join(ROOT_DIR, '.env'));
} catch {
  // .env не обязателен
}
export const PUBLIC_DIR = path.join(ROOT_DIR, 'public');

/* Версия приложения. Единственный источник — поле "version" в package.json
 * (семантическое версионирование: МАЖОР.МИНОР.ПАТЧ). Отдаётся в /api/health
 * и показывается в подвале сайта.
 */
let APP_VERSION = '0.0.0';
try {
  const pkg = JSON.parse(fs.readFileSync(path.join(ROOT_DIR, 'package.json'), 'utf8'));
  if (pkg && typeof pkg.version === 'string' && pkg.version.trim()) APP_VERSION = pkg.version.trim();
} catch {
  // package.json недоступен — используем заглушку
}
export { APP_VERSION };
// На Amvera постоянное хранилище монтируется в /data, а переменная AMVERA
// выставляется платформой (значение 1). Локально и на других хостингах — ./data.
export const IS_AMVERA = Boolean(process.env.AMVERA) && process.env.AMVERA !== '0';
const DEFAULT_DATA_DIR = IS_AMVERA ? '/data' : path.join(ROOT_DIR, 'data');
const rawDataDir = (process.env.DATA_DIR || '').trim();
// На Amvera постоянно только хранилище /data. Любой другой путь (./data,
// /app/data и т.п.) живёт внутри контейнера и теряется при перезапуске или
// пересборке — принудительно используем /data.
const isPersistentPath = (p) => p === '/data' || p.startsWith('/data/');
const useRawDataDir = rawDataDir && (!IS_AMVERA || (path.isAbsolute(rawDataDir) && isPersistentPath(rawDataDir)));
export const DATA_DIR = useRawDataDir ? rawDataDir : DEFAULT_DATA_DIR;

const rawDbPath = (process.env.DB_PATH || '').trim();
// То же правило для DB_PATH: файл базы на Amvera должен лежать в /data.
export const DB_PATH = rawDbPath && (!IS_AMVERA || (path.isAbsolute(rawDbPath) && isPersistentPath(rawDbPath)))
  ? rawDbPath
  : path.join(DATA_DIR, 'app.db');

/* Секрет можно задать обычной переменной или в base64 через <ИМЯ>_B64.
 * Второй вариант нужен на хостингах, которые ломаются на спецсимволах
 * (например, Amvera). Поддерживаются base64 и base64url без padding.
 */
function readSecret(name) {
  const encoded = (process.env[`${name}_B64`] || '').trim();
  if (encoded) {
    const normalized = encoded.replace(/-/g, '+').replace(/_/g, '/');
    const padded = normalized + '='.repeat((4 - (normalized.length % 4)) % 4);
    const decoded = Buffer.from(padded, 'base64').toString('utf8');
    if (decoded) return decoded;
  }
  return process.env[name] || '';
}

const ttlRaw = Number(process.env.TTL_DAYS);
export const TTL_DAYS = Number.isFinite(ttlRaw) && ttlRaw > 0 ? ttlRaw : 10;
export const TTL_MS = Math.round(TTL_DAYS * 24 * 60 * 60 * 1000);

export const PORT = Number(process.env.PORT) || 3000;
export const MAX_TEXT_CHARS = 5000;
// Лимит ввода для администраторов и платных тарифов (знаков на текст).
export const ADMIN_MAX_CHARS = 50000;
export const MAX_HTML_BYTES = 200 * 1024;

/* ---------------- Администраторы приложения ----------------
 * Email-адреса администраторов через запятую (ADMIN_EMAILS в .env).
 * На их аккаунтах не действуют ограничения тарифов: нет квоты
 * оригиналов, вход до 50 000 знаков, DOCX без водяного знака.
 */
export const ADMIN_EMAILS = (process.env.ADMIN_EMAILS || '')
  .split(',')
  .map((v) => v.trim().toLowerCase())
  .filter(Boolean);
export function isAdminEmail(email) {
  return ADMIN_EMAILS.includes(String(email || '').trim().toLowerCase());
}
// Лимит бесплатной версии: сколько генераций текста доступно одному email
// (счётчик живёт дольше аккаунта и не сбрасывается при удалении аккаунта).
export const FREE_GENERATIONS_LIMIT = 1;
export const SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000;
// На длинный текст (до 10 000 знаков) уходит несколько запросов к GigaChat,
// поэтому запас по времени — 60 секунд.
export const MAX_PROCESSING_MS = 60_000;
export const COOKIE_NAME = 'tph_sid';
export const CONSENT_VERSION = '2026-12-14';
// На Render публичный адрес сервиса доступен в RENDER_EXTERNAL_URL.
export const APP_BASE_URL = (process.env.APP_BASE_URL || process.env.RENDER_EXTERNAL_URL || `http://localhost:${PORT}`).trim();
export const PASSWORD_RESET_TTL_MS = 30 * 60 * 1000;

// Secure-флаг cookie сессии: включается автоматически, если публичный адрес
// приложения использует https, или принудительно через COOKIE_SECURE=1.
export const COOKIE_SECURE = process.env.COOKIE_SECURE === '1'
  || process.env.COOKIE_SECURE === 'true'
  || APP_BASE_URL.toLowerCase().startsWith('https://');

// Токен для доступа к GET /api/metrics. Если не задан, метрики закрыты (404).
export const METRICS_TOKEN = readSecret('METRICS_TOKEN').trim();

/* ---------------- Защита от перебора паролей (rate limit) ----------------
 * In-memory счётчики в окне 15 минут (переопределяется RATE_LIMIT_WINDOW_MIN).
 * Сбрасываются при перезапуске процесса.
 */
const rateWindowMin = Number(process.env.RATE_LIMIT_WINDOW_MIN);
export const RATE_LIMIT_WINDOW_MS = (Number.isFinite(rateWindowMin) && rateWindowMin > 0 ? rateWindowMin : 15) * 60 * 1000;
const rateNum = (name, fallback) => {
  const value = Number(process.env[name]);
  return Number.isFinite(value) && value > 0 ? value : fallback;
};
export const RATE_LIMIT_LOGIN_IP = rateNum('RATE_LIMIT_LOGIN_IP', 30);
export const RATE_LIMIT_LOGIN_EMAIL = rateNum('RATE_LIMIT_LOGIN_EMAIL', 10);
export const RATE_LIMIT_FORGOT_IP = rateNum('RATE_LIMIT_FORGOT_IP', 10);
export const RATE_LIMIT_FORGOT_EMAIL = rateNum('RATE_LIMIT_FORGOT_EMAIL', 3);

/* ---------------- Почта для восстановления пароля (SMTP) ----------------
 * Пароль SMTP задаётся только в .env и никогда не попадает в код или логи.
 * Если SMTP_HOST не задан, письмо не уходит в сеть, а ссылка пишется
 * в лог сервера (только для локальной разработки). См. docs/password-reset.md.
 */
export const SMTP_HOST = (process.env.SMTP_HOST || '').trim();
export const SMTP_PORT = Number(process.env.SMTP_PORT) > 0 ? Number(process.env.SMTP_PORT) : 587;
export const SMTP_SECURE = process.env.SMTP_SECURE === '1' || process.env.SMTP_SECURE === 'true';
export const SMTP_USER = (process.env.SMTP_USER || '').trim();
export const SMTP_PASS = readSecret('SMTP_PASS');
export const SMTP_FROM = (process.env.SMTP_FROM || 'Текст по-человечески <no-reply@localhost>').trim();

export const ALLOWED_EXTENSIONS = ['.docx', '.pdf'];
export const STYLES = ['natural', 'simple', 'warm', 'business'];
export const STYLE_LABELS = {
  natural: 'Естественный',
  simple: 'Простой',
  warm: 'Тёплый',
  business: 'Деловой',
};

/* ---------------- GigaChat (нейросеть, опционально) ----------------
 * Ключ задаётся только в файле .env и никогда не попадает в код,
 * логи или ответы API. См. docs/gigachat.md.
 */
export const GIGACHAT_DISABLED = process.env.GIGACHAT_DISABLED === '1';
export const GIGACHAT_CRED = readSecret('GIGACHAT_CRED').trim();
export const GIGACHAT_CLIENT_ID = (process.env.GIGACHAT_CLIENT_ID || '').trim();
export const GIGACHAT_CLIENT_SECRET = readSecret('GIGACHAT_CLIENT_SECRET').trim();
export const GIGACHAT_SCOPE = (process.env.GIGACHAT_SCOPE || 'GIGACHAT_API_PERS').trim();
export const GIGACHAT_MODEL = (process.env.GIGACHAT_MODEL || 'GigaChat-2').trim();
export const GIGACHAT_OAUTH_URL = (process.env.GIGACHAT_OAUTH_URL || 'https://ngw.devices.sberbank.ru:9443/api/v2/oauth').trim();
export const GIGACHAT_API_URL = (process.env.GIGACHAT_API_URL || 'https://api.giga.chat/v1/chat/completions').trim();
export const GIGACHAT_CA_CERT = (process.env.GIGACHAT_CA_CERT || path.join(ROOT_DIR, 'certs', 'russian_trusted_root_ca.crt')).trim();
export const GIGACHAT_CA_CERT_EXPLICIT = Boolean(process.env.GIGACHAT_CA_CERT);
export const GIGACHAT_TIMEOUT_MS = Number(process.env.GIGACHAT_TIMEOUT_MS) > 0
  ? Number(process.env.GIGACHAT_TIMEOUT_MS)
  : 25_000;
// Максимум токенов в ответе. Русский текст — примерно 2–3 знака на токен,
// поэтому 8192 хватает на переписывание исходника до 10 000 знаков.
export const GIGACHAT_MAX_TOKENS = Number(process.env.GIGACHAT_MAX_TOKENS) > 0
  ? Number(process.env.GIGACHAT_MAX_TOKENS)
  : 8192;

/* ---------------- VK-бот (Long Poll API, опционально) ----------------
 * Ключ доступа сообщества задаётся только в файле .env и никогда не
 * попадает в код, логи или ответы API. См. docs/vk-bot.md.
 */
export const VK_BOT_ENABLED = process.env.VK_BOT_ENABLED !== '0';
export const VK_GROUP_TOKEN = readSecret('VK_GROUP_TOKEN').trim();
export const VK_GROUP_ID = (process.env.VK_GROUP_ID || '').trim();
export const VK_API_VERSION = (process.env.VK_API_VERSION || '5.199').trim();
export const VK_LONG_POLL_WAIT = Number(process.env.VK_LONG_POLL_WAIT) > 0
  ? Math.min(Number(process.env.VK_LONG_POLL_WAIT), 90)
  : 25;
export const VK_BOT_POLL_INTERVAL_MS = Number(process.env.VK_BOT_POLL_INTERVAL_MS) > 0
  ? Number(process.env.VK_BOT_POLL_INTERVAL_MS)
  : 5_000;
export const VK_TIMEZONE = (process.env.VK_TIMEZONE || 'Europe/Moscow').trim();
// Дополнительные получатели автоуведомлений о каждом запросе (через запятую).
// peer_id пользователя или беседы. Подписчики командой «подписаться» в боте
// хранятся в БД и добавляются к этому списку.
export const VK_NOTIFY_PEER_IDS = (process.env.VK_NOTIFY_PEER_IDS || '')
  .split(',')
  .map((v) => Number(String(v).trim()))
  .filter((v) => Number.isFinite(v) && v > 0);
