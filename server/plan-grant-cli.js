import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { grantPlan } from './plan-accounting.js';

const args = process.argv.slice(2);
const keys = new Set(['--db', '--user-id', '--email', '--plan']);
const values = {};
try {
  if (args.length !== 8) throw new Error('INVALID_ARGUMENTS');
  for (let i = 0; i < args.length; i += 2) {
    const [key, value] = args.slice(i, i + 2);
    if (!keys.has(key) || Object.hasOwn(values, key) || !value || value.startsWith('--')) throw new Error('INVALID_ARGUMENTS');
    values[key] = value;
  }
  if (!path.isAbsolute(values['--db']) || !fs.statSync(values['--db']).isFile()) throw new Error('INVALID_DB_PATH');
  if (!/^[1-9]\d*$/.test(values['--user-id'])) throw new Error('INVALID_ARGUMENTS');
  const db = new DatabaseSync(values['--db'], { allowExtension: false });
  try {
    db.exec('PRAGMA busy_timeout = 5000');
    const id = grantPlan(db, {
      userId: Number(values['--user-id']), email: values['--email'], plan: values['--plan'],
    });
    const result = db.prepare('SELECT plan, expires_at FROM paid_plans WHERE id = ?').get(id);
    console.log(JSON.stringify({ ok: true, plan: result.plan, expiresAt: result.expires_at }));
  } finally {
    db.close();
  }
} catch (err) {
  const known = new Set(['INVALID_ARGUMENTS', 'INVALID_DB_PATH', 'INVALID_PLAN', 'INVALID_PLAN_OWNER', 'ACTIVE_PLAN_EXISTS']);
  const code = known.has(err.code) ? err.code : known.has(err.message) ? err.message : 'OPERATION_FAILED';
  console.error(JSON.stringify({ ok: false, code }));
  process.exitCode = 1;
}
