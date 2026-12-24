import test from 'node:test';
import assert from 'node:assert/strict';
import net from 'node:net';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { grantPlan } from '../server/plan-accounting.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

test('восстановление через письмо сохраняет срок и использованную квоту', { timeout: 20000 }, async () => {
  const messages = [];
  const sockets = new Set();
  let rejectMail = false;
  const smtp = net.createServer(socket => {
    sockets.add(socket);
    socket.on('close', () => sockets.delete(socket));
    socket.setEncoding('utf8');
    socket.write('220 localhost ESMTP\r\n');
    let buffer = '';
    let data = false;
    let message = '';
    let recipient = '';
    socket.on('data', chunk => {
      buffer += chunk;
      let end;
      while ((end = buffer.indexOf('\r\n')) !== -1) {
        const line = buffer.slice(0, end);
        buffer = buffer.slice(end + 2);
        if (data) {
          if (line === '.') {
            messages.push({ recipient, message });
            data = false;
            socket.write('250 queued\r\n');
          } else message += `${line}\n`;
        } else if (/^EHLO|^HELO/i.test(line)) socket.write('250 localhost\r\n');
        else if (/^MAIL FROM:/i.test(line)) socket.write('250 ok\r\n');
        else if (/^RCPT TO:/i.test(line)) { recipient = line; socket.write(rejectMail ? '550 rejected\r\n' : '250 ok\r\n'); }
        else if (/^DATA$/i.test(line)) { data = true; message = ''; socket.write('354 go\r\n'); }
        else if (/^QUIT$/i.test(line)) socket.end('221 bye\r\n');
        else socket.write('250 ok\r\n');
      }
    });
  });
  smtp.listen(0, '127.0.0.1');
  await once(smtp, 'listening');
  const smtpPort = smtp.address().port;
  const portServer = net.createServer();
  portServer.listen(0, '127.0.0.1');
  await once(portServer, 'listening');
  const port = portServer.address().port;
  await new Promise(resolve => portServer.close(resolve));
  const base = `http://127.0.0.1:${port}`;
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tph-recovery-'));
  const dbPath = path.join(dir, 'test.db');
  const child = spawn(process.execPath, ['server/index.js'], {
    cwd: ROOT,
    env: { ...process.env, PORT: String(port), DATA_DIR: dir, DB_PATH: dbPath,
      APP_BASE_URL: base, SMTP_HOST: '127.0.0.1', SMTP_PORT: String(smtpPort), SMTP_SECURE: '0',
      SMTP_USER: '', SMTP_PASS: '', SMTP_FROM: 'noreply@example.com', GIGACHAT_DISABLED: '1', VK_BOT_ENABLED: '0' },
    stdio: ['ignore', 'ignore', 'pipe'],
  });
  let stderr = '';
  child.stderr.on('data', chunk => { stderr += chunk; });
  const request = async (url, body, cookie) => {
    const response = await fetch(base + url, { method: 'POST', headers: { 'Content-Type': 'application/json', ...(cookie ? { Cookie: cookie } : {}) }, body: JSON.stringify(body) });
    return { status: response.status, data: await response.json(), cookie: response.headers.get('set-cookie')?.split(';')[0] };
  };
  try {
    let ready = false;
    for (let i = 0; i < 100; i++) {
      try { if ((await fetch(`${base}/api/health`)).ok) { ready = true; break; } } catch { /* запуск */ }
      await new Promise(resolve => setTimeout(resolve, 50));
    }
    assert.ok(ready, stderr);
    const email = 'owner@example.test';
    const registered = await request('/api/auth/register', { email, password: 'password123', consent: true });
    assert.equal(registered.status, 201);
    const db = new DatabaseSync(dbPath);
    let expiresAt;
    try {
      grantPlan(db, { userId: registered.data.user.id, email, plan: 'single' });
      expiresAt = db.prepare('SELECT expires_at FROM paid_plans WHERE email = ?').get(email).expires_at;
    } finally { db.close(); }
    const processed = await request('/api/process', { text: 'Первый оригинал для теста.', style: 'natural', engine: 'rules' }, registered.cookie);
    assert.equal(processed.status, 200);
    const deleted = await fetch(`${base}/api/account`, { method: 'DELETE', headers: { Cookie: registered.cookie } });
    assert.equal(deleted.status, 200);
    const unknown = await request('/api/auth/plan-recovery/request', { email: 'unknown@example.test' });
    assert.equal(unknown.status, 200);
    assert.equal(messages.length, 0);
    rejectMail = true;
    const rejected = await request('/api/auth/plan-recovery/request', { email });
    assert.equal(rejected.status, unknown.status);
    assert.deepEqual(rejected.data, unknown.data);
    const rejectedDb = new DatabaseSync(dbPath);
    try { assert.equal(rejectedDb.prepare('SELECT COUNT(*) AS n FROM plan_recovery_tokens').get().n, 0); }
    finally { rejectedDb.close(); }
    rejectMail = false;
    const sent = await request('/api/auth/plan-recovery/request', { email });
    assert.equal(sent.status, 200);
    assert.equal(messages.length, 1);
    assert.match(messages[0].recipient, /owner@example\.test/i);
    const raw = messages[0].message;
    const [headers, ...parts] = raw.split('\n\n');
    const body = parts.join('\n\n');
    const decoded = /content-transfer-encoding:\s*base64/i.test(headers)
      ? Buffer.from(body.replace(/\s/g, ''), 'base64').toString('utf8')
      : body.replace(/=\n/g, '').replace(/=3D/gi, '=');
    const match = decoded.match(/token=([a-f0-9]{64})/);
    assert.ok(match, 'В письме нет ссылки подтверждения');
    assert.equal(JSON.stringify(sent.data).includes(match[1]), false);
    const restored = await request('/api/auth/plan-recovery/complete', { token: match[1], password: 'newpassword123', consent: true });
    assert.equal(restored.status, 200, JSON.stringify(restored.data));
    const me = await fetch(`${base}/api/auth/me`, { headers: { Cookie: restored.cookie } }).then(r => r.json());
    assert.equal(me.stats.originals, 1);
    assert.equal(me.stats.maxTextChars, 50000);
    const retry = await request('/api/auth/plan-recovery/complete', { token: match[1], password: 'newpassword123', consent: true });
    assert.equal(retry.status, 400);
    assert.equal(retry.data.error.code, 'INVALID_RECOVERY_TOKEN');
    const other = await request('/api/process', { text: 'Второй оригинал для теста.', style: 'natural', engine: 'rules' }, restored.cookie);
    assert.equal(other.status, 403);
    assert.equal(other.data.error.code, 'PLAN_LIMIT_REACHED');
    const check = new DatabaseSync(dbPath);
    try { assert.equal(check.prepare('SELECT expires_at FROM paid_plans WHERE email = ?').get(email).expires_at, expiresAt); }
    finally { check.close(); }

    const secondEmail = 'existing@example.test';
    const firstAccount = await request('/api/auth/register', { email: secondEmail, password: 'password123', consent: true });
    assert.equal(firstAccount.status, 201);
    const secondDb = new DatabaseSync(dbPath);
    try { grantPlan(secondDb, { userId: firstAccount.data.user.id, email: secondEmail, plan: 'single' }); }
    finally { secondDb.close(); }
    const deleteSecond = await fetch(`${base}/api/account`, { method: 'DELETE', headers: { Cookie: firstAccount.cookie } });
    assert.equal(deleteSecond.status, 200);
    const existing = await request('/api/auth/register', { email: secondEmail, password: 'oldpassword123', consent: true });
    assert.equal(existing.status, 201);
    const before = await fetch(`${base}/api/auth/me`, { headers: { Cookie: existing.cookie } }).then(r => r.json());
    assert.equal(before.stats.maxTextChars, 5000);
    const secondSent = await request('/api/auth/plan-recovery/request', { email: secondEmail });
    assert.equal(secondSent.status, 200);
    assert.equal(messages.length, 2);
    const [secondHeaders, ...secondParts] = messages[1].message.split('\n\n');
    const secondBody = secondParts.join('\n\n');
    const secondDecoded = /content-transfer-encoding:\s*base64/i.test(secondHeaders)
      ? Buffer.from(secondBody.replace(/\s/g, ''), 'base64').toString('utf8')
      : secondBody.replace(/=\n/g, '').replace(/=3D/gi, '=');
    const secondToken = secondDecoded.match(/token=([a-f0-9]{64})/);
    assert.ok(secondToken);
    const secondRestored = await request('/api/auth/plan-recovery/complete', { token: secondToken[1], password: 'newpassword123', consent: true });
    assert.equal(secondRestored.status, 200);
    assert.equal(secondRestored.data.user.id, existing.data.user.id);
    const invalidated = await fetch(`${base}/api/auth/me`, { headers: { Cookie: existing.cookie } }).then(r => r.json());
    assert.equal(invalidated.user, null);
    const newSession = await fetch(`${base}/api/auth/me`, { headers: { Cookie: secondRestored.cookie } }).then(r => r.json());
    assert.equal(newSession.stats.maxTextChars, 50000);
    const oldLogin = await request('/api/auth/login', { email: secondEmail, password: 'oldpassword123' });
    assert.equal(oldLogin.status, 401);
    const newLogin = await request('/api/auth/login', { email: secondEmail, password: 'newpassword123' });
    assert.equal(newLogin.status, 200);
  } finally {
    child.kill();
    if (child.exitCode === null && child.signalCode === null) await once(child, 'exit');
    for (const socket of sockets) socket.destroy();
    await new Promise(resolve => smtp.close(resolve));
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
