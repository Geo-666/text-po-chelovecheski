import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';
import JSZip from 'jszip';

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

/** Регистрирует нового пользователя, выполняет fn и возвращает прежнюю сессию. */
async function withFreshUser(email, fn) {
  const saved = cookie;
  const res = await request('/api/auth/register', {
    method: 'POST',
    json: { email, password: 'password123', consent: true },
  });
  assert.equal(res.status, 201, JSON.stringify(res.data));
  try {
    return await fn();
  } finally {
    cookie = saved;
  }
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
      // Админ для теста прав администратора (без ограничений тарифов).
      ADMIN_EMAILS: 'admin-test@example.com',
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
  assert.equal(res.data.maxTextChars, 5000);
  assert.equal(res.data.ttlDays, 10);
  assert.equal(res.data.ai.enabled, false);
  // Версия отдаётся из package.json и должна быть в формате semver.
  assert.match(res.data.version, /^\d+\.\d+\.\d+$/);
});

test('восстановление тарифа недоступно без SMTP и не выдаёт токен', async () => {
  const res = await request('/api/auth/plan-recovery/request', {
    method: 'POST', json: { email: 'recovery@example.com' }, useAuth: false,
  });
  assert.equal(res.status, 503);
  assert.equal(res.data.error.code, 'MAIL_NOT_CONFIGURED');
  assert.equal(JSON.stringify(res.data).includes('token'), false);
});

test('недействительный токен не восстанавливает тариф', async () => {
  const res = await request('/api/auth/plan-recovery/complete', {
    method: 'POST', json: { token: 'invalid', password: 'password123', consent: true }, useAuth: false,
  });
  assert.equal(res.status, 400);
  assert.equal(res.data.error.code, 'INVALID_RECOVERY_TOKEN');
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

test('бесплатный тариф: один оригинал и входной лимит 5000 знаков', async () => {
  await withFreshUser('free-new-limit@example.com', async () => {
    const long = await request('/api/process', { method: 'POST', json: { text: 'а'.repeat(5001), style: 'natural' } });
    assert.equal(long.status, 400);
    assert.equal(long.data.error.code, 'TEXT_TOO_LONG');
    assert.equal(long.data.error.limit, 5000);
    const text = 'Первый оригинал для обработки.';
    assert.equal((await request('/api/process', { method: 'POST', json: { text, style: 'natural' } })).status, 200);
    assert.equal((await request('/api/process', { method: 'POST', json: { text, style: 'simple' } })).status, 200);
    const blocked = await request('/api/process', { method: 'POST', json: { text: 'Второй оригинал для обработки.', style: 'natural' } });
    assert.equal(blocked.status, 403);
    assert.equal(blocked.data.error.code, 'FREE_LIMIT_REACHED');
  });
});

test('занятый бесплатный резерв не позволяет начать другую обработку и освобождается по истечении', async () => {
  const email = 'free-reservation@example.com';
  await withFreshUser(email, async () => {
    const db = new DatabaseSync(DB_PATH);
    try {
      db.prepare('INSERT INTO free_reservations (email, token, expires_at) VALUES (?, ?, ?)')
        .run(email, 'test-reservation', '9999-12-31T23:59:59.999Z');
      const body = { text: 'Текст для проверки резерва.', style: 'natural' };
      const busy = await request('/api/process', { method: 'POST', json: body });
      assert.equal(busy.status, 409);
      assert.equal(busy.data.error.code, 'PLAN_BUSY');
      db.prepare('UPDATE free_reservations SET expires_at = ? WHERE email = ?')
        .run('2000-01-01T00:00:00.000Z', email);
      const processed = await request('/api/process', { method: 'POST', json: body });
      assert.equal(processed.status, 200, JSON.stringify(processed.data));
      assert.equal(db.prepare('SELECT COUNT(*) AS n FROM free_reservations WHERE email = ?').get(email).n, 0);
    } finally {
      db.close();
    }
  });
});

test('ошибка сохранения бесплатной обработки не расходует квоту', async () => {
  await withFreshUser('free-rollback@example.com', async () => {
    const db = new DatabaseSync(DB_PATH);
    try {
      db.exec("CREATE TRIGGER test_fail_save BEFORE INSERT ON processing_jobs BEGIN SELECT RAISE(FAIL, 'test failure'); END");
      const failed = await request('/api/process', {
        method: 'POST', json: { text: 'Текст с ошибкой сохранения.', style: 'natural' },
      });
      assert.notEqual(failed.status, 200);
      db.exec('DROP TRIGGER test_fail_save');
      const result = await request('/api/process', {
        method: 'POST', json: { text: 'Другой текст после ошибки.', style: 'natural' },
      });
      assert.equal(result.status, 200, JSON.stringify(result.data));
      assert.equal(result.data.originals, 1);
    } finally {
      db.exec('DROP TRIGGER IF EXISTS test_fail_save');
      db.close();
    }
  });
});

test('лимит одного оригинала, повторные стили и повторная регистрация', async () => {
  // Тест выполняется на отдельном аккаунте, не ломая cookie основной сессии.
  const saved = cookie;
  try {
    const email = 'free-limit@example.com';
    const reg = await request('/api/auth/register', {
      method: 'POST',
      json: { email, password: 'password123', consent: true },
    });
    assert.equal(reg.status, 201, JSON.stringify(reg.data));

    const originals = ['В 2024 году Иван Петров написал 1 работу.'];
    const firstJobs = [];
    for (let i = 0; i < 1; i += 1) {
      const res = await request('/api/process', { method: 'POST', json: { text: originals[i], style: 'natural' } });
      assert.equal(res.status, 200, `генерация ${i + 1}: ${JSON.stringify(res.data)}`);
      firstJobs.push(res.data.job);
    }
    // Тот же оригинал в другом стиле — бесплатно, лимит не расходуется.
    const otherStyle = await request('/api/process', { method: 'POST', json: { text: originals[0], style: 'simple' } });
    assert.equal(otherStyle.status, 200, JSON.stringify(otherStyle.data));
    assert.notEqual(otherStyle.data.job.id, firstJobs[0].id);
    assert.equal(otherStyle.data.originals, 1);
    // Повторная обработка уже выбранного стиля возвращает сохранённую запись.
    const repeated = await request('/api/process', { method: 'POST', json: { text: originals[0], style: 'natural' } });
    assert.equal(repeated.status, 200, JSON.stringify(repeated.data));
    assert.equal(repeated.data.job.id, firstJobs[0].id);

    // Второй новый оригинал отклоняется с сообщением о платной версии.
    const blocked = await request('/api/process', { method: 'POST', json: { text: 'В 2024 году Иван Петров написал 6 работ.', style: 'natural' } });
    assert.equal(blocked.status, 403);
    assert.equal(blocked.data.error.code, 'FREE_LIMIT_REACHED');
    assert.equal(blocked.data.error.message, 'Рекомендуем приобрести платную версию.');

    // Счётчик живёт дольше аккаунта: удаляем аккаунт и пытаемся зарегистрироваться снова.
    const deleted = await request('/api/account', { method: 'DELETE' });
    assert.equal(deleted.status, 200);
    cookie = '';
    const again = await request('/api/auth/register', {
      method: 'POST',
      json: { email, password: 'password123', consent: true },
    });
    assert.equal(again.status, 403);
    assert.equal(again.data.error.code, 'FREE_LIMIT_REACHED');
    assert.equal(again.data.error.message, 'Рекомендуем приобрести платную версию.');

    // Счётчик по email хранится в базе и продлевается при генерации.
    const db = new DatabaseSync(DB_PATH, { readOnly: true });
    try {
      const row = db.prepare('SELECT generations, expires_at FROM email_usage WHERE email = ?').get(email);
      assert.ok(row, 'запись email_usage не найдена');
      assert.equal(row.generations, 1);
      assert.ok(row.expires_at, 'expires_at заполнен');
      assert.ok(row.expires_at > new Date().toISOString(), 'срок хранения должен быть в будущем');
      const originalsCount = db.prepare('SELECT COUNT(*) AS c FROM email_originals WHERE email = ?').get(email).c;
      assert.equal(originalsCount, 1, 'должен храниться один уникальный оригинал');
    } finally {
      db.close();
    }
  } finally {
    cookie = saved;
  }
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

test('пустой текст и превышение лимита 5 000 знаков отклоняются', async () => {
  await withFreshUser('free-length@example.com', async () => {
    const empty = await request('/api/process', { method: 'POST', json: { text: '   ', style: 'natural' } });
    assert.equal(empty.status, 400);
    assert.equal(empty.data.error.code, 'EMPTY_TEXT');

    const tooLong = await request('/api/process', { method: 'POST', json: { text: makeText(5001), style: 'natural' } });
    assert.equal(tooLong.status, 400);
    assert.equal(tooLong.data.error.code, 'TEXT_TOO_LONG');
    assert.equal(tooLong.data.error.length, 5001);
    assert.equal(tooLong.data.error.limit, 5000);

    const exact = await request('/api/process', { method: 'POST', json: { text: makeText(5000), style: 'natural' } });
    assert.equal(exact.status, 200, JSON.stringify(exact.data));
    assert.equal(exact.data.saved, true);
    assert.ok(exact.data.job.id);
  });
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
  // Для каждого языка — новый аккаунт: лимит бесплатной версии считается по email.
  const users = [
    ['en', 'In 2024 Ivan Petrov received 95 points, however these figures are important.'],
    ['fr', 'En 2024, Ivan Petrov a reçu 95 points, cependant ces chiffres sont importants.'],
    ['es', 'En 2024, Ivan Petrov recibió 95 puntos, sin embargo estas cifras son importantes.'],
    ['pt', 'Em 2024, Ivan Petrov recebeu 95 pontos, no entanto estes números são importantes.'],
  ];
  for (const [lang, text] of users) {
    await withFreshUser(`${lang}-lang@example.com`, async () => {
      const res = await request('/api/process', { method: 'POST', json: { text, style: 'natural' } });
      assert.equal(res.status, 200, `${text}: ${JSON.stringify(res.data)}`);
      assert.ok(res.data.job.resultText.includes('2024'));
      assert.ok(res.data.job.resultText.includes('95'));
      assert.ok(res.data.job.resultText.includes('Petrov'));
    });
  }
});

test('обработка работает во всех четырёх стилях и сохраняет факты', async () => {
  // Для каждого стиля — новый аккаунт: лимит бесплатной версии считается по email.
  const styles = ['natural', 'simple', 'warm', 'business'];
  const text = 'В настоящее время Иван Петров в 2024 году получил 95 баллов, однако данные показатели являются важными.';
  for (const [i, style] of styles.entries()) {
    await withFreshUser(`styles-${i}@example.com`, async () => {
      const res = await request('/api/process', { method: 'POST', json: { text, style } });
      assert.equal(res.status, 200, `${style}: ${JSON.stringify(res.data)}`);
      assert.equal(res.data.job.style, style);
      assert.equal(res.data.job.factsVerified, true, `${style}: ${JSON.stringify(res.data.job.discrepancies)}`);
      assert.ok(res.data.job.resultText.includes('2024'));
      assert.ok(res.data.job.resultText.includes('95'));
      assert.ok(res.data.job.resultText.includes('Иван'));
      assert.ok(res.data.job.id);
    });
  }
});

test('usage_log фиксирует кто, когда и сколько токенов потрачено', async () => {
  // Новый аккаунт: лимит бесплатной версии считается по email.
  await withFreshUser('usage-log@example.com', async () => {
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
      assert.equal(rows[0].user_email, 'usage-log@example.com');
      assert.equal(rows[0].style, 'natural');
      assert.equal(rows[0].engine, 'rules');
      assert.equal(rows[0].tokens_total, 0);
      assert.ok(rows[0].created_at);
    } finally {
      db.close();
    }
  });
});

test('история содержит сохранённые обработки', async () => {
  // Новый аккаунт: лимит бесплатной версии считается по email,
  // поэтому истории student@example.com больше нет — создаём свою.
  await withFreshUser('history-content@example.com', async () => {
    for (const style of ['natural', 'simple', 'warm', 'business']) {
      const process = await request('/api/process', {
        method: 'POST',
        json: { text: 'В 2024 году Иван Петров написал 1 работу.', style },
      });
      assert.equal(process.status, 200, JSON.stringify(process.data));
    }
    const res = await request('/api/history');
    assert.equal(res.status, 200);
    assert.ok(res.data.total >= 4, `total=${res.data.total}`);
    const item = res.data.items[0];
    assert.ok(item.id);
    assert.ok(item.styleLabel);
    assert.ok(item.snippet);
    assert.equal(item.status, 'done');
  });
});

test('деталь истории, редактирование и пересчёт фактов', async () => {
  // Новый аккаунт: лимит бесплатной версии считается по email.
  await withFreshUser('history-detail@example.com', async () => {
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

test('отметка в DOCX определяется действующим тарифом на сервере', async () => {
  await withFreshUser('watermark@example.test', async () => {
    // многостраничный текст: отметка должна приходиться на весь документ целиком
    const longText = Array.from({ length: 18 }, (_, i) =>
      `Абзац номер ${i + 1}. ${'Рассмотрим влияние выбранного подхода на результат работы группы и на итоговую оценку качества подготовки материала. '.repeat(2)}`
    ).join(' ');
    assert.ok(Array.from(longText).length < 5000, 'текст должен укладываться в бесплатный лимит');
    const processed = await request('/api/process', {
      method: 'POST', json: { text: longText, style: 'natural', engine: 'rules' },
    });
    assert.equal(processed.status, 200);
    const history = await request('/api/history?limit=1');
    const id = history.data.items[0].id;
    async function checkExports(expected) {
      for (const result of [
        await request(`/api/history/${id}/export`),
        await request('/api/export', { method: 'POST', json: { html: '<p>Тест</p>', watermark: false } }),
      ]) {
        assert.equal(result.status, 200);
        const zip = await JSZip.loadAsync(result.data);
        const footer = await zip.file('word/footer1.xml').async('string');
        assert.equal(footer.includes('Text-Forme · бесплатная версия'), expected);
        assert.match(footer, /PAGE/);
        const document = await zip.file('word/document.xml').async('string');
        assert.match(document, /footerReference/);
        // единственная секция с default-колонтитулом: отметка выводится на каждой странице
        assert.equal((document.match(/<w:sectPr[ >]/g) || []).length, 1);
        assert.equal((document.match(/<w:footerReference/g) || []).length, 1);
        assert.match(document, /<w:footerReference w:type="default"/);
      }
    }
    await checkExports(true);
    const me = await request('/api/auth/me');
    const db = new DatabaseSync(DB_PATH);
    try {
      const now = new Date();
      db.prepare('INSERT INTO paid_plans (user_id, email, plan, created_at, expires_at) VALUES (?, ?, ?, ?, ?)')
        .run(me.data.user.id, 'watermark@example.test', 'single', now.toISOString(), new Date(now.getTime() + 86400000).toISOString());
    } finally { db.close(); }
    await checkExports(false);
  });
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

test('предпросмотр приводит текст к академическому оформлению', async () => {
  const res = await request('/api/preview', {
    method: 'POST',
    json: { html: '<h2>Заголовок</h2><p>Текст с <strong>жирным</strong>.</p><ul><li>Пункт</li></ul><script>alert(1)</script>' },
    useAuth: false,
  });
  assert.equal(res.status, 200, JSON.stringify(res.data));
  assert.ok(res.data.html.includes('class="acad-page"'));
  assert.ok(res.data.html.includes('<h2 class="acad-heading">Заголовок</h2>'));
  assert.ok(res.data.html.includes('<strong>жирным</strong>'));
  assert.ok(res.data.html.includes('<li class="acad-li">Пункт</li>'));
  assert.ok(!res.data.html.includes('script'));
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

test('размер файла не ограничен: файл больше 1 MB не отбрасывается по размеру', async () => {
  const fakeBig = Buffer.alloc(1024 * 1024 + 1, 0x41);
  const formBig = new FormData();
  formBig.append('file', new Blob([fakeBig], { type: 'application/pdf' }), 'fake.pdf');
  const resBig = await request('/api/documents/upload', { method: 'POST', formData: formBig });
  assert.equal(resBig.status, 400);
  assert.equal(resBig.data.error.code, 'UNSUPPORTED_FORMAT', 'файл больше 1 MB не должен отбрасываться по размеру');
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
  // Новый аккаунт: лимит бесплатной версии считается по email.
  await withFreshUser('ttl-expire@example.com', async () => {
    const process = await request('/api/process', {
      method: 'POST',
      json: { text: 'В 2025 году запись должна истечь через десять дней.', style: 'natural' },
    });
    const id = process.data.job?.id;
    assert.ok(id, JSON.stringify(process.data));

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
  // Новый аккаунт: лимит бесплатной версии считается по email.
  await withFreshUser('delete-account@example.com', async () => {
    const res = await request('/api/account', { method: 'DELETE' });
    assert.equal(res.status, 200);
    cookie = '';
    const me = await request('/api/auth/me');
    assert.equal(me.data.user, null);
    const login = await request('/api/auth/login', {
      method: 'POST',
      json: { email: 'delete-account@example.com', password: 'password123' },
    });
    assert.equal(login.status, 401);
  });
});

test('страница оплаты: тарифы, оферта, согласие и дисклеймеры на месте', async () => {
  const res = await request('/pricing.html', { useAuth: false });
  assert.equal(res.status, 200);
  const html = res.data.toString('utf8');
  // Тарифы: квоты текстов вместо безлимита, цена за текст убывает с объёмом.
  assert.ok(html.includes('1 290 ₽'), 'тариф «Разовый»');
  assert.ok(html.includes('4 990 ₽'), 'тариф «Сессия»');
  assert.ok(html.includes('8 990 ₽'), 'тариф «Семестр»');
  assert.ok(html.includes('11 990 ₽'), 'тариф «Полгода»');
  assert.ok(html.includes('1 текст — обработайте в любом из четырёх стилей'), 'явная формулировка квоты');
  assert.ok(html.includes('899 ₽ за текст'));
  assert.ok(html.includes('799 ₽ за текст'));
  assert.ok(html.includes('data-plan="single"'));
  assert.ok(html.includes('data-plan="session"'));
  assert.ok(html.includes('data-plan="term"'));
  assert.ok(html.includes('data-plan="halfyear"'));
  assert.ok(!/без лимит/i.test(html), 'нет обещаний безлимита');
  assert.ok(!/приоритет/i.test(html), 'нет обещания приоритетной обработки');
  assert.ok(!/<s class="anchor__old">/.test(html), 'нет зачёркнутой цены несуществующего пакета');
  assert.ok(!html.includes('8 из 10'), 'нет неподтверждённого заявления о популярности');
  assert.ok(html.includes('Популярный выбор'));
  // Отличия платных от бесплатного и условия бесплатного тарифа.
  assert.ok(html.includes('Без водяного знака в DOCX'));
  assert.ok(html.includes('До 50 000 знаков на вход'));
  assert.ok(!html.includes('45 листов'));
  assert.ok(html.includes('Бесплатно — попробовать'));
  assert.ok(html.includes('1 текст до 5 000 знаков'));
  assert.ok(html.includes('DOCX с водяным знаком'));
  // Оплата оформляется заявкой, без обещания мгновенного доступа.
  assert.ok(html.includes('Отправить заявку'));
  assert.ok(!html.includes('сразу после оплаты'), 'нет обещания доступа сразу после оплаты');
  assert.ok(!html.includes('в момент оплаты'), 'нет обещания чека в момент оплаты');
  // Обязательные юридические элементы.
  assert.ok(html.includes('href="/offer.html"'), 'ссылка на оферту');
  assert.ok(html.includes('Порядок и сроки возврата'), 'ссылка на порядок возврата');
  assert.ok(html.includes('Продавец (исполнитель)'), 'сведения о продавце в блоке оплаты');
  assert.ok(html.includes('Нажимая кнопку, вы принимаете условия'));
  assert.ok(html.includes('id="pay-consent"'), 'отдельный чекбокс согласия');
  assert.ok(html.includes('href="/consent.html"'), 'ссылка на текст согласия');
  assert.ok(html.includes('href="/privacy.html"'), 'ссылка на политику');
  assert.ok(html.includes('Отправляя данные, вы подтверждаете ознакомление с'));
  assert.ok(html.includes('Сервис предназначен для лиц старше 18 лет'));
  assert.ok(html.includes('Сервис помогает создать черновик и оформить текст. Итоговую работу дорабатывайте и проверяйте самостоятельно'));
  assert.ok(html.includes('Ваши тексты и загруженные файлы не публикуются и не передаются третьим лицам'));
  assert.ok(html.includes('ИНН:') && html.includes('ОГРНИП:') && html.includes('Реквизиты исполнителя'));
  // Кнопка «Отправить заявку» неактивна до согласия, ошибка показана рядом.
  assert.match(html, /id="pay-submit"[^>]*disabled/);
  assert.ok(html.includes('Отметьте согласие на обработку персональных данных'));
  // Данные карты на странице не запрашиваются.
  assert.ok(!/name="(card|pan|cvv|cvc)"/i.test(html));
});

test('удаление аккаунта отвязывает тариф до возможного повторного использования идентификатора', async () => {
  const email = 'paid-deleted@example.com';
  await withFreshUser(email, async () => {
    const me = await request('/api/auth/me');
    const id = me.data.user.id;
    const connection = new DatabaseSync(DB_PATH);
    try {
      const now = new Date();
      connection.prepare('INSERT INTO paid_plans (user_id, email, plan, created_at, expires_at) VALUES (?, ?, ?, ?, ?)')
        .run(id, email, 'single', now.toISOString(), new Date(now.getTime() + 30 * 86400000).toISOString());
      assert.equal((await request('/api/account', { method: 'DELETE' })).status, 200);
      assert.notEqual(connection.prepare('SELECT user_id FROM paid_plans WHERE email = ?').get(email).user_id, id);
      const again = await request('/api/auth/register', {
        method: 'POST', json: { email, password: 'password123', consent: true },
      });
      assert.equal(again.status, 201);
      const attempt = await request('/api/process', { method: 'POST', json: { text: makeText(5001), style: 'natural' } });
      assert.equal(attempt.status, 400);
      assert.equal(attempt.data.error.code, 'TEXT_TOO_LONG');
    } finally {
      connection.close();
    }
  });
});

test('профиль сообщает состояние тарифа: бесплатный и платный', async () => {
  await withFreshUser('profile-stats@example.com', async () => {
    // до обработок: бесплатный тариф, счётчик нулевой, срок ещё не назначен
    const before = await request('/api/auth/me');
    assert.equal(before.status, 200);
    assert.equal(before.data.stats.plan, null);
    assert.equal(before.data.stats.free.generations, 0);
    assert.equal(before.data.stats.free.limit, 1);
    assert.equal(before.data.stats.free.expiresAt, null);
    assert.equal(before.data.stats.maxTextChars, 5000);

    // после обработки: счётчик увеличен, появился срок бесплатного доступа
    const processed = await request('/api/process', {
      method: 'POST', json: { text: 'Первый оригинал для профиля.', style: 'natural' },
    });
    assert.equal(processed.status, 200);
    const after = await request('/api/auth/me');
    assert.equal(after.data.stats.free.generations, 1);
    assert.ok(after.data.stats.free.expiresAt, 'у бесплатного доступа должен быть срок');
    assert.ok(new Date(after.data.stats.free.expiresAt).getTime() > Date.now(), 'срок бесплатного доступа в будущем');

    // платный тариф: карточка тарифа с названием, сроком и лимитом
    const connection = new DatabaseSync(DB_PATH);
    try {
      const now = new Date();
      connection.prepare('INSERT INTO paid_plans (user_id, email, plan, created_at, expires_at) VALUES (?, ?, ?, ?, ?)')
        .run(after.data.user.id, 'profile-stats@example.com', 'session', now.toISOString(), new Date(now.getTime() + 30 * 86400000).toISOString());
    } finally {
      connection.close();
    }
    const paid = await request('/api/auth/me');
    assert.equal(paid.data.stats.plan.name, 'Сессия');
    assert.equal(paid.data.stats.plan.texts, 5);
    assert.ok(paid.data.stats.plan.expiresAt);
    assert.equal(paid.data.stats.free, null);
    assert.equal(paid.data.stats.maxTextChars, 50000);
    assert.equal(paid.data.stats.originals, 0);
  });
});

test('администратор не ограничен тарифом: несколько оригиналов без списания квоты', async () => {
  await withFreshUser('admin-test@example.com', async () => {
    const me = await request('/api/auth/me');
    assert.equal(me.data.stats.plan.name, 'Администратор');
    assert.equal(me.data.stats.plan.texts, null);
    assert.equal(me.data.stats.free, null);
    assert.equal(me.data.stats.maxTextChars, 50000);

    // Больше бесплатной квоты (1 оригинал): обрабатываем три разных оригинала.
    for (let i = 1; i <= 3; i += 1) {
      const res = await request('/api/process', {
        method: 'POST', json: { text: `Оригинал номер ${i} для администратора.`, style: 'natural' },
      });
      assert.equal(res.status, 200, JSON.stringify(res.data));
    }
    // Счётчик бесплатной версии не растёт, квота не расходуется.
    const after = await request('/api/auth/me');
    assert.equal(after.data.stats.originals, 0);
    assert.equal(after.data.stats.plan.name, 'Администратор');
  });
});

test('платный тариф учитывает один оригинал и повторные стили', async () => {
  await withFreshUser('paid-test@example.com', async () => {
    const me = await request('/api/auth/me');
    const connection = new DatabaseSync(DB_PATH);
    try {
      const now = new Date();
      connection.prepare('INSERT INTO paid_plans (user_id, email, plan, created_at, expires_at) VALUES (?, ?, ?, ?, ?)')
        .run(me.data.user.id, 'paid-test@example.com', 'single', now.toISOString(), new Date(now.getTime() + 30 * 86400000).toISOString());
    } finally {
      connection.close();
    }
    const { Document, Packer, Paragraph } = await import('docx');
    const longText = makeText(12000);
    const doc = new Document({ sections: [{ children: [new Paragraph(longText)] }] });
    const form = new FormData();
    form.append('file', new Blob([await Packer.toBuffer(doc)]), 'long.docx');
    const upload = await request('/api/documents/upload', { method: 'POST', formData: form });
    assert.equal(upload.status, 200, JSON.stringify(upload.data));
    assert.equal(upload.data.chars, 12000);
    const text = 'Студенты подготовили научную работу.';
    const first = await request('/api/process', { method: 'POST', json: { text, style: 'natural' } });
    assert.equal(first.status, 200);
    assert.equal(first.data.originals, 1);
    const paidMe = await request('/api/auth/me');
    assert.equal(paidMe.data.stats.originals, 1);
    assert.equal(paidMe.data.stats.maxTextChars, 50000);
    const second = await request('/api/process', { method: 'POST', json: { text, style: 'simple' } });
    assert.equal(second.status, 200);
    const again = await request('/api/process', { method: 'POST', json: { text, style: 'natural' } });
    assert.equal(again.data.job.id, first.data.job.id);
    const rejected = await request('/api/process', { method: 'POST', json: { text: 'Другой научный текст.', style: 'natural' } });
    assert.equal(rejected.status, 403);
    assert.equal(rejected.data.error.code, 'PLAN_LIMIT_REACHED');
    const oversized = await request('/api/process', { method: 'POST', json: { text: 'а'.repeat(50001), style: 'natural' } });
    assert.equal(oversized.status, 400);
    assert.equal(oversized.data.error.code, 'TEXT_TOO_LONG');
    assert.equal(oversized.data.error.limit, 50000);
  });
});

test('платный тариф принимает текст из 50 000 знаков', async () => {
  await withFreshUser('paid-long@example.com', async () => {
    const me = await request('/api/auth/me');
    const connection = new DatabaseSync(DB_PATH);
    try {
      const now = new Date();
      connection.prepare('INSERT INTO paid_plans (user_id, email, plan, created_at, expires_at) VALUES (?, ?, ?, ?, ?)')
        .run(me.data.user.id, 'paid-long@example.com', 'single', now.toISOString(), new Date(now.getTime() + 30 * 86400000).toISOString());
    } finally {
      connection.close();
    }
    const text = 'А'.repeat(50000);
    const { Document, Packer, Paragraph, TextRun } = await import('docx');
    const doc = new Document({ sections: [{ children: [new Paragraph({ children: [new TextRun(text)] })] }] });
    const form = new FormData();
    form.append('file', new Blob([await Packer.toBuffer(doc)]), 'long.docx');
    const upload = await request('/api/documents/upload', { method: 'POST', formData: form });
    assert.equal(upload.status, 200, JSON.stringify(upload.data));
    assert.equal(upload.data.chars, 50000);
    const result = await request('/api/process', { method: 'POST', json: { text, style: 'natural', engine: 'rules' } });
    assert.equal(result.status, 200, JSON.stringify(result.data?.error));
    assert.equal(result.data.job.originalText.length, 50000);
    const html = `<p>${text}</p>`;
    const saved = await request(`/api/history/${result.data.job.id}`, { method: 'PUT', json: { resultHtml: html } });
    assert.equal(saved.status, 200, JSON.stringify(saved.data?.error));
    for (const exported of [
      await request(`/api/history/${result.data.job.id}/export`),
      await request('/api/export', { method: 'POST', json: { html } }),
    ]) {
      assert.equal(exported.status, 200, JSON.stringify(exported.data?.error));
      const zip = await JSZip.loadAsync(exported.data);
      const document = await zip.file('word/document.xml').async('string');
      assert.ok(document.includes(text));
    }
  });
});

test('платный тариф принимает 50 000 знаков в экранированном JSON', async () => {
  await withFreshUser('paid-escaped@example.com', async () => {
    const me = await request('/api/auth/me');
    const db = new DatabaseSync(DB_PATH);
    try {
      const now = Date.now();
      db.prepare('INSERT INTO paid_plans (user_id, email, plan, created_at, expires_at) VALUES (?, ?, ?, ?, ?)')
        .run(me.data.user.id, 'paid-escaped@example.com', 'single', new Date(now).toISOString(), new Date(now + 86400000).toISOString());
    } finally {
      db.close();
    }
    const body = '{"text":"А' + '\\ud83d\\ude00'.repeat(49999) + '","style":"natural","engine":"rules"}';
    const response = await fetch(`${BASE}/api/process`, {
      method: 'POST', headers: { Cookie: cookie, 'Content-Type': 'application/json' }, body,
    });
    assert.equal(response.status, 200);
    const data = await response.json();
    assert.equal(Array.from(data.job.originalText).length, 50000);
  });
});

test('юридические документы: оферта, согласие и политика открываются отдельными страницами', async () => {
  const offer = await request('/offer.html', { useAuth: false });
  assert.equal(offer.status, 200);
  const offerHtml = offer.data.toString('utf8');
  assert.ok(offerHtml.includes('Публичная оферта'));
  assert.ok(offerHtml.includes('Предмет договора'));
  assert.ok(offerHtml.includes('Цена и порядок оплаты'));
  assert.ok(offerHtml.includes('Момент начала и окончания доступа'));
  assert.ok(offerHtml.includes('Порядок возврата'));
  assert.ok(offerHtml.includes('Порядок разрешения споров'));
  assert.ok(offerHtml.includes('ИНН:') && offerHtml.includes('ОГРНИП:'));

  const consent = await request('/consent.html', { useAuth: false });
  assert.equal(consent.status, 200);
  const consentHtml = consent.data.toString('utf8');
  assert.ok(consentHtml.includes('Согласие на обработку персональных данных'));
  assert.ok(consentHtml.includes('отдельным документом'));

  const privacy = await request('/privacy.html', { useAuth: false });
  assert.equal(privacy.status, 200);
  assert.ok(privacy.data.toString('utf8').includes('Политика конфиденциальности'));
});
