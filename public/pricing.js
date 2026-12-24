/* Text-Forme — страница оплаты: предзаполнение, выбор тарифа, согласие. */
(function () {
  'use strict';

  var PLAN_LABELS = {
    single: 'Разовый — 1 290 ₽, 1 текст, 30 дней',
    session: 'Сессия — 4 990 ₽, 5 текстов, 30 дней',
    term: 'Семестр — 8 990 ₽, 10 текстов, 4 месяца',
    halfyear: 'Полгода — 11 990 ₽, 15 текстов, 6 месяцев',
  };

  function onReady(fn) {
    if (document.readyState === 'loading') {
      document.addEventListener('DOMContentLoaded', fn);
    } else {
      fn();
    }
  }

  onReady(function () {
    var params = new URLSearchParams(window.location.search);
    var emailInput = document.getElementById('pay-email');
    var nameInput = document.getElementById('pay-name');
    var planSelect = document.getElementById('pay-plan');
    var consent = document.getElementById('pay-consent');
    var submit = document.getElementById('pay-submit');
    var error = document.getElementById('pay-error');
    var result = document.getElementById('pay-result');
    var limitAlert = document.getElementById('limit-alert');
    var form = document.getElementById('pay-form');

    // Пришли сюда после исчерпания бесплатных генераций: показываем сообщение
    // и подставляем email, с которым пытались зарегистрироваться.
    if (params.get('reason') === 'limit' && limitAlert) {
      limitAlert.hidden = false;
    }
    var presetEmail = params.get('email');
    if (presetEmail && emailInput && !emailInput.value) {
      emailInput.value = presetEmail;
    }

    // Кнопки «Оформить» в карточках тарифов: выбираем тариф в форме.
    var planLinks = document.querySelectorAll('[data-plan]');
    Array.prototype.forEach.call(planLinks, function (link) {
      link.addEventListener('click', function () {
        var plan = link.getAttribute('data-plan');
        if (planSelect && PLAN_LABELS[plan]) {
          planSelect.value = plan;
        }
        if (result) result.hidden = true;
      });
    });

    // Кнопка «Оформить» неактивна, пока не отмечено согласие на обработку ПД.
    // Пока кнопка неактивна, рядом показано сообщение об ошибке.
    function syncConsent() {
      var agreed = !!(consent && consent.checked);
      if (submit) submit.disabled = !agreed;
      if (error) error.hidden = agreed;
      if (agreed && result) result.hidden = true;
    }
    if (consent) consent.addEventListener('change', syncConsent);
    syncConsent();

    if (form) {
      form.addEventListener('submit', function (event) {
        event.preventDefault();
        if (result) result.hidden = true;

        if (!consent || !consent.checked) {
          if (error) error.hidden = false;
          return;
        }

        var email = (emailInput && emailInput.value || '').trim();
        if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
          if (error) {
            error.textContent = 'Укажите корректный e-mail для чека и доступа';
            error.hidden = false;
          }
          if (emailInput) emailInput.focus();
          return;
        }
        if (error) error.hidden = true;

        var plan = (planSelect && planSelect.value) || 'session';
        var methodInput = form.querySelector('input[name="method"]:checked');
        var methodLabels = { card: 'банковская карта', sbp: 'СБП', yoomoney: 'ЮMoney' };
        var method = methodLabels[methodInput ? methodInput.value : 'card'] || 'банковская карта';
        var name = (nameInput && nameInput.value || '').trim();

        if (result) {
          result.hidden = false;
          result.innerHTML =
            '<strong>Заявка сформирована.</strong><br>' +
            'Тариф: ' + PLAN_LABELS[plan] + '.<br>' +
            'Способ оплаты: ' + method + '.<br>' +
            'Ссылка на оплату и чек придут на e-mail: ' + email.replace(/[<>&]/g, '') + '.' +
            (name ? ' Имя: ' + name.replace(/[<>&]/g, '') + '.' : '') +
            '<br>Данные банковской карты вводятся только на стороне платёжного провайдера.';
          result.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
        }
      });
    }
  });
})();
