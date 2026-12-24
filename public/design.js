/* Редизайн «полночь, снег и тёплый свет»: тема, меню, плавающая плашка,
   падающий снег, шлейф курсора и параллакс зимней сцены. */

const THEME_KEY = 'tph_theme';
const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
const coarsePointer = window.matchMedia('(pointer: coarse)');

/* ----------------------------- Тема ----------------------------- */

function readTheme() {
  try {
    const saved = localStorage.getItem(THEME_KEY);
    if (saved === 'light' || saved === 'dark') return saved;
  } catch {
    // localStorage недоступен — используем тёмную тему по умолчанию
  }
  return 'dark';
}

function setTheme(theme) {
  document.documentElement.dataset.theme = theme;
  try {
    localStorage.setItem(THEME_KEY, theme);
  } catch {
    // ignore
  }
  const btn = document.getElementById('theme-toggle');
  if (btn) {
    const label = theme === 'light' ? 'Включить тёмную тему' : 'Включить светлую тему';
    btn.setAttribute('aria-label', label);
    btn.setAttribute('title', label);
  }
  applyThemeAssets(theme);
}

/* --------------------- Цвет темы под тему сайта --------------------- */

const DARK_BG = '#0a1128';
const LIGHT_BG = '#e9f0fb';

// Фавикон всегда светлый (одинаковый для обеих тем), поэтому его не подменяем.
// Обновляем только цвет системной панели/адресной строки. Та же логика — в theme-init.js.
function applyThemeAssets(theme) {
  const dark = theme !== 'light';
  const meta = document.getElementById('theme-color-meta');
  if (meta) meta.setAttribute('content', dark ? DARK_BG : LIGHT_BG);
}

document.documentElement.dataset.theme = readTheme();

/* --------------------- Бургер и мобильное меню --------------------- */

function closeMenu() {
  const header = document.getElementById('header');
  const toggle = document.getElementById('nav-toggle');
  if (!header) return;
  header.classList.remove('menu-open');
  if (toggle) {
    toggle.setAttribute('aria-expanded', 'false');
    toggle.setAttribute('aria-label', 'Открыть меню');
  }
}

function toggleMenu() {
  const header = document.getElementById('header');
  const toggle = document.getElementById('nav-toggle');
  if (!header || !toggle) return;
  const open = header.classList.toggle('menu-open');
  toggle.setAttribute('aria-expanded', String(open));
  toggle.setAttribute('aria-label', open ? 'Закрыть меню' : 'Открыть меню');
}

/* --------------------- Плавающая золотая плашка --------------------- */

let navEl = null;
let pillEl = null;

function hidePill() {
  if (pillEl) pillEl.style.opacity = '0';
}

function movePill(link) {
  if (!navEl || !pillEl) return;
  if (window.innerWidth < 768) {
    hidePill();
    return;
  }
  if (!link || link.classList.contains('btn-nav')) {
    hidePill();
    return;
  }
  const navRect = navEl.getBoundingClientRect();
  const linkRect = link.getBoundingClientRect();
  if (!linkRect.width || !linkRect.height) {
    hidePill();
    return;
  }
  const x = linkRect.left - navRect.left;
  const y = linkRect.top - navRect.top;
  // Плашка имеет базовый размер 100×100 и масштабируется через transform.
  const sx = (linkRect.width / 100).toFixed(4);
  const sy = (linkRect.height / 100).toFixed(4);
  pillEl.style.transform = `translate3d(${x.toFixed(2)}px, ${y.toFixed(2)}px, 0) scale(${sx}, ${sy})`;
  pillEl.style.opacity = '1';
}

function activeLink() {
  return navEl ? navEl.querySelector('.nav-link[aria-current="page"]') : null;
}

function syncPill() {
  const link = activeLink();
  if (link) movePill(link);
  else hidePill();
}

function initNav() {
  navEl = document.getElementById('nav');
  pillEl = navEl ? navEl.querySelector('.nav-pill') : null;
  syncPill();
}

document.addEventListener('header:rendered', () => {
  initNav();
  setTheme(document.documentElement.dataset.theme || 'dark');
});

document.addEventListener('click', (event) => {
  const target = event.target;
  if (!(target instanceof Element)) return;

  if (target.closest('#theme-toggle')) {
    const next = document.documentElement.dataset.theme === 'light' ? 'dark' : 'light';
    setTheme(next);
    return;
  }

  if (target.closest('#nav-toggle')) {
    toggleMenu();
    return;
  }

  const header = document.getElementById('header');
  if (header && header.classList.contains('menu-open')) {
    if (target.closest('#nav a') || !target.closest('#nav')) closeMenu();
  }
});

document.addEventListener('keydown', (event) => {
  if (event.key === 'Escape') closeMenu();
});

document.addEventListener('pointerover', (event) => {
  const target = event.target;
  if (!(target instanceof Element)) return;
  const link = target.closest('.nav-item .nav-link');
  if (link && navEl && navEl.contains(link)) movePill(link);
});

document.addEventListener('pointerout', (event) => {
  const target = event.target;
  if (!(target instanceof Element)) return;
  const link = target.closest('.nav-item .nav-link');
  if (!link || !navEl || !navEl.contains(link)) return;
  const to = event.relatedTarget;
  if (to instanceof Element && to.closest('.nav-item .nav-link')) return;
  syncPill();
});

window.addEventListener('resize', syncPill, { passive: true });

/* --------------------- Параллакс зимней сцены --------------------- */

const scene = document.getElementById('winter-scene');
if (scene) {
  window.addEventListener('pointermove', (event) => {
    if (reducedMotion.matches || coarsePointer.matches) return;
    const x = (event.clientX / window.innerWidth - 0.5) * 2;
    const y = (event.clientY / window.innerHeight - 0.5) * 2;
    scene.style.setProperty('--par-x', x.toFixed(3));
    scene.style.setProperty('--par-y', y.toFixed(3));
  }, { passive: true });
}

/* ----------------------------- Снег ----------------------------- */

function initSnow() {
  const canvas = document.getElementById('snow-canvas');
  if (!canvas) return;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  const COUNT = 70;
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  let width = 0;
  let height = 0;
  let flakes = [];
  let rafId = 0;
  let lastTime = 0;

  function resize() {
    width = window.innerWidth;
    height = window.innerHeight;
    canvas.width = Math.max(1, Math.floor(width * dpr));
    canvas.height = Math.max(1, Math.floor(height * dpr));
    canvas.style.width = `${width}px`;
    canvas.style.height = `${height}px`;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }

  function makeFlakes() {
    flakes = Array.from({ length: COUNT }, () => ({
      x: Math.random() * width,
      y: Math.random() * height,
      r: 0.8 + Math.random() * 2.6,
      speed: 14 + Math.random() * 46,
      drift: (Math.random() - 0.5) * 22,
      phase: Math.random() * Math.PI * 2,
      twinkle: 0.6 + Math.random() * 1.6,
      alpha: 0.16 + Math.random() * 0.3,
    }));
  }

  function draw(time) {
    ctx.clearRect(0, 0, width, height);
    for (const f of flakes) {
      const alpha = f.alpha * (0.72 + 0.28 * Math.sin(time * 0.001 * f.twinkle + f.phase));
      ctx.beginPath();
      ctx.fillStyle = `rgba(235, 243, 255, ${alpha.toFixed(3)})`;
      ctx.arc(f.x, f.y, f.r, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  function step(time) {
    const dt = Math.min(0.05, (time - lastTime) / 1000 || 0.016);
    lastTime = time;
    for (const f of flakes) {
      f.y += f.speed * dt;
      f.x += (f.drift + Math.sin(time * 0.001 * f.twinkle + f.phase) * 8) * dt;
      if (f.y > height + 4) { f.y = -4; f.x = Math.random() * width; }
      if (f.x < -6) f.x = width + 6;
      if (f.x > width + 6) f.x = -6;
    }
    draw(time);
    rafId = requestAnimationFrame(step);
  }

  function start() {
    cancelAnimationFrame(rafId);
    rafId = 0;
    resize();
    if (!flakes.length) makeFlakes();
    if (reducedMotion.matches) {
      draw(0);
      return;
    }
    lastTime = performance.now();
    rafId = requestAnimationFrame(step);
  }

  window.addEventListener('resize', () => {
    resize();
    if (reducedMotion.matches) draw(0);
  }, { passive: true });

  const onMotionChange = () => {
    if (reducedMotion.matches) {
      cancelAnimationFrame(rafId);
      rafId = 0;
      draw(0);
    } else if (!rafId) {
      lastTime = performance.now();
      rafId = requestAnimationFrame(step);
    }
  };
  if (typeof reducedMotion.addEventListener === 'function') {
    reducedMotion.addEventListener('change', onMotionChange);
  }

  start();
}

/* --------------------- Шлейф курсора из снежинок --------------------- */

function initTrail() {
  const canvas = document.getElementById('trail-canvas');
  if (!canvas) return;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  const MAX = 12;
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  let width = 0;
  let height = 0;
  const particles = [];
  let rafId = 0;
  let lastX = -1;
  let lastY = -1;
  let lastSpawn = 0;

  function resize() {
    width = window.innerWidth;
    height = window.innerHeight;
    canvas.width = Math.max(1, Math.floor(width * dpr));
    canvas.height = Math.max(1, Math.floor(height * dpr));
    canvas.style.width = `${width}px`;
    canvas.style.height = `${height}px`;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }

  function spawn(x, y) {
    particles.push({
      x,
      y,
      vx: (Math.random() - 0.5) * 26,
      vy: (Math.random() - 0.5) * 26 - 12,
      r: 2.4 + Math.random() * 2.8,
      rot: Math.random() * Math.PI * 2,
      vr: (Math.random() - 0.5) * 3.2,
      life: 520 + Math.random() * 480,
      age: 0,
    });
    if (particles.length > MAX) particles.shift();
  }

  function drawFlake(p, alpha) {
    ctx.save();
    ctx.translate(p.x, p.y);
    ctx.rotate(p.rot);
    ctx.strokeStyle = `rgba(245, 194, 107, ${alpha.toFixed(3)})`;
    ctx.lineWidth = 1.1;
    ctx.lineCap = 'round';
    for (let i = 0; i < 6; i += 1) {
      ctx.rotate(Math.PI / 3);
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.lineTo(p.r, 0);
      ctx.stroke();
    }
    ctx.restore();
  }

  function step() {
    const dt = 0.016;
    ctx.clearRect(0, 0, width, height);
    for (let i = particles.length - 1; i >= 0; i -= 1) {
      const p = particles[i];
      p.age += dt * 1000;
      if (p.age >= p.life) {
        particles.splice(i, 1);
        continue;
      }
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.vy += 24 * dt;
      p.rot += p.vr * dt;
      const k = 1 - p.age / p.life;
      drawFlake(p, Math.min(1, k) * 0.85);
    }
    if (particles.length) rafId = requestAnimationFrame(step);
    else rafId = 0;
  }

  function ensureLoop() {
    if (!rafId && !reducedMotion.matches) rafId = requestAnimationFrame(step);
  }

  window.addEventListener('pointermove', (event) => {
    if (event.pointerType === 'touch' || reducedMotion.matches || coarsePointer.matches) return;
    const now = performance.now();
    const dx = event.clientX - lastX;
    const dy = event.clientY - lastY;
    if (now - lastSpawn < 26 && dx * dx + dy * dy < 49) return;
    lastX = event.clientX;
    lastY = event.clientY;
    lastSpawn = now;
    spawn(event.clientX, event.clientY);
    ensureLoop();
  }, { passive: true });

  window.addEventListener('resize', () => {
    resize();
    ctx.clearRect(0, 0, width, height);
  }, { passive: true });

  if (reducedMotion.matches || coarsePointer.matches) canvas.style.display = 'none';

  resize();
}

/* --------------------- Ссылка на профиль в шапке --------------------- */

// На статических страницах (оплата, юридические документы) ссылка в шапке
// «Войти в аккаунт» заменяется на «Профиль», если пользователь вошёл
// и его профиль активен (не заблокирован).
function initAccountLink() {
  const link = document.getElementById('header-account');
  if (!link || typeof fetch !== 'function') return;
  fetch('/api/auth/me', { credentials: 'same-origin', headers: { Accept: 'application/json' } })
    .then((res) => (res.ok ? res.json() : null))
    .then((data) => {
      const user = data && data.user;
      if (!user || !user.id) return;
      if (user.blocked || user.is_blocked || user.status === 'blocked') return;
      link.setAttribute('href', '/#/profile');
      link.textContent = 'Профиль';
      // «Профиль» оформляется как обычный пункт меню («Тарифы и оплата»),
      // без акцентной заливки кнопки входа.
      link.classList.remove('btn-nav');
    })
    .catch(() => {
      // нет связи с сервером — оставляем «Войти в аккаунт»
    });
}

initNav();
initAccountLink();
initSnow();
initTrail();
setTheme(document.documentElement.dataset.theme || 'dark');
