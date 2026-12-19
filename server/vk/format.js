/**
 * Форматирование ответов VK-бота: кто сделал запрос, когда и сколько
 * токенов потрачено. Без зависимостей от сети и БД — легко тестируется.
 */
import { STYLE_LABELS, VK_TIMEZONE } from '../config.js';

const DEFAULT_TIMEZONE = VK_TIMEZONE || 'Europe/Moscow';

export function pluralTokens(n) {
  const abs = Math.abs(Number(n) || 0) % 100;
  const last = abs % 10;
  if (abs > 10 && abs < 20) return 'токенов';
  if (last === 1) return 'токен';
  if (last >= 2 && last <= 4) return 'токена';
  return 'токенов';
}

export function formatNumber(n) {
  return (Number(n) || 0).toLocaleString('ru-RU');
}

export function formatDateTime(iso, timeZone = DEFAULT_TIMEZONE) {
  if (!iso) return '—';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '—';
  try {
    return date.toLocaleString('ru-RU', {
      timeZone,
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return date.toLocaleString('ru-RU');
  }
}

/** Кто сделал запрос: email пользователя или «Гость». */
export function usageActor(row) {
  if (row && row.user_email) return String(row.user_email);
  return 'Гость';
}

/** Человеческое название движка: GigaChat или правила. */
export function engineLabel(engine) {
  return engine === 'gigachat' ? 'GigaChat' : 'правила';
}

/** Строка одного запроса: время — кто — сколько токенов (движок, стиль). */
export function formatUsageLine(row, index = null, timeZone = DEFAULT_TIMEZONE) {
  const when = formatDateTime(row.created_at, timeZone);
  const actor = usageActor(row);
  const tokens = `${formatNumber(row.tokens_total)} ${pluralTokens(row.tokens_total)}`;
  const style = STYLE_LABELS[row.style] || row.style || '';
  const details = [engineLabel(row.engine), style].filter(Boolean).join(', ');
  const prefix = index === null ? '' : `${index}. `;
  return `${prefix}${when} — ${actor} — ${tokens}${details ? ` (${details})` : ''}`;
}

function usageList(recent, timeZone) {
  if (!recent || !recent.length) {
    return 'Запросов пока нет. Обработайте текст в приложении — запись появится здесь.';
  }
  return recent
    .map((row, i) => formatUsageLine(row, i + 1, timeZone))
    .join('\n');
}

/** Ответ на команду «статистика»: сводка и последние запросы. */
export function formatStatsMessage(stats, recent, timeZone = DEFAULT_TIMEZONE) {
  const header = [
    'Запросы в приложении «Текст по-человечески»',
    '',
    `Всего запросов: ${formatNumber(stats?.totalRequests)}`,
    `Потрачено токенов: ${formatNumber(stats?.totalTokens)}`,
    `Последний запрос: ${formatDateTime(stats?.lastRequestAt, timeZone)}`,
  ].join('\n');
  if (!recent || !recent.length) {
    return `${header}\n\n${usageList(recent, timeZone)}`;
  }
  return `${header}\n\nПоследние ${recent.length}:\n${usageList(recent, timeZone)}`;
}

/** Ответ на команду «последние»: только список последних запросов. */
export function formatLastMessage(recent, timeZone = DEFAULT_TIMEZONE) {
  if (!recent || !recent.length) {
    return 'Запросов пока нет. Обработайте текст в приложении — запись появится здесь.';
  }
  return [
    `Последние ${recent.length}:`,
    usageList(recent, timeZone),
  ].join('\n');
}

/** Автоуведомление о новом запросе с сайта. */
export function formatNewRequestMessage(row, timeZone = DEFAULT_TIMEZONE) {
  return [
    'Новый запрос в приложении «Текст по-человечески»',
    '',
    formatUsageLine(row, null, timeZone),
  ].join('\n');
}

/** Строка одной регистрации: время — email — сколько запросов сделал. */
export function formatRegistrationLine(row, index = null, timeZone = DEFAULT_TIMEZONE) {
  const when = formatDateTime(row.created_at, timeZone);
  const email = row.email ? String(row.email) : '—';
  const jobs = Number(row.jobs) || 0;
  const times = jobs === 0 ? 'запросов пока нет' : `${formatNumber(jobs)} ${pluralRequests(jobs)}`;
  const prefix = index === null ? '' : `${index}. `;
  return `${prefix}${when} — ${email} — ${times}`;
}

export function pluralRequests(n) {
  const abs = Math.abs(Number(n) || 0) % 100;
  const last = abs % 10;
  if (abs > 10 && abs < 20) return 'запросов';
  if (last === 1) return 'запрос';
  if (last >= 2 && last <= 4) return 'запроса';
  return 'запросов';
}

/** Ответ на команду «регистрации»: сколько пользователей и новые за период. */
export function formatRegistrationsMessage(stats, recent, timeZone = DEFAULT_TIMEZONE) {
  const header = [
    'Пользователи приложения «Текст по-человечески»',
    '',
    `Всего зарегистрировано: ${formatNumber(stats?.total)}`,
    `Новых за ${stats?.sinceDays ?? 7} дней: ${formatNumber(stats?.recent)}`,
  ].join('\n');
  if (!recent || !recent.length) {
    return `${header}\n\nРегистраций пока нет.`;
  }
  return `${header}\n\nПоследние регистрации:\n${recent
    .map((row, i) => formatRegistrationLine(row, i + 1, timeZone))
    .join('\n')}`;
}

/** Автоуведомление о новой регистрации. */
export function formatNewRegistrationMessage(row, timeZone = DEFAULT_TIMEZONE) {
  return [
    'Новый пользователь в приложении «Текст по-человечески»',
    '',
    `${formatDateTime(row.created_at, timeZone)} — ${row.email ? String(row.email) : '—'}`,
  ].join('\n');
}

export function formatHelpMessage() {
  return [
    'Бот сообщества «Текст по-человечески».',
    'Показываю, кто делал запросы в приложении, когда и сколько токенов потрачено.',
    '',
    'Команды:',
    '• статистика — всего запросов и токенов + последние запросы',
    '• последние — последние 10 запросов: кто, когда, сколько токенов',
    '• регистрации — сколько пользователей зарегистрировалось и новые',
    '• подписчики — кто получает уведомления о новых пользователях',
    '• подписаться — присылать уведомление о каждом новом запросе с сайта',
    '• отписаться — выключить уведомления',
    '• уведомления — статус уведомлений в этом диалоге',
    '• помощь — эта справка',
  ].join('\n');
}