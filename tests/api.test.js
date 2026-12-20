import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PORT = 3100 + Math.floor(Math.random() * 400);
const BASE = `http://127.0.0.1:${PORT}`;
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'tph-test-'));
const DB_PATH = path.join(TMP, 'test.db');
const FIXTURES = path.join(ROOT, 'tests', 'fixtures');

let serverProcess;
let cookie = '';

async function waitForHealth() {
  const deadline = Date.now() + 15000;
  while (Date.now() < deadline) {
    try {
      const res = await fetch(`${BASE}/api/health`);
      if (res.ok) return;
    } catch {
      // сервер ещё запускается
    }
    await new Promise((r) => setTimeout(r, 150));
  }
  throw new Error('Сервер не запустился за 15 секунд');
}

async function request(pathname, options = {}) {
  const { method = 'GET', json, formData, useAuth = true, headers: extraHeaders = {} } = options;
  const headers = { ...extraHeaders };
  if (useAuth && cookie) headers.Cookie = cookie;
  let body;
  if (formData) {
    body = formData;
  } else if (json !== undefined) {
    headers['Content-Type'] = 'application/json';
    body = JSON.stringify(json);
  }
  const res = await fetch(BASE + pathname, { method, headers, body });
  const setCookie = res.headers.get('set-cookie');
  if (setCookie) cookie = setCookie.split(';')[0];
  const contentType = res.headers.get('content-type') || '';
  let data;
  if (contentType.includes('application/json')) {
    data = await res.json();
  } else {
    data = Buffer.from(await res.arrayBuffer());
  }
  return { status: res.status, data, contentType, headers: res.headers };
}

function makeText(chars) {
  const base = 'Студенты пишут работы. ';
  return base.repeat(Math.ceil(chars / base.length)).slice(0, chars);
}

before(async () => {
  serverProcess = spawn(process.execPath, ['server/index.js'], {
    cwd: ROOT,
    env: {
      ...process.env,
      PORT: String(PORT),
      DATA_DIR: TMP,
      DB_PATH,
      TTL_DAYS: '10',
      // Тесты не должны ходить в GigaChat, даже если ключ задан в .env.
      GIGACHAT_DISABLED: '1',
      // Почта и VK-бот в тестах отключены, даже если настроены в .env.
      SMTP_HOST: '',
      VK_BOT_ENABLED: '0',
      // Адрес и токен метрик задаются тестами, а не берутся из .env.
      APP_BASE_URL: BASE,
      COOKIE_SECURE: '0',
      METRICS_TOKEN: 'test-metrics-token',
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let stderr = '';
  serverProcess.stderr.on('data', (chunk) => { stderr += chunk.toString(); });
  try {
    await waitForHealth();
  } catch (err) {
    throw new Error(`${err.message}\n${stderr}`);
  }
});

after(async () => {
  if (serverProcess) {
    serverProcess.kill();
    await new Promise((r) => setTimeout(r, 300));
  }
  try {
    fs.rmSync(TMP, { recursive: true, force: true });
  } catch {
    // ignore
  }
});

test('health отвечает и сообщает лимиты', async () => {
  const res = await request('/api/health');
  assert.equal(res.status, 200);
  assert.equal(res.data.ok, true);
  assert.equal(res.data.maxTextChars, 10000);
  assert.equal(res.data.maxFileBytes, 1048576);
  assert.equal(res.data.ttlDays, 10);
  assert.equal(res.data.ai.enabled, false);
  // Версия отдаётся из package.json и должна быть в формате semver.
  assert.match(res.data.version, /^\d+\.\d+\.\d+$/);
});

test('без регистрации сервис недоступен', async () => {
  const process = await request('/api/process', {
    method: 'POST',
    json: { text: 'В 2024 году Иван Петров написал 12 работ.', style: 'natural' },
    useAuth: false,
  });
  assert.equal(process.status, 401);
  assert.equal(process.data.error.code, 'AUTH_REQUIRED');

  const form = new FormData();
  form.append('file', new Blob([Buffer.from('%PDF-1.4')], { type: 'application/pdf' }), 'test.pdf');
  const upload = await request('/api/documents/upload', { method: 'POST', formData: form, useAuth: false });
  assert.equal(upload.status, 401);
  assert.equal(upload.data.error.code, 'AUTH_REQUIRED');

  const exported = await request('/api/export', {
    method: 'POST',
    json: { html: '<p>Текст</p>' },
    useAuth: false,
  });
  assert.equal(exported.status, 401);
  assert.equal(exported.data.error.code, 'AUTH_REQUIRED');

  const history = await request('/api/history', { useAuth: false });
  assert.equal(history.status, 401);
  assert.equal(history.data.error.code, 'AUTH_REQUIRED');
});

test('регистрация без согласия отклоняется', async () => {
  const res = await request('/api/auth/register', {
    method: 'POST',
    json: { email: 'no-consent@example.com', password: 'password123', consent: false },
  });
  assert.equal(res.status, 400);
  assert.equal(res.data.error.code, 'CONSENT_REQUIRED');
});

test('регистрация с согласием создаёт аккаунт и сессию', async () => {
  const res = await request('/api/auth/register', {
    method: 'POST',
    json: { email: 'student@example.com', password: 'password123', consent: true },
  });
  assert.equal(res.status, 201);
  assert.equal(res.data.user.email, 'student@example.com');
  assert.ok(res.data.user.consent_at);
  assert.ok(cookie.startsWith('tph_sid='));

  const me = await request('/api/auth/me');
  assert.equal(me.data.user.email, 'student@example.com');
  assert.equal(me.data.stats.jobs, 0);
});

test('движок по умолчанию — правила, нейросеть отключена', async () => {
  const res = await request('/api/process', {
    method: 'POST',
    json: { text: 'В 2024 году Иван Петров написал 12 работ. Однако данный подход является важным.', style: 'natural' },
  });
  assert.equal(res.status, 200, JSON.stringify(res.data));
  assert.equal(res.data.job.engine, 'rules');
});

test('явный запрос GigaChat без ключа отклоняется', async () => {
  const res = await request('/api/process', {
    method: 'POST',
    json: {
      text: 'В 2024 году Иван Петров написал 12 работ. Однако данный подход является важным.',
      style: 'natural',
      engine: 'gigachat',
    },
  });
  assert.equal(res.status, 503);
  assert.equal(res.data.error.code, 'GIGACHAT_NOT_CONFIGURED');
});

test('неизвестный движок отклоняется', async () => {
  const res = await request('/api/process', {
    method: 'POST',
    json: { text: 'Тестовый текст.', style: 'natural', engine: 'unknown' },
  });
  assert.equal(res.status, 400);
  assert.equal(res.data.error.code, 'INVALID_ENGINE');
});

test('пустой текст и превышение лимита 10 000 знаков отклоняются', async () => {
  const empty = await request('/api/process', { method: 'POST', json: { text: '   ', style: 'natural' } });
  assert.equal(empty.status, 400);
  assert.equal(empty.data.error.code, 'EMPTY_TEXT');

  const tooLong = await request('/api/process', { method: 'POST', json: { text: makeText(10001), style: 'natural' } });
  assert.equal(tooLong.status, 400);
  assert.equal(tooLong.data.error.code, 'TEXT_TOO_LONG');
  assert.equal(tooLong.data.error.length, 10001);
  assert.equal(tooLong.data.error.limit, 10000);

  const exact = await request('/api/process', { method: 'POST', json: { text: makeText(10000), style: 'natural' } });
  assert.equal(exact.status, 200, JSON.stringify(exact.data));
  assert.equal(exact.data.saved, true);
  assert.ok(exact.data.job.id);
});

test('текст на неподдерживаемом языке отклоняется', async () => {
  const res = await request('/api/process', {
    method: 'POST',
    json: { text: '这是一个用于测试的文本，包含一些汉字和数字 2024。', style: 'natural' },
  });
  assert.equal(res.status, 400);
  assert.equal(res.data.error.code, 'NOT_RUSSIAN');
});

test('тексты на английском, французском, испанском и португальском обрабатываются', async () => {
  const samples = [
    'In 2024 Ivan Petrov received 95 points, however these figures are important.',
    'En 2024, Ivan Petrov a reçu 95 points, cependant ces chiffres sont importants.',
    'En 2024, Ivan Petrov recibió 95 puntos, sin embargo estas cifras son importantes.',
    'Em 2024, Ivan Petrov recebeu 95 pontos, no entanto estes números são importantes.',
  ];
  for (const text of samples) {
    const res = await request('/api/process', { method: 'POST', json: { text, style: 'natural' } });
    assert.equal(res.status, 200, `${text}: ${JSON.stringify(res.data)}`);
    assert.ok(res.data.job.resultText.includes('2024'));
    assert.ok(res.data.job.resultText.includes('95'));
    assert.ok(res.data.job.resultText.includes('Petrov'));
  }
});

test('обработка работает во всех четырёх стилях и сохраняет факты', async () => {
  const text = 'В настоящее время Иван Петров в 2024 году получил 95 баллов, однако данные показатели являются важными.';
  for (const style of ['natural', 'simple', 'warm', 'business']) {
    const res = await request('/api/process', { method: 'POST', json: { text, style } });
    assert.equal(res.status, 200, `${style}: ${JSON.stringify(res.data)}`);
    assert.equal(res.data.job.style, style);
    assert.equal(res.data.job.factsVerified, true, `${style}: ${JSON.stringify(res.data.job.discrepancies)}`);
    assert.ok(res.data.job.resultText.includes('2024'));
    assert.ok(res.data.job.resultText.includes('95'));
    assert.ok(res.data.job.resultText.includes('Иван'));
    assert.ok(res.data.job.id);
  }
});

test('usage_log фиксирует кто, когда и сколько токенов потрачено', async () => {
  const text = 'В 2024 году Иван Петров написал 12 работ.';
  const auth = await request('/api/process', { method: 'POST', json: { text, style: 'natural' } });
  assert.equal(auth.status, 200, JSON.stringify(auth.data));
  // Без авторизации обработка невозможна, поэтому и записи нет.
  const guest = await request('/api/process', { method: 'POST', json: { text, style: 'simple' }, useAuth: false });
  assert.equal(guest.status, 401);

  const db = new DatabaseSync(DB_PATH, { readOnly: true });
  try {
    const rows = db.prepare(`
      SELECT user_email, style, engine, tokens_total, created_at
      FROM usage_log ORDER BY id DESC LIMIT 1
    `).all();
    assert.equal(rows.length, 1);
    assert.equal(rows[0].user_email, 'student@example.com');
    assert.equal(rows[0].style, 'natural');
    assert.equal(rows[0].engine, 'rules');
    assert.equal(rows[0].tokens_total, 0);
    assert.ok(rows[0].created_at);
  } finally {
    db.close();
  }
});

test('история содержит сохранённые обработки', async () => {
  const res = await request('/api/history');
  assert.equal(res.status, 200);
  assert.ok(res.data.total >= 5, `total=${res.data.total}`);
  const item = res.data.items[0];
  assert.ok(item.id);
  assert.ok(item.styleLabel);
  assert.ok(item.snippet);
  assert.equal(item.status, 'done');
});

test('деталь истории, редактирование и пересчёт фактов', async () => {
  const process = await request('/api/process', {
    method: 'POST',
    json: { text: 'В 2024 году 95 студентов сдали экзамен.', style: 'natural' },
  });
  const id = process.data.job.id;
  const detail = await request(`/api/history/${id}`);
  assert.equal(detail.status, 200);
  assert.ok(detail.data.job.originalText.includes('2024'));
  assert.ok(detail.data.job.resultHtml.includes('2024'));

  const edited = await request(`/api/history/${id}`, {
    method: 'PUT',
    json: { resultHtml: '<h2>Итоги</h2><p>Много студентов сдали экзамен.</p><ul><li>Пункт</li></ul>' },
  });
  assert.equal(edited.status, 200);
  assert.equal(edited.data.job.factsVerified, false);
  assert.ok(edited.data.job.discrepancies.some((d) => d.value === '2024'));
  assert.equal(edited.data.job.resultText.includes('Итоги'), true);

  const deleted = await request(`/api/history/${id}`, { method: 'DELETE' });
  assert.equal(deleted.status, 200);
  const gone = await request(`/api/history/${id}`);
  assert.equal(gone.status, 404);
  assert.equal(gone.data.error.code, 'NOT_FOUND');
});

test('экспорт docx из истории возвращает корректный файл', async () => {
  const history = await request('/api/history?limit=1');
  const id = history.data.items[0].id;
  const res = await request(`/api/history/${id}/export`);
  assert.equal(res.status, 200);
  assert.ok(res.contentType.includes('wordprocessingml'));
  assert.ok(res.data.length > 1000);
  assert.equal(res.data[0], 0x50);
  assert.equal(res.data[1], 0x4b);
});

test('экспорт docx без авторизации отклоняется', async () => {
  const res = await request('/api/export', {
    method: 'POST',
    json: { html: '<h2>Заголовок</h2><p>Текст с <strong>жирным</strong> и <em>курсивом</em>.</p><ol><li>Первый</li></ol>' },
    useAuth: false,
  });
  assert.equal(res.status, 401);
  assert.equal(res.data.error.code, 'AUTH_REQUIRED');
});

test('загрузка docx извлекает текст', async () => {
  const buffer = fs.readFileSync(path.join(FIXTURES, 'sample.docx'));
  const form = new FormData();
  form.append('file', new Blob([buffer], { type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' }), 'sample.docx');
  const res = await request('/api/documents/upload', { method: 'POST', formData: form });
  assert.equal(res.status, 200, JSON.stringify(res.data));
  assert.ok(res.data.text.includes('2024'));
  assert.ok(res.data.text.includes('Иван Петров'));
});

test('кириллическое имя docx возвращается в правильной кодировке', async () => {
  const buffer = fs.readFileSync(path.join(FIXTURES, 'sample.docx'));
  const form = new FormData();
  form.append('file', new Blob([buffer], { type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' }), 'Отчет классного руководителя.docx');
  const res = await request('/api/documents/upload', { method: 'POST', formData: form });
  assert.equal(res.status, 200, JSON.stringify(res.data));
  assert.equal(res.data.filename, 'Отчет классного руководителя.docx');
});

test('загрузка pdf на русском извлекает текст', async () => {
  const buffer = fs.readFileSync(path.join(FIXTURES, 'ru.pdf'));
  const form = new FormData();
  form.append('file', new Blob([buffer], { type: 'application/pdf' }), 'ru.pdf');
  const res = await request('/api/documents/upload', { method: 'POST', formData: form });
  assert.equal(res.status, 200, JSON.stringify(res.data));
  assert.ok(res.data.text.includes('2024'));
  assert.ok(res.data.text.includes('Иван Петров'));
});

test('загрузка pdf на английском извлекает текст', async () => {
  const buffer = fs.readFileSync(path.join(FIXTURES, 'en.pdf'));
  const form = new FormData();
  form.append('file', new Blob([buffer], { type: 'application/pdf' }), 'en.pdf');
  const res = await request('/api/documents/upload', { method: 'POST', formData: form });
  assert.equal(res.status, 200, JSON.stringify(res.data));
  assert.ok(res.data.text.includes('Hello world'));
});

test('неподдерживаемый формат отклоняется', async () => {
  const form = new FormData();
  form.append('file', new Blob([Buffer.from('просто текст')], { type: 'text/plain' }), 'notes.txt');
  const res = await request('/api/documents/upload', { method: 'POST', formData: form });
  assert.equal(res.status, 400);
  assert.equal(res.data.error.code, 'UNSUPPORTED_FORMAT');
});

test('граница размера файла: 1 MB проходит проверку размера, 1 MB + 1 байт — нет', async () => {
  const fakeMax = Buffer.alloc(1024 * 1024, 0x41);
  const formMax = new FormData();
  formMax.append('file', new Blob([fakeMax], { type: 'application/pdf' }), 'fake.pdf');
  const resMax = await request('/api/documents/upload', { method: 'POST', formData: formMax });
  assert.equal(resMax.status, 400);
  assert.equal(resMax.data.error.code, 'UNSUPPORTED_FORMAT', 'файл ровно 1 MB не должен отбрасываться по размеру');

  const fakeOver = Buffer.alloc(1024 * 1024 + 1, 0x41);
  const formOver = new FormData();
  formOver.append('file', new Blob([fakeOver], { type: 'application/pdf' }), 'fake.pdf');
  const resOver = await request('/api/documents/upload', { method: 'POST', formData: formOver });
  assert.equal(resOver.status, 413);
  assert.equal(resOver.data.error.code, 'FILE_TOO_LARGE');
});

test('доступ к истории без авторизации закрыт', async () => {
  const res = await request('/api/history', { useAuth: false });
  assert.equal(res.status, 401);
  assert.equal(res.data.error.code, 'AUTH_REQUIRED');
});

test('восстановление пароля: запрос, ссылка, смена пароля', async () => {
  const forgot = await request('/api/auth/forgot', {
    method: 'POST',
    json: { email: 'student@example.com' },
    useAuth: false,
  });
  assert.equal(forgot.status, 200);
  assert.ok(forgot.data.ok);
  assert.ok(forgot.data.devResetLink, 'без SMTP ссылка возвращается для разработки');
  const token = new URL(forgot.data.devResetLink.split('#')[1], BASE).searchParams.get('token');
  assert.ok(token);

  const unknown = await request('/api/auth/forgot', {
    method: 'POST',
    json: { email: 'nobody@example.com' },
    useAuth: false,
  });
  assert.equal(unknown.status, 200, 'нельзя узнать, есть ли такой аккаунт');
  assert.equal(unknown.data.devResetLink, undefined);

  const check = await request(`/api/auth/reset/${token}`, { useAuth: false });
  assert.equal(check.status, 200);
  assert.equal(check.data.email, 'student@example.com');

  const weak = await request('/api/auth/reset', {
    method: 'POST',
    json: { token, password: '123' },
    useAuth: false,
  });
  assert.equal(weak.status, 400);
  assert.equal(weak.data.error.code, 'WEAK_PASSWORD');

  const reset = await request('/api/auth/reset', {
    method: 'POST',
    json: { token, password: 'newpassword123' },
    useAuth: false,
  });
  assert.equal(reset.status, 200, JSON.stringify(reset.data));
  assert.equal(reset.data.user.email, 'student@example.com');
  assert.ok(cookie.startsWith('tph_sid='), 'после смены пароля выдаётся новая сессия');

  const reuse = await request('/api/auth/reset', {
    method: 'POST',
    json: { token, password: 'another12345' },
    useAuth: false,
  });
  assert.equal(reuse.status, 400);
  assert.equal(reuse.data.error.code, 'INVALID_RESET_TOKEN');

  const oldLogin = await request('/api/auth/login', {
    method: 'POST',
    json: { email: 'student@example.com', password: 'password123' },
    useAuth: false,
  });
  assert.equal(oldLogin.status, 401, 'старый пароль больше не работает');

  const newLogin = await request('/api/auth/login', {
    method: 'POST',
    json: { email: 'student@example.com', password: 'newpassword123' },
    useAuth: false,
  });
  assert.equal(newLogin.status, 200);
});

test('невалидный токен восстановления отклоняется', async () => {
  const res = await request('/api/auth/reset/nonexistent-token', { useAuth: false });
  assert.equal(res.status, 400);
  assert.equal(res.data.error.code, 'INVALID_RESET_TOKEN');
});

test('выход и повторный вход', async () => {
  const logout = await request('/api/auth/logout', { method: 'POST' });
  assert.equal(logout.status, 200);
  cookie = '';
  const denied = await request('/api/history');
  assert.equal(denied.status, 401);

  const login = await request('/api/auth/login', {
    method: 'POST',
    json: { email: 'student@example.com', password: 'newpassword123' },
  });
  assert.equal(login.status, 200);
  assert.ok(cookie.startsWith('tph_sid='));

  const wrong = await request('/api/auth/login', {
    method: 'POST',
    json: { email: 'student@example.com', password: 'wrong-password' },
    useAuth: false,
  });
  assert.equal(wrong.status, 401);
  assert.equal(wrong.data.error.code, 'INVALID_CREDENTIALS');
});

test('Secure-cookie выставляется для HTTPS-запроса', async () => {
  const res = await fetch(`${BASE}/api/auth/login`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-Forwarded-Proto': 'https',
    },
    body: JSON.stringify({ email: 'student@example.com', password: 'newpassword123' }),
  });
  assert.equal(res.status, 200);
  const setCookie = res.headers.get('set-cookie') || '';
  assert.match(setCookie, /;\s*Secure/i, `ожидался Secure в cookie: ${setCookie}`);
  assert.match(setCookie, /HttpOnly/i);
});

test('TTL 10 дней: истёкшая запись удаляется и отдаёт состояние «Истёк срок хранения»', async () => {
  const process = await request('/api/process', {
    method: 'POST',
    json: { text: 'В 2025 году запись должна истечь через десять дней.', style: 'natural' },
  });
  const id = process.data.job.id;
  assert.ok(id);

  const db = new DatabaseSync(DB_PATH);
  db.prepare('UPDATE processing_jobs SET expires_at = ? WHERE id = ?')
    .run(new Date(Date.now() - 1000).toISOString(), id);
  db.close();

  const expired = await request(`/api/history/${id}`);
  assert.equal(expired.status, 410);
  assert.equal(expired.data.error.code, 'EXPIRED');

  const again = await request(`/api/history/${id}`);
  assert.equal(again.status, 410);
});

test('заголовки безопасности: HSTS, CSP, nosniff', async () => {
  const res = await request('/api/health');
  assert.match(res.headers.get('strict-transport-security') || '', /max-age=\d+/);
  assert.ok((res.headers.get('content-security-policy') || '').includes("default-src 'self'"));
  assert.equal(res.headers.get('x-content-type-options'), 'nosniff');
  assert.equal(res.headers.get('x-frame-options'), 'DENY');
});

test('413: слишком большой JSON отдаётся как JSON без стектрейса', async () => {
  const huge = 'а'.repeat(400 * 1024);
  const res = await fetch(`${BASE}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: 'student@example.com', password: huge }),
  });
  assert.equal(res.status, 413);
  assert.match(res.headers.get('content-type') || '', /application\/json/);
  const data = await res.json();
  assert.equal(data.error.code, 'PAYLOAD_TOO_LARGE');
  const raw = JSON.stringify(data);
  assert.ok(!/stack|SyntaxError|PayloadTooLargeError/i.test(raw), 'в ответе не должно быть стектрейса');
});

test('rate limit на вход: перебор пароля блокируется 429', async () => {
  const email = 'ratelimit-login@example.com';
  for (let i = 0; i < 10; i += 1) {
    const res = await request('/api/auth/login', {
      method: 'POST',
      json: { email, password: 'wrong-password' },
      useAuth: false,
    });
    assert.equal(res.status, 401);
  }
  const blocked = await request('/api/auth/login', {
    method: 'POST',
    json: { email, password: 'wrong-password' },
    useAuth: false,
  });
  assert.equal(blocked.status, 429);
  assert.equal(blocked.data.error.code, 'RATE_LIMITED');
  assert.ok(Number(blocked.headers.get('retry-after')) > 0);
});

test('rate limit на восстановление пароля: спам запросами блокируется 429', async () => {
  const email = 'ratelimit-forgot@example.com';
  for (let i = 0; i < 3; i += 1) {
    const res = await request('/api/auth/forgot', {
      method: 'POST',
      json: { email },
      useAuth: false,
    });
    assert.equal(res.status, 200);
  }
  const blocked = await request('/api/auth/forgot', {
    method: 'POST',
    json: { email },
    useAuth: false,
  });
  assert.equal(blocked.status, 429);
  assert.equal(blocked.data.error.code, 'RATE_LIMITED');
  assert.ok(Number(blocked.headers.get('retry-after')) > 0);
});

test('метрики закрыты: без токена 401, с токеном доступны', async () => {
  const denied = await request('/api/metrics', { useAuth: false });
  assert.equal(denied.status, 401);
  assert.equal(denied.data.error.code, 'AUTH_REQUIRED');

  const wrong = await request('/api/metrics', {
    useAuth: false,
    headers: { Authorization: 'Bearer wrong-token' },
  });
  assert.equal(wrong.status, 401);

  const res = await request('/api/metrics', {
    useAuth: false,
    headers: { Authorization: 'Bearer test-metrics-token' },
  });
  assert.equal(res.status, 200);
  assert.ok(res.data.totalUsers >= 1);
  assert.ok(res.data.processSuccess > 0);
  assert.ok(res.data.successRate > 0 && res.data.successRate <= 1);
  assert.ok(res.data.avgProcessingMs >= 0);
  assert.equal(res.data.ttlDays, 10);
});

test('удаление аккаунта удаляет данные и сессию', async () => {
  const res = await request('/api/account', { method: 'DELETE' });
  assert.equal(res.status, 200);
  cookie = '';
  const me = await request('/api/auth/me');
  assert.equal(me.data.user, null);
  const login = await request('/api/auth/login', {
    method: 'POST',
    json: { email: 'student@example.com', password: 'newpassword123' },
  });
  assert.equal(login.status, 401);
});
