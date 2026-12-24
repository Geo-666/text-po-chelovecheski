import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { initPlanAccounting } from '../server/plan-accounting.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

function run(...args) {
  return spawnSync(process.execPath, ['server/plan-grant-cli.js', ...args], { cwd: root, encoding: 'utf8' });
}

test('команда выдаёт тариф только существующему пользователю и не перезаписывает действующий', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tph-grant-test-'));
  const filename = path.join(dir, 'test.db');
  const db = new DatabaseSync(filename);
  try {
    db.exec("CREATE TABLE users (id INTEGER PRIMARY KEY, email TEXT NOT NULL); INSERT INTO users VALUES (1, 'user@example.com')");
    initPlanAccounting(db);
    const args = ['--db', filename, '--user-id', '1', '--email', 'user@example.com', '--plan', 'session'];
    const wrong = run('--db', filename, '--user-id', '1', '--email', 'other@example.com', '--plan', 'session');
    assert.notEqual(wrong.status, 0);
    assert.match(wrong.stderr, /INVALID_PLAN_OWNER/);
    assert.equal(db.prepare('SELECT COUNT(*) AS n FROM paid_plans').get().n, 0);
    const success = run(...args);
    assert.equal(success.status, 0, success.stderr);
    assert.equal(JSON.parse(success.stdout).ok, true);
    const plan = db.prepare('SELECT user_id, email, plan, expires_at FROM paid_plans').get();
    assert.equal(plan.user_id, 1);
    assert.equal(plan.email, 'user@example.com');
    assert.equal(plan.plan, 'session');
    const duplicate = run(...args);
    assert.notEqual(duplicate.status, 0);
    assert.match(duplicate.stderr, /ACTIVE_PLAN_EXISTS/);
    assert.equal(db.prepare('SELECT COUNT(*) AS n FROM paid_plans').get().n, 1);
    assert.equal(db.prepare('SELECT expires_at FROM paid_plans').get().expires_at, plan.expires_at);
    const missing = path.join(dir, 'missing.db');
    assert.notEqual(run('--db', missing, '--user-id', '1', '--email', 'user@example.com', '--plan', 'single').status, 0);
    assert.equal(fs.existsSync(missing), false);
    assert.notEqual(run('--db', filename, '--user-id', '1', '--email', 'user@example.com', '--plan', 'free').status, 0);
    assert.notEqual(run('--db', filename, '--user-id', '1', '--email', 'user@example.com', '--plan', 'single', '--extra').status, 0);
  } finally {
    db.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
