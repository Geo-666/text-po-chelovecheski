/**
 * VK-бот сообщества через Long Poll API.
 *
 * Бот отвечает на сообщения сообщества и показывает, кто делал запросы в
 * приложении, в какое время и сколько токенов потрачено.
 *
 * Безопасность:
 * - ключ доступа сообщества (VK_GROUP_TOKEN) читается только из .env
 *   (server/config.js) и не выводится в логи и ответы;
 * - все методы VK API вызываются POST-запросом, чтобы токен не попадал в URL;
 * - в лог пишутся только события запуска и коды ошибок без секретов.
 */
import {
  VK_BOT_ENABLED,
  VK_GROUP_TOKEN,
  VK_GROUP_ID,
  VK_API_VERSION,
  VK_LONG_POLL_WAIT,
  VK_BOT_POLL_INTERVAL_MS,
  VK_TIMEZONE,
  VK_NOTIFY_PEER_IDS,
} from '../config.js';
import {
  getRecentUsage,
  getUsageStats,
  getRecentRegistrations,
  getRegistrationStats,
  getVkSubscribers,
  addVkSubscriber,
  removeVkSubscriber,
  isVkSubscriber,
} from '../db.js';
import {
  formatHelpMessage,
  formatLastMessage,
  formatNewRequestMessage,
  formatNewRegistrationMessage,
  formatRegistrationsMessage,
  formatStatsMessage,
} from './format.js';

const VK_API_BASE = 'https://api.vk.com/method/';
const MAX_MESSAGE_LENGTH = 4000;

export function isVkBotConfigured() {
  return VK_BOT_ENABLED && Boolean(VK_GROUP_TOKEN) && Boolean(VK_GROUP_ID);
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/** Вызов метода VK API. Токен передаётся в теле POST, не в URL. */
async function vkApi(method, params = {}) {
  const body = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined && value !== null) body.set(key, String(value));
  }
  body.set('access_token', VK_GROUP_TOKEN);
  body.set('v', VK_API_VERSION);

  const res = await fetch(`${VK_API_BASE}${method}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body,
    signal: AbortSignal.timeout(20_000),
  });
  const data = await res.json().catch(() => null);
  if (!data) {
    const err = new Error(`VK API ${method}: некорректный ответ`);
    err.code = 'VK_BAD_RESPONSE';
    throw err;
  }
  if (data.error) {
    const err = new Error(`VK API ${method}: ${data.error.error_code} ${data.error.error_msg || ''}`.trim());
    err.code = data.error.error_code;
    throw err;
  }
  return data.response;
}

async function getLongPollServer() {
  const response = await vkApi('groups.getLongPollServer', {
    group_id: VK_GROUP_ID,
  });
  if (!response || !response.server || !response.key || !response.ts) {
    const err = new Error('VK Long Poll: сервер не вернул параметры подключения');
    err.code = 'VK_LP_CONFIG';
    throw err;
  }
  return { server: response.server, key: response.key, ts: String(response.ts) };
}

/** Один запрос к Long Poll серверу (long polling с ожиданием). */
async function pollLongPoll(lp) {
  const url = new URL(lp.server);
  url.searchParams.set('act', 'a_check');
  url.searchParams.set('key', lp.key);
  url.searchParams.set('ts', lp.ts);
  url.searchParams.set('wait', String(VK_LONG_POLL_WAIT));
  url.searchParams.set('mode', '2');
  url.searchParams.set('version', '3');

  const res = await fetch(url, {
    signal: AbortSignal.timeout((VK_LONG_POLL_WAIT + 15) * 1000),
  });
  const data = await res.json().catch(() => null);
  if (!data) {
    const err = new Error('VK Long Poll: некорректный ответ');
    err.code = 'VK_BAD_RESPONSE';
    throw err;
  }
  return data;
}

async function sendMessage(peerId, text) {
  let message = String(text || '');
  if (message.length > MAX_MESSAGE_LENGTH) {
    message = `${message.slice(0, MAX_MESSAGE_LENGTH - 1)}…`;
  }
  await vkApi('messages.send', {
    peer_id: peerId,
    message,
    random_id: Math.floor(Math.random() * 2_147_483_647),
  });
}

/** Подбирает ответ по тексту сообщения. peerId нужен для подписки на уведомления. */
export function buildReply(rawText, peerId = null) {
  const text = String(rawText || '')
    .trim()
    .toLowerCase()
    .replace(/^\/+/, '')
    .replace(/@[a-z0-9_.-]+/g, '')
    .replace(/[!?.,;:]+$/g, '')
    .trim();

  if (!text || /^(help|помощь|start|начать|привет|меню|команды)\b/.test(text)) {
    return formatHelpMessage();
  }

  if (/^(подписаться|подписка|notify\s+on|on)$/.test(text)
    || /^(уведомления|вкл|включить)\s+(вкл|включить|включены|on)$/.test(text)) {
    if (peerId) addVkSubscriber(peerId);
    return 'Уведомления включены: теперь я буду присылать сюда сообщение о каждом новом запросе с сайта — кто, когда и сколько токенов потрачено. Выключить: «отписаться».';
  }

  if (/^(отписаться|отписка|notify\s+off|off)$/.test(text)
    || /^(уведомления|выкл|выключить)\s+(выкл|выключить|выключены|off)$/.test(text)) {
    if (peerId) removeVkSubscriber(peerId);
    return 'Уведомления выключены. Включить снова: «подписаться».';
  }

  if (/^(уведомления|статус\s+уведомлений|notify)$/.test(text)) {
    if (peerId && isVkSubscriber(peerId)) {
      return 'Уведомления о новых запросах включены. Выключить: «отписаться».';
    }
    return 'Уведомления о новых запросах выключены. Включить: «подписаться».';
  }

  if (/^(подписчики|подписки|кто получает|получатели)/.test(text)) {
    const list = getVkSubscribers();
    if (!list.length) {
      return 'Пока никто не подписан на уведомления о новых пользователях. Напишите «подписаться» в этом диалоге.';
    }
    return `Подписаны на уведомления о новых пользователях: ${list.length}.\nЧтобы перестать получать — напишите «отписаться».`;
  }

  // Команды с периодом: «регистрации за 30», «статистика за 30 дней».
  const withPeriod = /^(регистрации|реги|users|registrations|статистика|стата|отчет|отчёт)\s+(за|за период)\s*(\d{1,3})/.exec(text);
  if (withPeriod) {
    const days = Number(withPeriod[3]);
    if (days > 0 && days <= 90) {
      if (/^(регистрации|реги|users|registrations)/.test(withPeriod[1])) {
        return formatRegistrationsMessage(getRegistrationStats(days), getRecentRegistrations(10), VK_TIMEZONE);
      }
      return formatStatsMessage(getUsageStats(), getRecentUsage(10), VK_TIMEZONE);
    }
  }

  if (/^(регистрации|регистрация|зарегистрированные|пользователи|users|registrations|реги)/.test(text)) {
    return formatRegistrationsMessage(getRegistrationStats(7), getRecentRegistrations(10), VK_TIMEZONE);
  }

  // Отчёт по запросам с сайта: «статистика», «отчёт», «сколько запросов».
  if (
    /^(отчет|отчёт)\b/.test(text)
    || /^(сколько|во сколько)\b/.test(text)
    || /^(статистика|статистичка|стата|запросы|запросы с сайта|токены)\b/.test(text)
    || text.includes('стат')
    || text.includes('токен')
    || text.includes('отчет')
    || text.includes('отчёт')
  ) {
    return formatStatsMessage(getUsageStats(), getRecentUsage(10), VK_TIMEZONE);
  }

  if (
    /^(last|последние|запросы)\b/.test(text)
    || text.includes('последн')
  ) {
    return formatLastMessage(getRecentUsage(10), VK_TIMEZONE);
  }

  return formatHelpMessage();
}

async function handleMessage(message) {
  if (!message) return;
  const fromId = Number(message.from_id);
  // Не отвечаем на собственные сообщения сообщества.
  if (!Number.isFinite(fromId) || fromId < 0) return;
  const peerId = Number(message.peer_id) || fromId;
  const reply = buildReply(message.text, peerId);
  await sendMessage(peerId, reply);
}

/**
 * Автоуведомление о новом запросе: отправляет сообщение всем подписчикам
 * (команда «подписаться» в боте) и адресам из VK_NOTIFY_PEER_IDS.
 * Не бросает исключений и не блокирует обработку текста.
 */
export async function notifyUsage(row) {
  if (!isVkBotConfigured() || !row) return false;
  const recipients = new Set([...VK_NOTIFY_PEER_IDS, ...getVkSubscribers()]);
  if (!recipients.size) return false;
  const text = formatNewRequestMessage(row, VK_TIMEZONE);
  let sent = 0;
  for (const peerId of recipients) {
    try {
      await sendMessage(peerId, text);
      sent += 1;
    } catch (err) {
      // В лог — только код ошибки, без токена и текста запроса.
      console.error('[vk] ошибка уведомления:', err.code || err.message);
    }
  }
  return sent > 0;
}

/**
 * Автоуведомление о новой регистрации: всем подписчикам на уведомления
 * (команда «подписаться») и адресам из VK_NOTIFY_PEER_IDS.
 */
export async function notifyRegistration(row) {
  if (!isVkBotConfigured() || !row) return false;
  const recipients = new Set([...VK_NOTIFY_PEER_IDS, ...getVkSubscribers()]);
  if (!recipients.size) return false;
  const text = formatNewRegistrationMessage(row, VK_TIMEZONE);
  let sent = 0;
  for (const peerId of recipients) {
    try {
      await sendMessage(peerId, text);
      sent += 1;
    } catch (err) {
      console.error('[vk] ошибка уведомления о регистрации:', err.code || err.message);
    }
  }
  return sent > 0;
}

async function handleUpdate(update) {
  if (!update || typeof update !== 'object') return;
  if (update.type !== 'message_new') return;
  const object = update.object || {};
  // В версиях 5.103+ объект приходит как { message: {...}, client_info: {...} }.
  const message = object.message || object;
  await handleMessage(message);
}

let running = false;
let loopPromise = null;

async function runLoop() {
  let lp = null;
  let lastError = '';
  while (running) {
    try {
      if (!lp) {
        lp = await getLongPollServer();
        lastError = '';
      }
      const data = await pollLongPoll(lp);
      if (data.failed) {
        // 1 — устарел ts, 2 — устарел key, 3 — потеряна история.
        lp = null;
        continue;
      }
      if (data.ts) lp.ts = String(data.ts);
      for (const update of data.updates || []) {
        try {
          await handleUpdate(update);
        } catch (err) {
          console.error('[vk] ошибка обработки сообщения:', err.code || err.message);
        }
      }
    } catch (err) {
      const reason = err.code || err.message || 'unknown';
      if (reason !== lastError) {
        console.error('[vk] ошибка Long Poll:', reason);
        lastError = reason;
      }
      lp = null;
      await sleep(VK_BOT_POLL_INTERVAL_MS);
    }
  }
}

/** Запускает фоновый цикл Long Poll. Без токена и group_id ничего не делает. */
export function startVkBot() {
  if (!isVkBotConfigured() || running) return false;
  running = true;
  loopPromise = runLoop().finally(() => {
    running = false;
    loopPromise = null;
  });
  console.log(`VK-бот: запущен (Long Poll, сообщество ${VK_GROUP_ID}).`);
  return true;
}

export function stopVkBot() {
  running = false;
  return loopPromise;
}