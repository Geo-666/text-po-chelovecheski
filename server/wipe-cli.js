import { wipeAllUsers } from './db.js';

const counts = wipeAllUsers();
console.log(JSON.stringify({
  ok: true,
  deleted: counts,
  at: new Date().toISOString(),
}, null, 2));
