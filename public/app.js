/* «Текст по-человечески» — SPA без сборки */

const MAX_TEXT_CHARS = 5000;
const STYLES = [
  { id: 'natural', label: 'Естественный', desc: 'Живая речь без канцелярита' },
  { id: 'simple', label: 'Простой', desc: 'Короткие понятные предложения' },
  { id: 'warm', label: 'Тёплый', desc: 'Дружелюбный человечный тон' },
  { id: 'business', label: 'Деловой', desc: 'Лаконично и по делу' },
];

const ICONS = {
  upload: '<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="17 8 12 3 7 8"/><line x1="12" y1="3" x2="12" y2="15"/>',
  fileText: '<path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/><line x1="16" y1="13" x2="8" y2="13"/><line x1="16" y1="17" x2="8" y2="17"/>',
  copy: '<rect x="9" y="9" width="13" height="13" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/>',
  download: '<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/>',
  edit: '<path d="M12 20h9"/><path d="M16.5 3.5a2.12 2.12 0 0 1 3 3L7 19l-4 1 1-4z"/>',
  columns: '<rect x="3" y="3" width="18" height="18" rx="2"/><line x1="12" y1="3" x2="12" y2="21"/>',
  clock: '<circle cx="12" cy="12" r="10"/><polyline points="12 6 12 12 16 14"/>',
  check: '<polyline points="20 6 9 17 4 12"/>',
  alert: '<path d="M10.29 3.86 1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z"/><line x1="12" y1="9" x2="12" y2="13"/><line x1="12" y1="17" x2="12.01" y2="17"/>',
  x: '<line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/>',
  login: '<path d="M15 3h4a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2h-4"/><polyline points="10 17 15 12 10 7"/><line x1="15" y1="12" x2="3" y2="12"/>',
  trash: '<polyline points="3 6 5 6 21 6"/><path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"/><path d="M10 11v6M14 11v6"/><path d="M9 6V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2"/>',
  arrowLeft: '<line x1="19" y1="12" x2="5" y2="12"/><polyline points="12 19 5 12 12 5"/>',
  refresh: '<polyline points="23 4 23 10 17 10"/><path d="M20.49 15a9 9 0 1 1-2.12-9.36L23 10"/>',
  user: '<path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/>',
  history: '<path d="M3 3v5h5"/><path d="M3.05 13A9 9 0 1 0 6 5.3L3 8"/><polyline points="12 7 12 12 15 14"/>',
  logout: '<path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"/><polyline points="16 17 21 12 16 7"/><line x1="21" y1="12" x2="9" y2="12"/>',
  sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M4.93 19.07l1.41-1.41M17.66 6.34l1.41-1.41"/>',
  moon: '<path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z"/>',
  plus: '<line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/>',
  undo: '<path d="M3 7v6h6"/><path d="M21 17a9 9 0 0 0-9-9 9 9 0 0 0-6 2.3L3 13"/>',
  redo: '<path d="M21 7v6h-6"/><path d="M3 17a9 9 0 0 1 9-9 9 9 0 0 1 6 2.3L21 13"/>',
  shield: '<path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/>',
  eye: '<path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7-10-7-10-7z"/><circle cx="12" cy="12" r="3"/>',
  eyeOff: '<path d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-6.4 0-10-8-10-8a18.45 18.45 0 0 1 5.06-5.94"/><path d="M9.9 4.24A9.12 9.12 0 0 1 12 4c6.4 0 10 8 10 8a18.5 18.5 0 0 1-2.16 3.19"/><path d="M14.12 14.12a3 3 0 1 1-4.24-4.24"/><line x1="2" y1="2" x2="22" y2="22"/>',
  chevronDown: '<polyline points="6 9 12 15 18 9"/>',
};

const state = {
  user: null,
  stats: null,
  version: '',
  selectedStyle: 'natural',
  homeText: '',
  homeFile: null,
  homeError: null,
  processingError: null,
  loading: false,
  authMode: 'login',
  resetToken: null,
  history: { items: [], total: 0, offset: 0, loading: false, error: null },
};

/* ----------------------------- Утилиты ----------------------------- */

function esc(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function icon(name, cls = '') {
  return `<svg class="${cls}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICONS[name] || ''}</svg>`;
}

function formatDate(iso) {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return new Intl.DateTimeFormat('ru-RU', {
    day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit',
  }).format(d).replace(' г.', ' г.');
}

function charCount(text) {
  return Array.from(text || '').length;
}

function formatBytes(bytes) {
  if (bytes < 1024) return `${bytes} Б`;
  return `${(bytes / 1024).toFixed(1)} КБ`;
}

function toast(message) {
  const root = document.getElementById('toast-root');
  const el = document.createElement('div');
  el.className = 'toast';
  el.textContent = message;
  root.appendChild(el);
  setTimeout(() => el.remove(), 3000);
}

function modalConfirm({ title, text, confirmLabel = 'Подтвердить', cancelLabel = 'Отмена', danger = false, single = false }) {
  return new Promise((resolve) => {
    const root = document.getElementById('modal-root');
    root.innerHTML = `
      <div class="modal-backdrop" role="presentation">
        <div class="modal" role="dialog" aria-modal="true" aria-labelledby="modal-title">
          <h2 id="modal-title">${esc(title)}</h2>
          <p>${esc(text)}</p>
          <div class="modal-actions">
            ${single ? '' : `<button type="button" class="btn btn-secondary" data-action="cancel">${esc(cancelLabel)}</button>`}
            <button type="button" class="btn ${danger ? 'btn-danger' : 'btn-primary'}" data-action="confirm">${esc(confirmLabel)}</button>
          </div>
        </div>
      </div>`;
    const backdrop = root.querySelector('.modal-backdrop');
    const finish = (value) => {
      root.innerHTML = '';
      document.removeEventListener('keydown', onKey);
      resolve(value);
    };
    const onKey = (e) => { if (e.key === 'Escape') finish(false); };
    document.addEventListener('keydown', onKey);
    backdrop.addEventListener('click', (e) => { if (e.target === backdrop) finish(false); });
    const cancelBtn = root.querySelector('[data-action="cancel"]');
    if (cancelBtn) cancelBtn.addEventListener('click', () => finish(false));
    const confirmBtn = root.querySelector('[data-action="confirm"]');
    confirmBtn.addEventListener('click', () => finish(true));
    (cancelBtn || confirmBtn).focus();
  });
}

/** Сообщение о лимите бесплатной версии (одна кнопка ОК). */
function showLimitModal() {
  return modalConfirm({
    title: 'Рекомендуем приобрести платную версию.',
    text: 'В бесплатной версии доступно 5 обработок текста.',
    confirmLabel: 'ОК',
    single: true,
  });
}

/** Переход на страницу выбора тарифа и оплаты. */
function goToPricing(email = '') {
  const params = new URLSearchParams({ reason: 'limit' });
  if (email) params.set('email', email);
  window.location.href = `/pricing.html?${params.toString()}`;
}

async function api(path, options = {}) {
  const opts = { credentials: 'same-origin', headers: {}, ...options };
  if (opts.body && !(opts.body instanceof FormData)) {
    opts.headers['Content-Type'] = 'application/json';
    opts.body = JSON.stringify(opts.body);
  }
  let res;
  try {
    res = await fetch(path, opts);
  } catch {
    const err = new Error('Нет соединения с сервером. Проверьте подключение и попробуйте ещё раз.');
    err.code = 'NETWORK_ERROR';
    throw err;
  }
  const contentType = res.headers.get('content-type') || '';
  if (contentType.includes('application/json')) {
    const data = await res.json();
    if (!res.ok) {
      const err = new Error(data?.error?.message || 'Что-то пошло не так');
      err.code = data?.error?.code || 'ERROR';
      err.details = data?.error;
      throw err;
    }
    return data;
  }
  if (!res.ok) {
    const err = new Error('Что-то пошло не так');
    err.code = 'ERROR';
    throw err;
  }
  return res;
}

/* --------------------------- Текущая обработка --------------------------- */

const CURRENT_KEY = 'tph_current';

function saveCurrent(job) {
  try {
    sessionStorage.setItem(CURRENT_KEY, JSON.stringify(job));
  } catch {
    // sessionStorage может быть недоступен
  }
}

function loadCurrent() {
  try {
    const raw = sessionStorage.getItem(CURRENT_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

function clearCurrent() {
  try {
    sessionStorage.removeItem(CURRENT_KEY);
  } catch {
    // ignore
  }
}

/* ----------------------------- Роутер ----------------------------- */

function parseHash() {
  const hash = location.hash.replace(/^#\/?/, '');
  const [rawPath, rawQuery = ''] = hash.split('?');
  const parts = rawPath.split('/').filter(Boolean);
  return {
    path: parts[0] || 'home',
    param: parts[1] || null,
    query: new URLSearchParams(rawQuery),
  };
}

function go(hash) {
  if (location.hash === hash) renderRoute();
  else location.hash = hash;
}

function renderHeader() {
  const { path } = parseHash();
  const header = document.getElementById('header');
  header.classList.remove('menu-open');
  const link = (href, label, key, extra = '') => {
    const current = path === key ? 'aria-current="page"' : '';
    return `<a class="nav-link ${extra}" href="${href}" ${current}>${esc(label)}</a>`;
  };
  const items = state.user
    ? [link('#/home', 'Новый текст', 'home', 'nav-new'),
       link('#/history', 'История', 'history'),
       link('#/profile', 'Профиль', 'profile'),
       '<a class="nav-link" href="/pricing.html">Тарифы и оплата</a>']
    : ['<a class="nav-link" href="/pricing.html">Тарифы и оплата</a>',
       '<a class="nav-link btn-nav" href="#/auth">Войти</a>'];
  const nav = items
    .map((item, i) => `<span class="nav-item" style="--i:${i}">${item}</span>`)
    .join('');
  header.innerHTML = `
    <div class="header-inner">
      <a class="logo" href="${state.user ? '#/home' : '#/auth'}" aria-label="Текст по-человечески — на главную">
        <img class="logo-mark logo-mark-light" src="/assets/favicon/icon_base.png" alt="" width="512" height="512">
        <img class="logo-mark logo-mark-dark" src="/assets/favicon/icon_base_dark.png" alt="" width="512" height="512">
        <span class="logo-text">Текст по-человечески</span>
      </a>
      <div class="header-right">
        <nav class="nav" id="nav" aria-label="Основная навигация">
          <span class="nav-pill" aria-hidden="true"></span>
          ${nav}
        </nav>
        <button type="button" class="btn btn-icon btn-ghost theme-toggle" id="theme-toggle" aria-label="Переключить тему" title="Переключить тему">
          <span class="icon-sun">${icon('sun')}</span>
          <span class="icon-moon">${icon('moon')}</span>
        </button>
        <button type="button" class="nav-toggle" id="nav-toggle" aria-label="Открыть меню" aria-expanded="false" aria-controls="nav">
          <span></span><span></span><span></span>
        </button>
      </div>
    </div>`;
  header.dispatchEvent(new CustomEvent('header:rendered', { bubbles: true }));
}

function renderFooter(path) {
  const footer = document.getElementById('footer');
  if (!footer) return;
  // На экранах восстановления пароля подвал не показываем.
  if (path === 'forgot' || path === 'reset') {
    footer.hidden = true;
    footer.innerHTML = '';
    return;
  }
  footer.hidden = false;
  const version = state.version ? ` · v${esc(state.version)}` : '';
  const garland = Array.from({ length: 11 }, (_, i) => `<span style="--i:${i}"></span>`).join('');
  footer.innerHTML = `<div class="footer-inner">
    <div class="garland" aria-hidden="true">${garland}</div>
    <div class="footer-copy">© ${new Date().getFullYear()} Текст по-человечески. Все права защищены.${version}</div>
  </div>`;
}

function serviceScreen({ image, title, text, actions = [] }) {
  const main = document.getElementById('main');
  const imageHtml = !image
    ? ''
    : typeof image === 'string'
      ? `<img src="${image}" alt="">`
      : `<img class="theme-img theme-img-dark" src="${image.dark}" alt="">
         <img class="theme-img theme-img-light" src="${image.light}" alt="">`;
  main.innerHTML = `
    <section class="service">
      ${imageHtml}
      <h1>${esc(title)}</h1>
      <p>${esc(text)}</p>
      <div class="actions-row" style="justify-content:center">${actions.map((a) => `
        <a class="btn ${a.primary ? 'btn-primary' : 'btn-secondary'}" href="${a.href}">${esc(a.label)}</a>
      `).join('')}</div>
    </section>`;
}

function renderAuthRequired(message = 'Войдите или зарегистрируйтесь, чтобы пользоваться сервисом.') {
  serviceScreen({
    image: {
      dark: '/assets/illustrations/auth-dark.png',
      light: '/assets/illustrations/auth-light.png',
    },
    title: 'Требуется вход',
    text: message,
    actions: [
      { href: '#/auth', label: 'Войти или зарегистрироваться', primary: true },
    ],
  });
}

function renderExpired() {
  serviceScreen({
    image: '/assets/illustrations/expired.svg',
    title: 'Эта запись удалена',
    text: 'Срок хранения — 10 дней — истёк. Обработайте текст заново, чтобы сохранить новую версию.',
    actions: [{ href: '#/home', label: 'Новый текст', primary: true }],
  });
}

function renderNotFound() {
  serviceScreen({
    image: '/assets/illustrations/error.svg',
    title: 'Страница не найдена',
    text: 'Похоже, такой страницы нет. Вернитесь на главную и попробуйте снова.',
    actions: [{ href: '#/home', label: 'На главную', primary: true }],
  });
}

/* ----------------------------- Главная ----------------------------- */

function renderHome() {
  const main = document.getElementById('main');
  const maxTextChars = state.stats?.maxTextChars || MAX_TEXT_CHARS;
  // Обновляем историю пользователя.
  if (state.user) fetchHistory(true);
  const styleCards = STYLES.map((s) => `
    <button type="button" class="style-card" role="radio" aria-checked="${state.selectedStyle === s.id}"
      data-style="${s.id}" tabindex="${state.selectedStyle === s.id ? '0' : '-1'}">
      <span class="style-card-title"><span class="style-dot" aria-hidden="true"></span>${esc(s.label)}</span>
      <span class="style-card-desc">${esc(s.desc)}</span>
      <span class="style-card-check" aria-hidden="true">${icon('check')}</span>
    </button>`).join('');

  main.innerHTML = `
    <section class="page home">
      <div class="home-grid">
        <div class="home-main">
          <div class="stack-sm">
            <h1 class="display">Сделаем текст живым</h1>
            <p class="lead">Вставьте текст или загрузите документ — мы изменим подачу, сохранив смысл, факты, имена и цифры.</p>
          </div>

          <div class="card">
            <label class="field-label" for="source-text">Ваш текст</label>
            <textarea id="source-text" class="textarea" placeholder="Вставьте сюда текст…" aria-describedby="char-counter">${esc(state.homeText)}</textarea>
            <div class="field-meta">
              <span id="char-counter" class="counter">0 / ${maxTextChars.toLocaleString('ru-RU')}</span>
              <span class="hint">Языки: русский, английский, французский, испанский, португальский</span>
            </div>
            <div id="form-error" class="field-error" role="alert" ${state.homeError ? '' : 'hidden'}>
              ${icon('alert')}<span>${esc(state.homeError || '')}</span>
            </div>

            <div class="divider"><span>или</span></div>

            <div id="dropzone" class="dropzone" role="button" tabindex="0" aria-label="Загрузить документ docx или pdf">
              ${icon('upload')}
              <span class="dropzone-title">Перетащите docx или pdf сюда или нажмите, чтобы выбрать</span>
              <span class="hint">docx или pdf</span>
            </div>
            <input type="file" id="file-input" accept=".docx,.pdf,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document" hidden>
            <div id="file-info"></div>
          </div>

          <div class="style-block">
            <h2>Выберите стиль</h2>
            <div class="style-grid" role="radiogroup" aria-label="Стиль обработки" id="style-grid">${styleCards}</div>
          </div>

          <div id="processing-error"></div>

          <div class="stack-sm">
            <button type="button" id="process-btn" class="btn btn-primary btn-lg">Изменить текст</button>
            <div id="progress-wrap" class="progress" hidden><div class="progress-bar"></div></div>
            <p class="hint center">Обработка занимает до 60 секунд. Языки: русский, английский, французский, испанский, португальский. Текст хранится 10 дней. Ограничение бесплатной версии: 5 000 знаков.</p>
          </div>
        </div>
        <aside class="home-aside" aria-hidden="true">
          <img class="theme-img theme-img-dark" src="/assets/illustrations/hero-dark.png" alt="" width="420" height="420">
          <img class="theme-img theme-img-light" src="/assets/illustrations/hero-light.png" alt="" width="420" height="420">
        </aside>
      </div>
    </section>`;

  const textarea = document.getElementById('source-text');
  const counter = document.getElementById('char-counter');
  const formError = document.getElementById('form-error');
  const processBtn = document.getElementById('process-btn');
  const progressWrap = document.getElementById('progress-wrap');
  const fileInfo = document.getElementById('file-info');
  const dropzone = document.getElementById('dropzone');
  const fileInput = document.getElementById('file-input');
  const styleGrid = document.getElementById('style-grid');
  const processingErrorEl = document.getElementById('processing-error');

  const showFormError = (message) => {
    state.homeError = message || null;
    if (message) {
      formError.hidden = false;
      formError.querySelector('span').textContent = message;
    } else {
      formError.hidden = true;
    }
  };

  const updateUi = () => {
    const text = textarea.value;
    state.homeText = text;
    const len = charCount(text);
    counter.textContent = `${len.toLocaleString('ru-RU')} / ${maxTextChars.toLocaleString('ru-RU')}`;
    counter.classList.toggle('warn', len >= maxTextChars * 0.9 && len <= maxTextChars);
    counter.classList.toggle('over', len > maxTextChars);
    const tooLong = len > maxTextChars;
    if (tooLong) {
      showFormError(`Текст содержит ${len.toLocaleString('ru-RU')} знаков. Сократите его до ${maxTextChars.toLocaleString('ru-RU')} знаков.`);
    } else if (state.homeError && state.homeError.startsWith('Текст содержит')) {
      showFormError(null);
    }
    processBtn.disabled = state.loading || len === 0 || tooLong;
  };

  const renderFileChip = () => {
    if (!state.homeFile) {
      fileInfo.innerHTML = '';
      return;
    }
    fileInfo.innerHTML = `
      <div class="file-chip">
        ${icon('fileText')}
        <span class="file-chip-name">${esc(state.homeFile.name)} · ${formatBytes(state.homeFile.size)}</span>
        <button type="button" class="btn btn-ghost btn-sm" id="remove-file">Убрать</button>
      </div>`;
    document.getElementById('remove-file').addEventListener('click', () => {
      state.homeFile = null;
      textarea.value = '';
      state.homeText = '';
      renderFileChip();
      updateUi();
      showFormError(null);
      textarea.focus();
    });
  };

  const setLoadingUi = () => {
    processBtn.disabled = state.loading;
    processBtn.innerHTML = state.loading
      ? `<span class="spinner" aria-hidden="true"></span>Обрабатываем…`
      : 'Изменить текст';
    progressWrap.hidden = !state.loading;
    textarea.disabled = state.loading;
    dropzone.classList.toggle('busy', state.loading);
    styleGrid.querySelectorAll('.style-card').forEach((card) => { card.disabled = state.loading; });
    if (state.loading) showFormError(null);
  };

  const renderProcessingError = () => {
    if (!state.processingError) {
      processingErrorEl.innerHTML = '';
      return;
    }
    processingErrorEl.innerHTML = `
      <div class="banner banner-error" role="alert">
        ${icon('alert')}
        <div class="grow">
          <div class="banner-title">Не получилось обработать текст</div>
          <div class="banner-text">${esc(state.processingError)}</div>
        </div>
        <button type="button" class="btn btn-secondary btn-sm" id="retry-btn">${icon('refresh')}Повторить</button>
      </div>`;
    document.getElementById('retry-btn').addEventListener('click', () => {
      state.processingError = null;
      startProcessing();
    });
  };

  const selectStyle = (styleId) => {
    state.selectedStyle = styleId;
    styleGrid.querySelectorAll('.style-card').forEach((card) => {
      const active = card.dataset.style === styleId;
      card.setAttribute('aria-checked', String(active));
      card.tabIndex = active ? 0 : -1;
    });
  };

  const handleFile = async (file) => {
    if (!file) return;
    const extMatch = file.name.match(/\.[^.]+$/);
    const ext = extMatch ? extMatch[0].toLowerCase() : '';
    if (!['.docx', '.pdf'].includes(ext)) {
      showFormError('Поддерживаются только файлы docx и pdf');
      return;
    }
    showFormError(null);
    dropzone.classList.add('busy');
    dropzone.querySelector('.dropzone-title').textContent = 'Читаем документ…';
    try {
      const formData = new FormData();
      formData.append('file', file);
      const data = await api('/api/documents/upload', { method: 'POST', body: formData });
      textarea.value = data.text;
      state.homeText = data.text;
      state.homeFile = { name: data.filename || file.name, size: data.size || file.size };
      renderFileChip();
      updateUi();
      toast('Документ загружен');
    } catch (err) {
      showFormError(err.message || 'Не удалось прочитать документ');
    } finally {
      dropzone.classList.remove('busy');
      dropzone.querySelector('.dropzone-title').textContent = 'Перетащите docx или pdf сюда или нажмите, чтобы выбрать';
    }
  };

  textarea.addEventListener('input', updateUi);

  dropzone.addEventListener('click', () => fileInput.click());
  dropzone.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      fileInput.click();
    }
  });
  dropzone.addEventListener('dragover', (e) => { e.preventDefault(); dropzone.classList.add('dragover'); });
  dropzone.addEventListener('dragleave', () => dropzone.classList.remove('dragover'));
  dropzone.addEventListener('drop', (e) => {
    e.preventDefault();
    dropzone.classList.remove('dragover');
    const file = e.dataTransfer?.files?.[0];
    handleFile(file);
  });
  fileInput.addEventListener('change', () => {
    const file = fileInput.files?.[0];
    handleFile(file);
    fileInput.value = '';
  });

  styleGrid.querySelectorAll('.style-card').forEach((card) => {
    card.addEventListener('click', () => selectStyle(card.dataset.style));
    card.addEventListener('keydown', (e) => {
      if (!['ArrowRight', 'ArrowLeft', 'ArrowDown', 'ArrowUp'].includes(e.key)) return;
      e.preventDefault();
      const cards = [...styleGrid.querySelectorAll('.style-card')];
      const idx = cards.indexOf(card);
      const delta = (e.key === 'ArrowRight' || e.key === 'ArrowDown') ? 1 : -1;
      const next = cards[(idx + delta + cards.length) % cards.length];
      selectStyle(next.dataset.style);
      next.focus();
    });
  });

  async function startProcessing() {
    if (state.loading) return;
    const text = textarea.value.trim();
    if (!text) return;
    state.loading = true;
    state.processingError = null;
    state.homeError = null;
    renderProcessingError();
    setLoadingUi();
    try {
      const data = await api('/api/process', {
        method: 'POST',
        body: { text, style: state.selectedStyle },
      });
      saveCurrent(data.job);
      if (state.stats && typeof data.originals === 'number') state.stats.originals = data.originals;
      state.loading = false;
      state.homeText = '';
      state.homeFile = null;
      state.selectedStyle = 'natural';
      const target = data.job.id ? `#/result/${data.job.id}` : '#/result/local';
      location.hash = target;
    } catch (err) {
      state.loading = false;
      if (err.code === 'FREE_LIMIT_REACHED') {
        // Лимит бесплатной версии: сообщение с одной кнопкой ОК, очистка и переход к тарифам.
        const goPay = await showLimitModal();
        state.homeText = '';
        state.homeFile = null;
        state.selectedStyle = 'natural';
        textarea.value = '';
        renderFileChip();
        selectStyle(state.selectedStyle);
        updateUi();
        showFormError(null);
        if (goPay) goToPricing(state.user?.email || '');
        return;
      }
      const validationCodes = ['TEXT_TOO_LONG', 'NOT_RUSSIAN', 'EMPTY_TEXT', 'INVALID_STYLE'];
      if (validationCodes.includes(err.code)) {
        showFormError(err.message);
      } else {
        state.processingError = err.message || 'Сервис временно недоступен. Попробуйте ещё раз — текст сохранился.';
      }
      setLoadingUi();
      renderProcessingError();
    }
  }

  processBtn.addEventListener('click', startProcessing);
  textarea.addEventListener('keydown', (e) => {
    if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') startProcessing();
  });

  renderFileChip();
  renderProcessingError();
  updateUi();
  setLoadingUi();
}

/* ----------------------------- Загрузка job ----------------------------- */

async function loadJob(param) {
  const current = loadCurrent();
  if (!param || param === 'local') {
    if (current) return { job: current };
    return { error: { code: 'NOT_FOUND', message: 'Запись не найдена' } };
  }
  if (state.user) {
    try {
      const data = await api(`/api/history/${param}`);
      saveCurrent(data.job);
      return { job: data.job };
    } catch (err) {
      if (current && String(current.id) === String(param)) return { job: current };
      return { error: err };
    }
  }
  if (current && String(current.id) === String(param)) return { job: current };
  return { error: { code: 'AUTH_REQUIRED', message: 'Войдите, чтобы открыть эту запись' } };
}

function handleJobError(err) {
  if (err.code === 'AUTH_REQUIRED') renderAuthRequired('Войдите, чтобы открыть эту запись.');
  else if (err.code === 'EXPIRED') renderExpired();
  else renderNotFound();
}

/* ----------------------------- Скачивание ----------------------------- */

async function downloadDocx(job, htmlOverride = null) {
  const html = htmlOverride || job.resultHtml;
  try {
    let res;
    if (job.id) {
      res = await fetch(`/api/history/${job.id}/export`, { credentials: 'same-origin' });
    } else {
      res = await fetch('/api/export', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ html, title: 'Результат обработки' }),
      });
    }
    if (!res.ok) {
      let message = 'Не удалось скачать файл';
      let code = null;
      try {
        const data = await res.json();
        message = data?.error?.message || message;
        code = data?.error?.code;
      } catch {
        // ignore
      }
      const err = new Error(message);
      err.code = code;
      throw err;
    }
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = job.id ? `text-po-chelovecheski-${job.id}.docx` : 'text-po-chelovecheski.docx';
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1500);
    toast('Файл скачан');
  } catch (err) {
    if (err.code === 'AUTH_REQUIRED') {
      renderAuthRequired('Войдите, чтобы скачать эту запись.');
      return;
    }
    if (err.code === 'EXPIRED') {
      renderExpired();
      return;
    }
    toast(err.message || 'Не удалось скачать файл');
  }
}

async function copyText(text) {
  try {
    if (navigator.clipboard && window.isSecureContext) {
      await navigator.clipboard.writeText(text);
    } else {
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      ta.remove();
    }
    toast('Скопировано');
  } catch {
    toast('Не удалось скопировать. Выделите текст и скопируйте вручную.');
  }
}

/* ----------------------------- Результат ----------------------------- */

function engineBadgeHtml(job) {
  if (job.engine !== 'gigachat') return '';
  return '<span class="badge" title="Обработано нейросетью GigaChat">GigaChat</span>';
}

function factsBannerHtml(job) {
  if (job.factsVerified) return '';
  const list = (job.discrepancies || []).slice(0, 8).map((d) => esc(d.value)).join(', ');
  return `
    <div class="banner" role="status">
      ${icon('alert')}
      <div class="grow">
        <div class="banner-title">Проверьте факты</div>
        <div class="banner-text">
          Возможно, изменились числа, имена или даты. Сверьте результат с оригиналом перед отправкой.
          ${list ? `Не найдено в результате: ${list}.` : ''}
        </div>
      </div>
      <a class="btn btn-secondary btn-sm" href="#/compare/${job.id ?? 'local'}">Открыть сравнение</a>
    </div>`;
}

async function renderResult(param) {
  const { job, error } = await loadJob(param);
  if (error) return handleJobError(error);
  const main = document.getElementById('main');
  const key = job.id ?? 'local';
  main.innerHTML = `
    <section class="page page-narrow">
      <div class="page-head">
        <h1>Готово</h1>
        <span class="badge badge-accent">${esc(job.styleLabel)}</span>
        ${engineBadgeHtml(job)}
      </div>

      ${factsBannerHtml(job)}

      <article class="card result-card">
        <div class="result-text">${job.resultHtml}</div>
      </article>

      <div class="actions-row">
        <button type="button" class="btn btn-secondary" id="download-btn">${icon('download')}Скачать docx</button>
        <button type="button" class="btn btn-secondary" id="copy-btn">${icon('copy')}Копировать</button>
        <button type="button" class="btn btn-ghost" id="editor-btn">${icon('edit')}В редакторе</button>
        <button type="button" class="btn btn-ghost" id="compare-btn">${icon('columns')}Сравнить с оригиналом</button>
      </div>

      ${!job.id ? `
        <div class="card card-tight">
          <span class="hint">Эта обработка не сохранена в истории. Обработайте текст ещё раз — записи сохраняются для авторизованных пользователей.</span>
        </div>` : ''}

      <a href="#/home" class="link">Обработать ещё текст</a>
    </section>`;

  document.getElementById('download-btn').addEventListener('click', () => downloadDocx(job));
  document.getElementById('copy-btn').addEventListener('click', () => copyText(job.resultText || ''));
  document.getElementById('editor-btn').addEventListener('click', () => go(`#/editor/${key}`));
  document.getElementById('compare-btn').addEventListener('click', () => go(`#/compare/${key}`));
}

/* ----------------------------- Сравнение ----------------------------- */

async function renderCompare(param) {
  const { job, error } = await loadJob(param);
  if (error) return handleJobError(error);
  const main = document.getElementById('main');
  const key = job.id ?? 'local';
  const list = (job.discrepancies || []).slice(0, 8).map((d) => esc(d.value)).join(', ');
  const variants = Array.isArray(job.variants) ? job.variants : [];
  // Уже сформированные стили этого оригинала (кроме текущего) — для
  // переключения без новой генерации.
  const otherVariants = variants.filter((v) => v.id && v.style !== job.style);
  // Подменю: все стили, кроме текущего. Уже сгенерированные стили
  // переключают окно сравнения без повторной генерации.
  const remainingStyles = STYLES.filter((s) => s.id !== job.style);
  const canSwitchStyle = Boolean(state.user && job.originalText && remainingStyles.length);
  main.innerHTML = `
    <section class="page">
      <div class="page-head">
        <h1>Сравнение</h1>
        <span class="badge badge-accent">${esc(job.styleLabel)}</span>
        ${engineBadgeHtml(job)}
      </div>

      ${!job.factsVerified ? `
        <div class="banner" role="status">
          ${icon('alert')}
          <div class="grow">
            <div class="banner-title">Проверьте факты</div>
            <div class="banner-text">Не найдено в результате: ${list || 'есть расхождения'}. Сверьте колонки перед отправкой.</div>
          </div>
        </div>` : ''}

      <div class="compare-tabs" role="tablist" aria-label="Что показать">
        <button type="button" class="compare-tab" role="tab" aria-selected="true" data-mode="original">Оригинал</button>
        <button type="button" class="compare-tab" role="tab" aria-selected="false" data-mode="result">Результат</button>
      </div>

      <div class="compare-grid mode-original" id="compare-grid">
        <div class="compare-col original">
          <div class="compare-col-head">
            <h2>Оригинал</h2>
            <span class="badge">${charCount(job.originalText).toLocaleString('ru-RU')} знаков</span>
          </div>
          <div class="original-text" aria-readonly="true">${esc(job.originalText)}</div>
        </div>
        <div class="compare-col result">
          <div class="compare-col-head">
            <h2>Результат</h2>
            ${otherVariants.length ? `
              <div class="style-badge" id="result-style">
                <button type="button" class="badge style-badge-btn" id="result-style-btn" aria-expanded="false" aria-haspopup="true" title="Выбрать сформированный стиль">
                  ${esc(job.styleLabel)}${icon('chevronDown', 'style-badge-caret')}
                </button>
                <div class="style-menu style-badge-menu" id="result-style-menu" role="menu" aria-label="Сформированные стили" hidden>
                  ${otherVariants.map((v) => `
                    <button type="button" class="style-menu-item" role="menuitem" data-variant-id="${v.id}">${esc(v.styleLabel)}</button>`).join('')}
                </div>
              </div>` : `
              <span class="badge">${esc(job.styleLabel)}</span>`}
          </div>
          <div class="result-text">${job.resultHtml}</div>
        </div>
      </div>

      <div class="actions-row">
        ${canSwitchStyle ? `
          <div class="style-switch" id="style-switch">
            <button type="button" class="btn btn-secondary" id="style-switch-btn" aria-expanded="false" aria-haspopup="true">${icon('refresh')}Поменять стиль</button>
            <div class="style-menu" id="style-menu" role="menu" aria-label="Выбрать стиль" hidden>
              ${remainingStyles.map((s) => `
                <button type="button" class="style-menu-item" role="menuitem" data-style="${s.id}">${esc(s.label)}</button>`).join('')}
            </div>
          </div>` : ''}
        <a class="btn btn-secondary" href="#/editor/${key}">${icon('edit')}В редактор</a>
        <a class="btn btn-ghost" href="#/result/${key}">${icon('arrowLeft')}Назад к результату</a>
      </div>
    </section>`;

  const grid = document.getElementById('compare-grid');
  main.querySelectorAll('.compare-tab').forEach((tab) => {
    tab.addEventListener('click', () => {
      main.querySelectorAll('.compare-tab').forEach((t) => t.setAttribute('aria-selected', String(t === tab)));
      grid.classList.toggle('mode-original', tab.dataset.mode === 'original');
      grid.classList.toggle('mode-result', tab.dataset.mode === 'result');
    });
  });

  // Бейдж стиля в колонке «Результат»: клик открывает уже сформированные
  // стили этого оригинала и переключает сравнение без новой генерации.
  const badgeRoot = document.getElementById('result-style');
  if (badgeRoot) {
    const badgeBtn = document.getElementById('result-style-btn');
    const badgeMenu = document.getElementById('result-style-menu');
    const closeBadgeMenu = () => {
      badgeBtn.setAttribute('aria-expanded', 'false');
      badgeMenu.hidden = true;
      badgeMenu.classList.remove('style-menu--up');
      document.removeEventListener('click', onBadgeDocClick);
    };
    const onBadgeDocClick = (e) => {
      if (!e.target.closest('#result-style')) closeBadgeMenu();
    };
    badgeBtn.addEventListener('click', () => {
      if (!badgeMenu.hidden) { closeBadgeMenu(); return; }
      badgeBtn.setAttribute('aria-expanded', 'true');
      badgeMenu.hidden = false;
      const rect = badgeBtn.getBoundingClientRect();
      const menuHeight = badgeMenu.offsetHeight;
      const fitsBelow = rect.bottom + 8 + menuHeight <= window.innerHeight;
      badgeMenu.classList.toggle('style-menu--up', !fitsBelow && rect.top - 8 - menuHeight > 0);
      document.addEventListener('click', onBadgeDocClick);
    });
    badgeMenu.querySelectorAll('.style-menu-item').forEach((btn) => {
      btn.addEventListener('click', () => {
        const id = btn.dataset.variantId;
        closeBadgeMenu();
        if (id) go(`#/compare/${id}`);
      });
    });
  }

  const switchRoot = document.getElementById('style-switch');
  if (!switchRoot) return;
  const switchBtn = document.getElementById('style-switch-btn');
  const switchMenu = document.getElementById('style-menu');
  const closeMenu = () => {
    switchBtn.setAttribute('aria-expanded', 'false');
    switchMenu.hidden = true;
    document.removeEventListener('click', onDocClick);
  };
  const onDocClick = (e) => {
    if (!e.target.closest('#style-switch')) closeMenu();
  };
  const openMenu = () => {
    switchBtn.setAttribute('aria-expanded', 'true');
    switchMenu.hidden = false;
    // Кнопка стоит внизу страницы: если под меню не хватает места,
    // раскрываем его вверх, чтобы оно не уходило за край экрана.
    const rect = switchBtn.getBoundingClientRect();
    const menuHeight = switchMenu.offsetHeight;
    const fitsBelow = rect.bottom + 8 + menuHeight <= window.innerHeight;
    switchMenu.classList.toggle('style-menu--up', !fitsBelow && rect.top - 8 - menuHeight > 0);
    document.addEventListener('click', onDocClick);
  };
  switchBtn.addEventListener('click', () => {
    if (switchMenu.hidden) openMenu();
    else closeMenu();
  });

  const resetSwitchUi = () => {
    delete switchRoot.dataset.busy;
    switchBtn.disabled = false;
    switchBtn.innerHTML = `${icon('refresh')}Поменять стиль`;
  };

  const switchStyle = async (styleId) => {
    if (!styleId || styleId === job.style) return;
    // Стиль уже сгенерирован для этого оригинала — просто переключаем окно.
    const existing = variants.find((v) => v.style === styleId && v.id);
    if (existing) {
      go(`#/compare/${existing.id}`);
      return;
    }
    switchRoot.dataset.busy = '1';
    switchBtn.disabled = true;
    switchBtn.innerHTML = `<span class="spinner" aria-hidden="true"></span>Меняем стиль…`;
    try {
      const data = await api('/api/process', {
        method: 'POST',
        body: { text: job.originalText, style: styleId },
      });
      if (state.stats && typeof data.originals === 'number') state.stats.originals = data.originals;
      saveCurrent(data.job);
      const target = data.job.id ? `#/compare/${data.job.id}` : '#/compare/local';
      go(target);
    } catch (err) {
      if (err.code === 'FREE_LIMIT_REACHED') {
        const goPay = await showLimitModal();
        if (goPay) goToPricing(state.user?.email || '');
        else resetSwitchUi();
        return;
      }
      if (err.code === 'AUTH_REQUIRED') {
        renderAuthRequired('Войдите, чтобы сменить стиль.');
        return;
      }
      toast(err.message || 'Не удалось сменить стиль');
      resetSwitchUi();
    }
  };

  switchMenu.querySelectorAll('.style-menu-item').forEach((btn) => {
    btn.addEventListener('click', () => {
      if (switchRoot.dataset.busy === '1') return;
      closeMenu();
      switchStyle(btn.dataset.style);
    });
  });
}

/* ----------------------------- Редактор ----------------------------- */

async function renderEditor(param) {
  let { job, error } = await loadJob(param);
  if (error) return handleJobError(error);
  const main = document.getElementById('main');
  const key = job.id ?? 'local';

  main.innerHTML = `
    <section class="page page-narrow">
      <div class="page-head">
        <h1>Редактор</h1>
        <span class="badge badge-accent">${esc(job.styleLabel)}</span>
        ${engineBadgeHtml(job)}
      </div>

      <div class="editor-toolbar" role="toolbar" aria-label="Форматирование текста">
        <button type="button" class="tool-btn" data-cmd="bold" title="Жирный"><strong>Ж</strong></button>
        <button type="button" class="tool-btn" data-cmd="italic" title="Курсив"><em>К</em></button>
        <span class="tool-sep" aria-hidden="true"></span>
        <button type="button" class="tool-btn" data-cmd="formatBlock" data-value="H2" title="Заголовок 2">H2</button>
        <button type="button" class="tool-btn" data-cmd="formatBlock" data-value="H3" title="Заголовок 3">H3</button>
        <button type="button" class="tool-btn" data-cmd="formatBlock" data-value="P" title="Обычный абзац">Абзац</button>
        <span class="tool-sep" aria-hidden="true"></span>
        <button type="button" class="tool-btn" data-cmd="insertUnorderedList" title="Маркированный список">• Список</button>
        <button type="button" class="tool-btn" data-cmd="insertOrderedList" title="Нумерованный список">1. Список</button>
        <button type="button" class="tool-btn" data-cmd="formatBlock" data-value="BLOCKQUOTE" title="Цитата">Цитата</button>
        <span class="tool-sep" aria-hidden="true"></span>
        <button type="button" class="tool-btn" data-cmd="undo" title="Отменить">${icon('undo')}</button>
        <button type="button" class="tool-btn" data-cmd="redo" title="Повторить">${icon('redo')}</button>
      </div>

      <div class="editor-area" id="editor-area" contenteditable="true" role="textbox" aria-multiline="true"
        aria-label="Текст результата" data-placeholder="Введите текст…">${job.resultHtml}</div>

      <div class="actions-row actions-col-mobile">
        <button type="button" class="btn btn-secondary" id="save-btn">${icon('check')}Сохранить изменения</button>
        <button type="button" class="btn btn-secondary" id="preview-btn">${icon('eye')}Предпросмотр</button>
        <button type="button" class="btn btn-secondary" id="download-btn">${icon('download')}Скачать docx</button>
        <a class="btn btn-ghost" href="#/result/${key}">${icon('arrowLeft')}Назад</a>
      </div>
    </section>`;

  const area = document.getElementById('editor-area');

  main.querySelectorAll('.tool-btn').forEach((btn) => {
    btn.addEventListener('mousedown', (e) => e.preventDefault());
    btn.addEventListener('click', () => {
      area.focus();
      const cmd = btn.dataset.cmd;
      if (cmd === 'formatBlock') {
        document.execCommand('formatBlock', false, btn.dataset.value);
      } else {
        document.execCommand(cmd, false, null);
      }
    });
  });

  const buildUpdatedJob = () => ({
    ...job,
    resultHtml: area.innerHTML,
    resultText: area.innerText,
  });

  document.getElementById('save-btn').addEventListener('click', async () => {
    const html = area.innerHTML.trim();
    if (!area.innerText.trim()) {
      toast('Текст не может быть пустым');
      return;
    }
    if (job.id) {
      try {
        const data = await api(`/api/history/${job.id}`, { method: 'PUT', body: { resultHtml: html } });
        saveCurrent(data.job);
        job = data.job;
        area.innerHTML = data.job.resultHtml;
        toast(data.job.factsVerified ? 'Сохранено' : 'Сохранено. Проверьте факты: возможно, изменились числа или имена');
      } catch (err) {
        if (err.code === 'EXPIRED') return renderExpired();
        if (err.code === 'AUTH_REQUIRED') return renderAuthRequired('Войдите, чтобы сохранить изменения.');
        toast(err.message || 'Не удалось сохранить');
      }
    } else {
      const updated = buildUpdatedJob();
      saveCurrent(updated);
      job = updated;
      toast('Сохранено');
    }
  });

  document.getElementById('download-btn').addEventListener('click', () => {
    downloadDocx(job, area.innerHTML);
  });

  document.getElementById('preview-btn').addEventListener('click', () => {
    if (!area.innerText.trim()) {
      toast('Текст не может быть пустым');
      return;
    }
    openPreview(area.innerHTML, () => downloadDocx(job, area.innerHTML));
  });
}

/** Модальное окно предпросмотра документа в академическом оформлении. */
async function openPreview(html, onDownload) {
  const root = document.getElementById('modal-root');
  let data;
  try {
    data = await api('/api/preview', { method: 'POST', body: { html } });
  } catch (err) {
    toast(err.message || 'Не удалось построить предпросмотр');
    return;
  }
  root.innerHTML = `
    <div class="modal-backdrop preview-backdrop" role="presentation">
      <div class="modal preview-modal" role="dialog" aria-modal="true" aria-labelledby="preview-title">
        <div class="preview-head">
          <h2 id="preview-title">Предпросмотр документа</h2>
          <button type="button" class="tool-btn" data-action="close" aria-label="Закрыть">${icon('x')}</button>
        </div>
        <p class="preview-hint">Оформление по требованиям к рефератам и курсовым работам: Times New Roman 14 пт, полуторный интервал, абзацный отступ 1,25 см, поля 30/15/20/20 мм, нумерация страниц внизу по центру.</p>
        <div class="preview-scroll">${data.html}</div>
        <div class="modal-actions">
          <button type="button" class="btn btn-secondary" data-action="download">${icon('download')}Скачать docx</button>
          <button type="button" class="btn btn-ghost" data-action="close">Закрыть</button>
        </div>
      </div>
    </div>`;
  const backdrop = root.querySelector('.preview-backdrop');
  const close = () => {
    root.innerHTML = '';
    document.removeEventListener('keydown', onKey);
  };
  const onKey = (e) => { if (e.key === 'Escape') close(); };
  document.addEventListener('keydown', onKey);
  backdrop.addEventListener('click', (e) => { if (e.target === backdrop) close(); });
  root.querySelectorAll('[data-action="close"]').forEach((btn) => btn.addEventListener('click', close));
  root.querySelector('[data-action="download"]').addEventListener('click', () => {
    close();
    onDownload();
  });
}

/* ----------------------------- История ----------------------------- */

async function fetchHistory(reset = true) {
  if (!state.user) return;
  if (reset) {
    state.history = { items: [], total: 0, offset: 0, loading: true, error: null };
  } else {
    state.history.loading = true;
    state.history.error = null;
  }
  try {
    const offset = reset ? 0 : state.history.items.length;
    const data = await api(`/api/history?limit=20&offset=${offset}`);
    if (reset) {
      state.history.items = data.items;
    } else {
      state.history.items = [...state.history.items, ...data.items];
    }
    state.history.total = data.total;
    state.history.offset = offset;
    state.history.loading = false;
    state.history.error = null;
  } catch (err) {
    state.history.loading = false;
    if (err.code === 'AUTH_REQUIRED') {
      state.user = null;
      renderAuthRequired();
      return;
    }
    state.history.error = err.message || 'Не удалось загрузить историю';
  }
}

function historyItemHtml(item) {
  return `
    <article class="history-item" data-id="${item.id}">
      <div class="history-meta">
        <span class="badge badge-accent">${esc(item.styleLabel)}</span>
        <span>${icon('clock')} ${esc(formatDate(item.createdAt))}</span>
        ${!item.factsVerified ? '<span class="badge badge-danger">Проверьте факты</span>' : ''}
      </div>
      <div class="history-snippet">${esc(item.snippet || '')}</div>
      <div class="history-actions">
        <a class="btn btn-secondary btn-sm" href="#/result/${item.id}">Открыть</a>
        <button type="button" class="btn btn-ghost btn-sm" data-action="download" data-id="${item.id}">${icon('download')}Скачать</button>
        <button type="button" class="btn btn-danger btn-sm" data-action="delete" data-id="${item.id}">${icon('trash')}Удалить</button>
      </div>
    </article>`;
}

async function renderHistory() {
  if (!state.user) {
    renderAuthRequired('Войдите, чтобы увидеть историю обработок.');
    return;
  }
  await fetchHistory(true);
  const main = document.getElementById('main');
  const { items, total, loading, error } = state.history;

  let content;
  if (loading) {
    content = `
      <div class="stack-sm" aria-live="polite">
        <p class="hint">Загружаем историю…</p>
        <div class="progress"><div class="progress-bar"></div></div>
      </div>`;
  } else if (error) {
    content = `
      <div class="banner banner-error" role="alert">
        ${icon('alert')}
        <div class="grow">
          <div class="banner-title">Не удалось загрузить историю</div>
          <div class="banner-text">${esc(error)}</div>
        </div>
        <button type="button" class="btn btn-secondary btn-sm" id="reload-history">${icon('refresh')}Повторить</button>
      </div>`;
  } else if (!items.length) {
    content = `
      <div class="card empty-state">
        <img class="theme-img theme-img-dark" src="/assets/illustrations/auth-dark.png" alt="" width="400" height="400">
        <img class="theme-img theme-img-light" src="/assets/illustrations/auth-light.png" alt="" width="400" height="400">
        <h2>Пока пусто</h2>
        <p>Обработайте первый текст — он появится здесь. Записи автоматически удаляются через 10 дней.</p>
        <a class="btn btn-primary" href="#/home">${icon('plus')}Новый текст</a>
      </div>`;
  } else {
    content = `
      <div class="history-list" id="history-list">${items.map(historyItemHtml).join('')}</div>
      ${items.length < total ? `<button type="button" class="btn btn-secondary" id="load-more">Показать ещё</button>` : ''}`;
  }

  main.innerHTML = `
    <section class="page page-narrow">
      <div class="history-head">
        <div class="row-between">
          <div class="stack-sm">
            <h1>История</h1>
            <p class="hint">Записи автоматически удаляются через 10 дней.</p>
          </div>
          <a class="btn btn-primary btn-sm" href="#/home">${icon('plus')}Новый текст</a>
        </div>
        <img class="theme-img theme-img-dark history-logo" src="/assets/illustrations/auth-dark.png" alt="" width="400" height="400">
        <img class="theme-img theme-img-light history-logo" src="/assets/illustrations/auth-light.png" alt="" width="400" height="400">
      </div>
      ${content}
    </section>`;

  const reload = document.getElementById('reload-history');
  if (reload) reload.addEventListener('click', () => renderHistory());
  const loadMore = document.getElementById('load-more');
  if (loadMore) {
    loadMore.addEventListener('click', async () => {
      loadMore.disabled = true;
      loadMore.textContent = 'Загружаем…';
      await fetchHistory(false);
      renderHistoryViewOnly();
    });
  }

  bindHistoryActions();
}

function renderHistoryViewOnly() {
  const list = document.getElementById('history-list');
  if (!list) return;
  list.innerHTML = state.history.items.map(historyItemHtml).join('');
  const loadMore = document.getElementById('load-more');
  if (loadMore) {
    if (state.history.items.length >= state.history.total) loadMore.remove();
    else {
      loadMore.disabled = false;
      loadMore.textContent = 'Показать ещё';
    }
  }
  bindHistoryActions();
}

function bindHistoryActions() {
  const main = document.getElementById('main');
  main.querySelectorAll('[data-action="download"]').forEach((btn) => {
    btn.addEventListener('click', () => downloadDocx({ id: Number(btn.dataset.id), resultHtml: '', resultText: '' }));
  });
  main.querySelectorAll('[data-action="delete"]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const id = Number(btn.dataset.id);
      const ok = await modalConfirm({
        title: 'Удалить запись?',
        text: 'Запись исчезнет из истории навсегда. Это действие нельзя отменить.',
        confirmLabel: 'Удалить',
        danger: true,
      });
      if (!ok) return;
      try {
        await api(`/api/history/${id}`, { method: 'DELETE' });
        state.history.items = state.history.items.filter((item) => item.id !== id);
        state.history.total = Math.max(0, state.history.total - 1);
        renderHistoryViewOnly();
        if (!state.history.items.length) renderHistory();
        toast('Запись удалена');
      } catch (err) {
        if (err.code === 'EXPIRED') {
          renderExpired();
          return;
        }
        toast(err.message || 'Не удалось удалить запись');
      }
    });
  });
}

/* ----------------------------- Вход ----------------------------- */

/** Поле пароля с кнопкой «показать/скрыть» (стандартный глаз). */
function passwordFieldHtml({ id, name, label, autocomplete, placeholder }) {
  return `
    <div>
      <label class="field-label" for="${id}">${esc(label)}</label>
      <div class="password-wrap">
        <input class="input" id="${id}" name="${name}" type="password" autocomplete="${autocomplete}" placeholder="${esc(placeholder)}" required>
        <button type="button" class="password-toggle" data-toggle-password="${id}" aria-label="Показать пароль" aria-pressed="false" title="Показать пароль">
          <span class="eye-show">${icon('eye')}</span>
          <span class="eye-hide" hidden>${icon('eyeOff')}</span>
        </button>
      </div>
    </div>`;
}

/** Включает кнопки «показать пароль» внутри контейнера. */
function bindPasswordToggles(root) {
  root.querySelectorAll('[data-toggle-password]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const input = document.getElementById(btn.dataset.togglePassword);
      if (!input) return;
      const show = input.type === 'password';
      input.type = show ? 'text' : 'password';
      btn.setAttribute('aria-pressed', String(show));
      btn.setAttribute('aria-label', show ? 'Скрыть пароль' : 'Показать пароль');
      btn.title = show ? 'Скрыть пароль' : 'Показать пароль';
      btn.querySelector('.eye-show').hidden = show;
      btn.querySelector('.eye-hide').hidden = !show;
      input.focus({ preventScroll: true });
    });
  });
}

function renderAuth() {
  if (state.user) {
    go('#/profile');
    return;
  }
  const main = document.getElementById('main');
  const mode = state.authMode;

  main.innerHTML = `
    <section class="auth-wrap">
      <div class="auth-illustration" aria-hidden="true">
        <img class="theme-img theme-img-dark" src="/assets/illustrations/auth-dark.png" alt="" width="400" height="400">
        <img class="theme-img theme-img-light" src="/assets/illustrations/auth-light.png" alt="" width="400" height="400">
        <p class="lead" style="text-align:center;margin-top:16px">Сервис доступен по регистрации. История обработок сохраняется в аккаунте и автоматически удаляется через 10 дней.</p>
      </div>
      <div class="card auth-card">
        <h1 style="margin-bottom:8px">${mode === 'login' ? 'Вход' : 'Регистрация'}</h1>
        <p class="hint" style="margin-bottom:24px">${mode === 'login'
          ? 'Войдите, чтобы обрабатывать тексты и открывать историю.'
          : 'Создайте аккаунт — это бесплатно и занимает минуту. Без аккаунта сервис недоступен.'}</p>

        <div class="auth-tabs" role="tablist" aria-label="Вход или регистрация">
          <button type="button" class="auth-tab" role="tab" aria-selected="${mode === 'login'}" data-mode="login">Вход</button>
          <button type="button" class="auth-tab" role="tab" aria-selected="${mode === 'register'}" data-mode="register">Регистрация</button>
        </div>

        <form id="auth-form" class="stack" novalidate>
          <div>
            <label class="field-label" for="auth-email">Email</label>
            <input class="input" id="auth-email" name="email" type="email" autocomplete="email" placeholder="student@example.com" required>
          </div>
          ${passwordFieldHtml({
            id: 'auth-password',
            name: 'password',
            label: 'Пароль',
            autocomplete: mode === 'login' ? 'current-password' : 'new-password',
            placeholder: mode === 'login' ? 'Ваш пароль' : 'Минимум 8 символов',
          })}
          ${mode === 'register' ? `
            <label class="checkbox-row" for="auth-consent">
              <input type="checkbox" id="auth-consent" name="consent">
              <span>Я согласен(на) на <a href="#/privacy" target="_blank" rel="noopener">обработку персональных данных</a> и принимаю условия хранения текстов на сервере приложения.</span>
            </label>` : ''}
          <div id="auth-error" class="field-error" role="alert" hidden>${icon('alert')}<span></span></div>
          <button type="submit" class="btn btn-primary btn-lg" id="auth-submit">${mode === 'login' ? 'Войти' : 'Создать аккаунт'}</button>
          <p class="auth-forgot"><a href="#/forgot">Забыли пароль?</a></p>
          <p class="auth-forgot"><a href="#/plan-recovery">Восстановить платный доступ</a></p>
        </form>

        <p class="auth-switch" style="margin-top:20px">
          ${mode === 'login'
            ? 'Нет аккаунта? <button type="button" id="switch-mode">Зарегистрироваться</button>'
            : 'Уже есть аккаунт? <button type="button" id="switch-mode">Войти</button>'}
        </p>
      </div>
    </section>`;

  main.querySelectorAll('.auth-tab').forEach((tab) => {
    tab.addEventListener('click', () => {
      state.authMode = tab.dataset.mode;
      renderAuth();
    });
  });
  const switchBtn = document.getElementById('switch-mode');
  if (switchBtn) {
    switchBtn.addEventListener('click', () => {
      state.authMode = state.authMode === 'login' ? 'register' : 'login';
      renderAuth();
    });
  }

  bindPasswordToggles(main);

  const form = document.getElementById('auth-form');
  const errorBox = document.getElementById('auth-error');
  const submitBtn = document.getElementById('auth-submit');

  const showError = (message) => {
    errorBox.hidden = false;
    errorBox.querySelector('span').textContent = message;
  };

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    errorBox.hidden = true;
    const email = document.getElementById('auth-email').value.trim();
    const password = document.getElementById('auth-password').value;
    if (!email || !password) {
      showError('Заполните email и пароль');
      return;
    }
    const payload = { email, password };
    if (mode === 'register') {
      payload.consent = document.getElementById('auth-consent').checked;
      if (!payload.consent) {
        showError('Нужно согласие на обработку персональных данных');
        return;
      }
    }
    submitBtn.disabled = true;
    submitBtn.innerHTML = '<span class="spinner" aria-hidden="true"></span>Подождите…';
    try {
      const endpoint = mode === 'login' ? '/api/auth/login' : '/api/auth/register';
      const data = await api(endpoint, { method: 'POST', body: payload });
      state.user = data.user;
      state.stats = null;
      try {
        const current = await api('/api/auth/me');
        state.stats = current.stats;
      } catch {
        // Сервер повторно проверит лимит при обработке.
      }
      state.authMode = 'login';
      toast(mode === 'login' ? 'Вы вошли' : 'Аккаунт создан');
      go('#/home');
    } catch (err) {
      if (err.code === 'FREE_LIMIT_REACHED') {
        // Лимит бесплатной версии: тот же email заблокирован для регистрации.
        // Показываем сообщение, затем открываем страницу выбора тарифа и оплаты.
        const goPay = await showLimitModal();
        submitBtn.disabled = false;
        submitBtn.textContent = mode === 'login' ? 'Войти' : 'Создать аккаунт';
        if (goPay) goToPricing(email);
        return;
      }
      showError(err.message || 'Не удалось выполнить действие');
      submitBtn.disabled = false;
      submitBtn.textContent = mode === 'login' ? 'Войти' : 'Создать аккаунт';
    }
  });
}

/* ------------------------ Восстановление платного доступа ------------------------ */

function renderPlanRecovery(query) {
  const token = query.get('token');
  if (token) history.replaceState(null, '', '#/plan-recovery');
  const main = document.getElementById('main');
  main.innerHTML = `
    <section class="page page-narrow">
      <h1>Восстановление платного доступа</h1>
      <p class="hint">${token ? 'Задайте новый пароль. Если аккаунт с этим email уже существует, его прежний пароль будет заменён, а все сессии завершены.' : 'Укажите email удалённого аккаунта. Если доступ можно восстановить, мы отправим письмо.'}</p>
      <form id="plan-recovery-form" class="stack" novalidate>
        ${token ? `
          ${passwordFieldHtml({ id: 'recovery-password', name: 'password', label: 'Новый пароль', autocomplete: 'new-password', placeholder: 'Минимум 8 символов' })}
          <label class="checkbox-row"><input type="checkbox" id="recovery-consent"><span>Я согласен(на) на <a href="#/privacy" target="_blank" rel="noopener">обработку персональных данных</a>.</span></label>
        ` : `
          <label class="field-label" for="recovery-email">Email</label>
          <input class="input" id="recovery-email" type="email" autocomplete="email" required>
        `}
        <div id="recovery-message" role="alert" hidden></div>
        <button type="submit" class="btn btn-primary btn-lg">${token ? 'Восстановить доступ' : 'Отправить ссылку'}</button>
      </form>
      <p><a href="#/auth">Назад к входу</a></p>
    </section>`;
  bindPasswordToggles(main);
  const form = document.getElementById('plan-recovery-form');
  const message = document.getElementById('recovery-message');
  const button = form.querySelector('button[type="submit"]');
  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    button.disabled = true;
    message.hidden = true;
    try {
      const body = token
        ? { token, password: document.getElementById('recovery-password').value, consent: document.getElementById('recovery-consent').checked }
        : { email: document.getElementById('recovery-email').value.trim() };
      const data = await api(`/api/auth/plan-recovery/${token ? 'complete' : 'request'}`, { method: 'POST', body });
      if (token) {
        state.user = data.user;
        const current = await api('/api/auth/me');
        state.stats = current.stats;
        go('#/home');
      } else {
        message.textContent = data.message;
        message.hidden = false;
      }
    } catch (err) {
      message.textContent = err.message || 'Не удалось восстановить доступ.';
      message.hidden = false;
    } finally {
      button.disabled = false;
    }
  });
}

/* ------------------------ Забыли пароль ------------------------ */

function renderForgot() {
  if (state.user) {
    go('#/profile');
    return;
  }
  const main = document.getElementById('main');
  main.innerHTML = `
    <section class="auth-wrap">
      <div class="auth-illustration" aria-hidden="true">
        <img class="theme-img theme-img-dark" src="/assets/illustrations/auth-dark.png" alt="" width="400" height="400">
        <img class="theme-img theme-img-light" src="/assets/illustrations/auth-light.png" alt="" width="400" height="400">
        <p class="lead" style="text-align:center;margin-top:16px">Ссылка для восстановления действует 30 минут и срабатывает один раз.</p>
      </div>
      <div class="card auth-card">
        <h1 style="margin-bottom:8px">Восстановление пароля</h1>
        <p class="hint" style="margin-bottom:24px">Укажите email, с которым вы регистрировались. Мы отправим ссылку для задания нового пароля.</p>

        <form id="forgot-form" class="stack" novalidate>
          <div>
            <label class="field-label" for="forgot-email">Email</label>
            <input class="input" id="forgot-email" name="email" type="email" autocomplete="email" placeholder="student@example.com" required>
          </div>
          <div id="forgot-error" class="field-error" role="alert" hidden>${icon('alert')}<span></span></div>
          <div id="forgot-result" hidden></div>
          <button type="submit" class="btn btn-primary btn-lg" id="forgot-submit">Отправить ссылку</button>
        </form>

        <p class="auth-switch" style="margin-top:20px"><a href="#/auth" class="link">Назад ко входу</a></p>
      </div>
    </section>`;

  const form = document.getElementById('forgot-form');
  const errorBox = document.getElementById('forgot-error');
  const resultBox = document.getElementById('forgot-result');
  const submitBtn = document.getElementById('forgot-submit');

  const showError = (message) => {
    errorBox.hidden = false;
    errorBox.querySelector('span').textContent = message;
  };

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    errorBox.hidden = true;
    resultBox.hidden = true;
    const email = document.getElementById('forgot-email').value.trim();
    if (!email) {
      showError('Введите email');
      return;
    }
    submitBtn.disabled = true;
    submitBtn.innerHTML = '<span class="spinner" aria-hidden="true"></span>Отправляем…';
    try {
      const data = await api('/api/auth/forgot', { method: 'POST', body: { email } });
      resultBox.hidden = false;
      resultBox.innerHTML = `
        <div class="banner" role="status">
          ${icon('check')}
          <div class="grow">
            <div class="banner-title">Проверьте почту</div>
            <div class="banner-text">${esc(data.message || 'Если такой адрес зарегистрирован, мы отправили письмо со ссылкой.')}</div>
          </div>
        </div>
        ${data.devResetLink ? `<p class="hint" style="margin-top:12px;word-break:break-all">Режим разработки — ссылка: <a href="${esc(data.devResetLink)}">восстановить пароль</a></p>` : ''}`;
      submitBtn.innerHTML = 'Отправить ещё раз';
      submitBtn.disabled = false;
    } catch (err) {
      showError(err.message || 'Не удалось отправить письмо');
      submitBtn.disabled = false;
      submitBtn.textContent = 'Отправить ссылку';
    }
  });
}

/* --------------------- Новый пароль по ссылке --------------------- */

async function renderReset(query) {
  const token = String(query.get('token') || '').trim();
  const main = document.getElementById('main');
  if (!token) {
    serviceScreen({
      image: '/assets/illustrations/error.svg',
      title: 'Ссылка недействительна',
      text: 'В ссылке нет токена восстановления. Запросите восстановление пароля заново.',
      actions: [{ href: '#/forgot', label: 'Восстановить пароль', primary: true }],
    });
    return;
  }
  try {
    await api(`/api/auth/reset/${encodeURIComponent(token)}`);
  } catch (err) {
    serviceScreen({
      image: '/assets/illustrations/error.svg',
      title: 'Ссылка недействительна',
      text: err.message || 'Ссылка истекла или уже была использована. Запросите восстановление заново.',
      actions: [{ href: '#/forgot', label: 'Восстановить пароль', primary: true }],
    });
    return;
  }

  main.innerHTML = `
    <section class="auth-wrap">
      <div class="auth-card card">
        <h1 style="margin-bottom:8px">Новый пароль</h1>
        <p class="hint" style="margin-bottom:24px">Придумайте пароль не короче 8 символов. Все текущие сессии будут завершены.</p>

        <form id="reset-form" class="stack" novalidate>
          ${passwordFieldHtml({
            id: 'reset-password',
            name: 'password',
            label: 'Новый пароль',
            autocomplete: 'new-password',
            placeholder: 'Минимум 8 символов',
          })}
          ${passwordFieldHtml({
            id: 'reset-password-2',
            name: 'password2',
            label: 'Повторите пароль',
            autocomplete: 'new-password',
            placeholder: 'Ещё раз пароль',
          })}
          <div id="reset-error" class="field-error" role="alert" hidden>${icon('alert')}<span></span></div>
          <button type="submit" class="btn btn-primary btn-lg" id="reset-submit">Сохранить пароль</button>
        </form>
      </div>
    </section>`;

  bindPasswordToggles(main);

  const form = document.getElementById('reset-form');
  const errorBox = document.getElementById('reset-error');
  const submitBtn = document.getElementById('reset-submit');
  const showError = (message) => {
    errorBox.hidden = false;
    errorBox.querySelector('span').textContent = message;
  };

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    errorBox.hidden = true;
    const password = document.getElementById('reset-password').value;
    const repeat = document.getElementById('reset-password-2').value;
    if (password.length < 8) {
      showError('Пароль должен быть не короче 8 символов');
      return;
    }
    if (password !== repeat) {
      showError('Пароли не совпадают');
      return;
    }
    submitBtn.disabled = true;
    submitBtn.innerHTML = '<span class="spinner" aria-hidden="true"></span>Сохраняем…';
    try {
      const data = await api('/api/auth/reset', { method: 'POST', body: { token, password } });
      state.user = data.user;
      toast('Пароль обновлён — вы вошли в аккаунт');
      go('#/home');
    } catch (err) {
      showError(err.message || 'Не удалось сохранить пароль');
      if (err.code === 'INVALID_RESET_TOKEN') {
        state.user = null;
      }
      submitBtn.disabled = false;
      submitBtn.textContent = 'Сохранить пароль';
    }
  });
}

/* ----------------------------- Профиль ----------------------------- */

async function renderProfile() {
  if (!state.user) {
    go('#/auth');
    return;
  }
  try {
    const data = await api('/api/auth/me');
    state.user = data.user;
    state.stats = data.stats;
  } catch (err) {
    if (err.code === 'AUTH_REQUIRED') {
      state.user = null;
      go('#/auth');
      return;
    }
  }
  if (!state.user) {
    go('#/auth');
    return;
  }
  const main = document.getElementById('main');
  const user = state.user;
  const stats = state.stats || { jobs: 0, documents: 0 };

  const plan = stats.plan;
  const free = stats.free;
  const planCard = plan ? `
        <div class="card">
          <h2 style="margin-bottom:12px">Тариф</h2>
          <div class="kv">
            <span class="kv-label">Текущий тариф</span>
            <span class="kv-value">${esc(plan.name)}</span>
          </div>
          <div class="kv">
            <span class="kv-label">Текстов обработано</span>
            <span class="kv-value">${plan.texts == null ? Number(stats.originals).toLocaleString('ru-RU') + ' · без лимита' : `${Number(stats.originals).toLocaleString('ru-RU')} из ${Number(plan.texts).toLocaleString('ru-RU')}`}</span>
          </div>
          <div class="kv">
            <span class="kv-label">Действует до</span>
            <span class="kv-value">${plan.expiresAt ? esc(formatDate(plan.expiresAt)) : '—'}</span>
          </div>
          <div class="kv">
            <span class="kv-label">Лимит ввода</span>
            <span class="kv-value">до ${Number(stats.maxTextChars).toLocaleString('ru-RU')} знаков на текст</span>
          </div>
          <div class="row" style="margin-top:16px">
            <a class="btn btn-secondary btn-sm" href="/pricing.html">Тарифы и оплата</a>
          </div>
        </div>` : `
        <div class="card">
          <h2 style="margin-bottom:12px">Тариф</h2>
          <div class="kv">
            <span class="kv-label">Текущий тариф</span>
            <span class="kv-value">Бесплатный</span>
          </div>
          <div class="kv">
            <span class="kv-label">Текстов обработано</span>
            <span class="kv-value">${Number(free?.generations ?? 0).toLocaleString('ru-RU')} из ${Number(free?.limit ?? 1).toLocaleString('ru-RU')}</span>
          </div>
          <div class="kv">
            <span class="kv-label">Доступен до</span>
            <span class="kv-value">${free?.expiresAt ? esc(formatDate(free.expiresAt)) : '—'}</span>
          </div>
          <div class="kv">
            <span class="kv-label">Лимит ввода</span>
            <span class="kv-value">до ${Number(stats.maxTextChars).toLocaleString('ru-RU')} знаков на текст</span>
          </div>
          <p class="hint" style="margin-top:12px">В платных тарифах: без водяного знака в DOCX, вход до 50 000 знаков.</p>
          <div class="row" style="margin-top:16px">
            <a class="btn btn-primary btn-sm" href="/pricing.html">Посмотреть тарифы</a>
          </div>
        </div>`;

  main.innerHTML = `
    <section class="page">
      <h1>Профиль</h1>
      <div class="profile-grid">
        <div class="card">
          <h2 style="margin-bottom:12px">Аккаунт</h2>
          <div class="kv">
            <span class="kv-label">Email</span>
            <span class="kv-value">${esc(user.email)}</span>
          </div>
          <div class="kv">
            <span class="kv-label">Дата регистрации</span>
            <span class="kv-value">${esc(formatDate(user.created_at))}</span>
          </div>
          <div class="kv">
            <span class="kv-label">Согласие на обработку персональных данных</span>
            <span class="kv-value">${esc(formatDate(user.consent_at))} · версия ${esc(user.consent_version)}</span>
          </div>
          <div class="row" style="margin-top:16px">
            <button type="button" class="btn btn-secondary btn-sm" id="logout-btn">${icon('logout')}Выйти</button>
          </div>
        </div>

${planCard}

        <div class="card">
          <h2 style="margin-bottom:8px">История</h2>
          <p class="hint" style="margin-bottom:16px">Записей в истории: ${Number(stats.jobs).toLocaleString('ru-RU')}. Записи автоматически удаляются через 10 дней.</p>
          <button type="button" class="btn btn-danger btn-sm" id="clear-history-btn">${icon('trash')}Очистить историю</button>
        </div>

        <div class="card">
          <h2 style="margin-bottom:8px">Удаление аккаунта</h2>
          <p class="hint" style="margin-bottom:16px">Аккаунт, история и загруженные документы будут удалены без возможности восстановления.</p>
          <button type="button" class="btn btn-danger btn-sm" id="delete-account-btn">${icon('trash')}Удалить аккаунт</button>
        </div>
      </div>
    </section>`;

  document.getElementById('logout-btn').addEventListener('click', async () => {
    try {
      await api('/api/auth/logout', { method: 'POST' });
    } catch {
      // ignore
    }
    state.user = null;
    state.stats = null;
    clearCurrent();
    toast('Вы вышли из аккаунта');
    go('#/auth');
  });

  document.getElementById('clear-history-btn').addEventListener('click', async () => {
    const ok = await modalConfirm({
      title: 'Очистить историю?',
      text: 'Все записи истории будут удалены без возможности восстановления. Использованные тексты и квота сохранятся: повторная обработка того же текста не спишет лимит повторно, но результат придётся генерировать заново.',
      confirmLabel: 'Очистить',
      danger: true,
    });
    if (!ok) return;
    try {
      await api('/api/history', { method: 'DELETE' });
      toast('История очищена');
      renderProfile();
    } catch (err) {
      toast(err.message || 'Не удалось очистить историю');
    }
  });

  document.getElementById('delete-account-btn').addEventListener('click', async () => {
    const ok = await modalConfirm({
      title: 'Удалить аккаунт?',
      text: 'Аккаунт, история и загруженные документы будут удалены без возможности восстановления.',
      confirmLabel: 'Удалить аккаунт',
      danger: true,
    });
    if (!ok) return;
    try {
      await api('/api/account', { method: 'DELETE' });
      state.user = null;
      state.stats = null;
      clearCurrent();
      toast('Аккаунт удалён');
      go('#/auth');
    } catch (err) {
      toast(err.message || 'Не удалось удалить аккаунт');
    }
  });
}

/* ----------------------------- Политика ПДн ----------------------------- */

function renderPrivacy() {
  const main = document.getElementById('main');
  main.innerHTML = `
    <section class="page page-narrow privacy-text">
      <h1>Политика обработки персональных данных</h1>
      <p>Редакция от 18 декабря 2026 г. Приложение «Текст по-человечески» обрабатывает данные на собственном сервере.</p>
      <h2>Какие данные мы храним</h2>
      <p>Email и пароль (в виде необратимого хеша), факт и дату согласия на обработку персональных данных, историю обработок (оригинал текста, результат, выбранный стиль, дата, статус), загруженные документы docx/pdf.</p>
      <h2>Зачем</h2>
      <p>Чтобы сохранять историю обработок в аккаунте и давать возможность вернуться к результату и скачать его.</p>
      <h2>Где и как долго</h2>
      <p>Все данные хранятся на собственном сервере приложения. Тексты, история и загруженные документы автоматически удаляются через 10 дней после создания. Вы можете удалить отдельную запись, всю историю или аккаунт в любой момент в разделе «Профиль».</p>
      <h2>Передача третьим лицам</h2>
      <p>Для переписывания текста приложение может использовать внешние AI-сервисы. В этом случае текст передаётся выбранному сервису только для выполнения запроса и не используется для обучения моделей. Конкретный AI-сервис зависит от настроек приложения; обработка, выполняемая без обращения к внешним сервисам, происходит локально на сервере приложения. Для отправки писем о восстановлении пароля адрес электронной почты передаётся почтовому сервису.</p>
      <h2>Согласие</h2>
      <p>Создавая аккаунт, вы подтверждаете согласие на обработку персональных данных в описанном объёме. Без согласия регистрация невозможна.</p>
      <p style="margin-top:24px"><a class="btn btn-secondary" href="#/auth">${icon('arrowLeft')}Назад к входу</a></p>
    </section>`;
}

/* ----------------------------- Роутинг ----------------------------- */

async function renderRoute() {
  const { path, param, query } = parseHash();
  renderHeader();
  renderFooter(path);
  const main = document.getElementById('main');
  // Сервис доступен только зарегистрированным пользователям.
  const publicRoutes = new Set(['auth', 'forgot', 'reset', 'plan-recovery', 'privacy']);
  if (!state.user && !publicRoutes.has(path)) {
    renderAuthRequired();
    window.scrollTo({ top: 0 });
    return;
  }
  try {
    switch (path) {
      case 'home':
        renderHome();
        break;
      case 'result':
        await renderResult(param);
        break;
      case 'compare':
        await renderCompare(param);
        break;
      case 'editor':
        await renderEditor(param);
        break;
      case 'history':
        await renderHistory();
        break;
      case 'auth':
        renderAuth();
        break;
      case 'forgot':
        renderForgot();
        break;
      case 'reset':
        await renderReset(query);
        break;
      case 'plan-recovery':
        renderPlanRecovery(query);
        break;
      case 'profile':
        await renderProfile();
        break;
      case 'privacy':
        renderPrivacy();
        break;
      default:
        renderNotFound();
    }
  } catch (err) {
    console.error(err);
    main.innerHTML = `
      <section class="service">
        <img src="/assets/illustrations/error.svg" alt="">
        <h1>Что-то пошло не так</h1>
        <p>${esc(err.message || 'Попробуйте обновить страницу.')}</p>
        <a class="btn btn-primary" href="#/home">На главную</a>
      </section>`;
  }
  window.scrollTo({ top: 0 });
}

async function init() {
  try {
    const data = await api('/api/auth/me');
    state.user = data.user;
    state.stats = data.stats;
  } catch {
    // пользователь не авторизован или сервер недоступен
  }
  try {
    const health = await api('/api/health');
    state.version = health.version || '';
  } catch {
    // версия необязательна: подвал покажется без неё
  }
  window.addEventListener('hashchange', renderRoute);
  if (!location.hash) location.hash = '#/home';
  renderRoute();
}

init();
