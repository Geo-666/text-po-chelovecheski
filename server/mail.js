/**
 * Отправка письма со ссылкой для восстановления пароля.
 *
 * Если SMTP не настроен (нет SMTP_HOST), письмо не уходит в сеть:
 * используется streamTransport, а ссылка пишется в лог сервера —
 * это режим только для локальной разработки.
 * Пароль SMTP в логи не выводится.
 */
import nodemailer from 'nodemailer';
import {
  SMTP_HOST, SMTP_PORT, SMTP_SECURE, SMTP_USER, SMTP_PASS, SMTP_FROM,
} from './config.js';

export function isMailConfigured() {
  return Boolean(SMTP_HOST);
}

let transporter = null;

function getTransport() {
  if (!isMailConfigured()) {
    return nodemailer.createTransport({ streamTransport: true, newline: 'unix', buffer: true });
  }
  if (!transporter) {
    transporter = nodemailer.createTransport({
      host: SMTP_HOST,
      port: SMTP_PORT,
      secure: SMTP_SECURE,
      auth: SMTP_USER ? { user: SMTP_USER, pass: SMTP_PASS } : undefined,
    });
  }
  return transporter;
}

export function buildResetLetter({ link, expiresMinutes }) {
  const subject = 'Восстановление пароля — «Текст по-человечески»';
  const text = [
    'Здравствуйте!',
    '',
    'Вы запросили восстановление пароля в приложении «Текст по-человечески».',
    `Перейдите по ссылке и задайте новый пароль: ${link}`,
    '',
    `Ссылка действует ${expiresMinutes} мин. и срабатывает один раз.`,
    'Если вы не запрашивали восстановление, просто проигнорируйте это письмо — пароль останется прежним.',
  ].join('\n');
  const html = `
    <p>Здравствуйте!</p>
    <p>Вы запросили восстановление пароля в приложении «Текст по-человечески».</p>
    <p><a href="${link}">Задать новый пароль</a></p>
    <p>Ссылка действует ${expiresMinutes} мин. и срабатывает один раз.<br>
    Если вы не запрашивали восстановление, просто проигнорируйте это письмо — пароль останется прежним.</p>`;
  return { subject, text, html };
}

export async function sendPlanRecoveryEmail({ to, link }) {
  if (!isMailConfigured()) throw Object.assign(new Error('SMTP is not configured'), { code: 'MAIL_NOT_CONFIGURED' });
  await getTransport().sendMail({
    from: SMTP_FROM,
    to,
    subject: 'Восстановление платного доступа — Text-Forme',
    text: `Для восстановления доступа перейдите по ссылке: ${link}\nСсылка действует 30 минут и используется один раз. Если вы не запрашивали восстановление, проигнорируйте письмо.`,
  });
}

export async function sendResetEmail({ to, link, expiresMinutes }) {
  const { subject, text, html } = buildResetLetter({ link, expiresMinutes });
  await getTransport().sendMail({ from: SMTP_FROM, to, subject, text, html });
  if (!isMailConfigured()) {
    // Режим разработки: SMTP не настроен, письмо в сеть не отправлялось.
    console.warn(`[mail] SMTP не настроен — письмо для ${to} не отправлено. Ссылка для восстановления: ${link}`);
    return { delivered: false };
  }
  return { delivered: true };
}
