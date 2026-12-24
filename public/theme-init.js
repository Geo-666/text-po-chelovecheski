/* Тема применяется до первой отрисовки страницы.
   Скрипт подключается синхронно в <head> и работает без сборки.
   Тема хранится в localStorage под ключом tph_theme (см. design.js). */

(function () {
  var theme = 'dark';
  try {
    var saved = localStorage.getItem('tph_theme');
    if (saved === 'light' || saved === 'dark') theme = saved;
  } catch (e) {
    // localStorage недоступен — используем тёмную тему по умолчанию
  }

  document.documentElement.dataset.theme = theme;
  var dark = theme !== 'light';

  // Фавикон всегда светлый (одинаковый для обеих тем), поэтому его не подменяем.
  // Здесь обновляем только цвет системной панели/адресной строки.
  var meta = document.getElementById('theme-color-meta');
  if (meta) meta.setAttribute('content', dark ? '#0a1128' : '#e9f0fb');
})();
