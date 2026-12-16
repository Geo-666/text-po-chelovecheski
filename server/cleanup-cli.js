import { cleanupExpired } from './db.js';

const result = cleanupExpired();
console.log(JSON.stringify({
  ok: true,
  deleted: result,
  at: new Date().toISOString(),
}, null, 2));
