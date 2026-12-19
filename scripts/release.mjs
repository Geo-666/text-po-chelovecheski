#!/usr/bin/env node
/**
 * Выпуск новой версии одной командой:
 *   npm run release:patch | release:minor | release:major
 *
 * Что делает:
 *   1. поднимает версию в package.json и package-lock.json (SemVer);
 *   2. коммитит изменения сообщением «release: vX.Y.Z»;
 *   3. отправляет коммит в origin (текущая ветка) и amvera (ветка -> master).
 *
 * Перед запуском рабочее дерево должно быть чистым: все изменения уже
 * закоммичены. Флаг --dry-run показывает шаги без изменения файлов,
 * коммита и отправки. Флаг --no-push поднимает версию и создаёт коммит,
 * но не отправляет его (используется в GitHub Actions: отправку делает
 * workflow, в том числе в Amvera со своими секретами).
 */
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const TYPE = process.argv[2];
const DRY = process.argv.includes('--dry-run');
const NO_PUSH = process.argv.includes('--no-push');
const TYPES = new Set(['patch', 'minor', 'major']);

if (!TYPES.has(TYPE)) {
  console.error('Использование: npm run release:patch | release:minor | release:major');
  process.exit(1);
}

/** Чтение из git (безопасно и в dry-run). */
function gitRead(args) {
  return execFileSync('git', args, {
    cwd: ROOT,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
  }).trim();
}

/** Изменяющая команда git: в dry-run только печатается. */
function gitRun(args) {
  console.log(`> git ${args.join(' ')}`);
  if (DRY) return;
  try {
    execFileSync('git', args, { cwd: ROOT, stdio: ['ignore', 'inherit', 'inherit'] });
  } catch {
    console.error(`Ошибка git ${args[0]}. Коммит мог быть создан локально — проверьте состояние: git status`);
    process.exit(1);
  }
}

function bump(version, type) {
  const match = /^(\d+)\.(\d+)\.(\d+)$/.exec(String(version || '').trim());
  if (!match) {
    throw new Error(`Некорректная версия в package.json: "${version}" (нужен формат МАЖОР.МИНОР.ПАТЧ)`);
  }
  let major = Number(match[1]);
  let minor = Number(match[2]);
  let patch = Number(match[3]);
  if (type === 'major') {
    major += 1;
    minor = 0;
    patch = 0;
  } else if (type === 'minor') {
    minor += 1;
    patch = 0;
  } else {
    patch += 1;
  }
  return `${major}.${minor}.${patch}`;
}

function readJson(file) {
  const raw = fs.readFileSync(file, 'utf8');
  return { raw, data: JSON.parse(raw) };
}

function writeJson(file, data, raw) {
  const eol = raw.includes('\r\n') ? '\r\n' : '\n';
  const text = `${JSON.stringify(data, null, 2).replace(/\n/g, eol)}${eol}`;
  if (!DRY) fs.writeFileSync(file, text);
}

// Ветка и remote проверяются до любых изменений.
let branch = '';
try {
  branch = gitRead(['rev-parse', '--abbrev-ref', 'HEAD']);
} catch {
  console.error('Не удалось определить ветку git. Запускайте команду из репозитория проекта.');
  process.exit(1);
}
if (!branch || branch === 'HEAD') {
  console.error('Не удалось определить текущую ветку (возможно, detached HEAD).');
  process.exit(1);
}
if (!NO_PUSH) {
  for (const remote of ['origin', 'amvera']) {
    try {
      gitRead(['remote', 'get-url', remote]);
    } catch {
      console.error(`Не найден remote «${remote}». Проверьте: git remote -v`);
      process.exit(1);
    }
  }
}

// Релиз не должен смешиваться с незакоммиченными правками.
const status = gitRead(['status', '--porcelain']);
if (status) {
  if (!DRY) {
    console.error('Рабочее дерево содержит незакоммиченные изменения:');
    console.error(status);
    console.error('Сначала закоммитьте их, затем повторите команду.');
    process.exit(1);
  }
  console.log('Внимание: в рабочем дереве есть незакоммиченные изменения — при реальном запуске команда остановится.');
}

const pkgFile = path.join(ROOT, 'package.json');
const lockFile = path.join(ROOT, 'package-lock.json');
const pkg = readJson(pkgFile);
const current = pkg.data.version;
const next = bump(current, TYPE);
console.log(`Версия: ${current} -> ${next} (${TYPE})`);
if (DRY) console.log('(dry-run: файлы, коммит и push не изменяются)');

// 1. Версия в package.json и package-lock.json.
pkg.data.version = next;
writeJson(pkgFile, pkg.data, pkg.raw);
const filesToAdd = ['package.json'];
if (fs.existsSync(lockFile)) {
  const lock = readJson(lockFile);
  lock.data.version = next;
  if (lock.data.packages && lock.data.packages['']) lock.data.packages[''].version = next;
  writeJson(lockFile, lock.data, lock.raw);
  filesToAdd.push('package-lock.json');
}

// 2. Коммит.
gitRun(['add', ...filesToAdd]);
gitRun(['commit', '-m', `release: v${next}`]);

// 3. Отправка на оба remote: GitHub (origin) и Amvera (ветка -> master).
if (NO_PUSH) {
  console.log(`Готово: версия ${next} закоммичена локально (--no-push), отправку выполняет вызывающий процесс.`);
  process.exit(0);
}
const pushes = [
  ['origin', branch],
  ['amvera', `${branch}:master`],
];
let pushFailed = false;
for (const [remote, refspec] of pushes) {
  console.log(`> git push ${remote} ${refspec}`);
  if (DRY) continue;
  try {
    execFileSync('git', ['push', remote, refspec], { cwd: ROOT, stdio: ['ignore', 'inherit', 'inherit'] });
  } catch {
    pushFailed = true;
    console.error(`Не удалось отправить в ${remote}. Коммит v${next} создан локально — повторите: git push ${remote} ${refspec}`);
  }
}
if (pushFailed) process.exit(1);
console.log(`Готово: версия ${next} закоммичена и отправлена в origin и amvera.`);
