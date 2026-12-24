import crypto from 'node:crypto';

const RECOVERY_TTL_MS = 30 * 60 * 1000;

function error(code) {
  return Object.assign(new Error(code), { code });
}

function hashToken(token) {
  return crypto.createHash('sha256').update(token).digest('hex');
}

function transaction(db, fn) {
  db.exec('BEGIN IMMEDIATE');
  try {
    const result = fn();
    db.exec('COMMIT');
    return result;
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
}

// The caller must deliver the returned token only to the plan's email address.
export function createPlanRecovery(db, { email, now = Date.now() }) {
  const key = String(email || '').trim().toLowerCase();
  const at = new Date(now).toISOString();
  return transaction(db, () => {
    const plan = db.prepare(`
      SELECT id FROM paid_plans
      WHERE email = ? AND user_id = 0 AND expires_at > ?
      ORDER BY id DESC LIMIT 1
    `).get(key, at);
    if (!plan) return null;
    const token = crypto.randomBytes(32).toString('hex');
    db.prepare('DELETE FROM plan_recovery_tokens WHERE plan_id = ?').run(plan.id);
    db.prepare('INSERT INTO plan_recovery_tokens (token_hash, plan_id, expires_at) VALUES (?, ?, ?)')
      .run(hashToken(token), plan.id, new Date(now + RECOVERY_TTL_MS).toISOString());
    return token;
  });
}

export function cancelPlanRecovery(db, token) {
  if (typeof token === 'string' && /^[a-f0-9]{64}$/.test(token)) {
    db.prepare('DELETE FROM plan_recovery_tokens WHERE token_hash = ?').run(hashToken(token));
  }
}

export function completePlanRecovery(db, { token, passwordHash, salt, consentVersion, now = Date.now() }) {
  if (typeof token !== 'string' || !/^[a-f0-9]{64}$/.test(token)) throw error('INVALID_RECOVERY_TOKEN');
  if (!passwordHash || !salt || !consentVersion) throw error('INVALID_INPUT');
  const at = new Date(now).toISOString();
  return transaction(db, () => {
    const row = db.prepare(`
      SELECT p.id, p.email FROM plan_recovery_tokens t
      JOIN paid_plans p ON p.id = t.plan_id
      WHERE t.token_hash = ? AND t.expires_at > ? AND p.expires_at > ? AND p.user_id = 0
    `).get(hashToken(token), at, at);
    if (!row) throw error('INVALID_RECOVERY_TOKEN');
    const existing = db.prepare('SELECT id FROM users WHERE email = ?').get(row.email);
    let userId;
    if (existing) {
      userId = existing.id;
      if (db.prepare('SELECT 1 FROM paid_plans WHERE user_id = ? AND email = ? AND expires_at > ?').get(userId, row.email, at)) {
        throw error('RECOVERY_CONFLICT');
      }
      db.prepare('UPDATE users SET password_hash = ?, salt = ?, consent_at = ?, consent_version = ? WHERE id = ?')
        .run(passwordHash, salt, at, consentVersion, userId);
      db.prepare('DELETE FROM sessions WHERE user_id = ?').run(userId);
      db.prepare('DELETE FROM password_resets WHERE user_id = ?').run(userId);
    } else {
      const result = db.prepare(`
        INSERT INTO users (email, password_hash, salt, consent_at, consent_version, created_at)
        VALUES (?, ?, ?, ?, ?, ?)
      `).run(row.email, passwordHash, salt, at, consentVersion, at);
      userId = Number(result.lastInsertRowid);
    }
    db.prepare('UPDATE paid_plans SET user_id = ? WHERE id = ? AND user_id = 0').run(userId, row.id);
    db.prepare('DELETE FROM plan_recovery_tokens WHERE plan_id = ?').run(row.id);
    return db.prepare('SELECT id, email, consent_at, consent_version, created_at FROM users WHERE id = ?').get(userId);
  });
}
