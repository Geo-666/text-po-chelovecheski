# Контракт API

Базовый путь: `/api`. Формат: JSON, кроме загрузки файла (`multipart/form-data`) и экспорта docx (`application/vnd.openxmlformats-officedocument.wordprocessingml.document`). Сессия — cookie `tph_sid` (HttpOnly, SameSite=Lax; флаг `Secure` выставляется при HTTPS-запросе или если `APP_BASE_URL` начинается с `https://`).

Все ответы содержат заголовки безопасности: CSP, HSTS (`Strict-Transport-Security`), `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy: no-referrer`. Ошибки разбора тела (слишком большой запрос, некорректный JSON) возвращаются как JSON без HTML-стектрейса.

**Доступ только по регистрации.** Обработка текста, загрузка документов, экспорт и история требуют авторизации: без входа ответ `401 AUTH_REQUIRED`. Без авторизации доступны `POST /api/auth/register`, `POST /api/auth/login`, `POST /api/auth/forgot`, `GET /api/auth/reset/:token`, `POST /api/auth/reset`, `GET /api/auth/me`, `GET /api/health`. `GET /api/metrics` закрыт: требует токен `METRICS_TOKEN` (заголовок `Authorization: Bearer <токен>` или `X-Metrics-Token`); если токен не задан в `.env`, эндпоинт отвечает `404`.

Ошибки: `{ "error": { "code": "...", "message": "...", "доп. поля" } }`.

## Коды ошибок

| Код | HTTP | Когда |
|-----|------|-------|
| `EMPTY_TEXT` | 400 | Пустой текст/документ без текста |
| `TEXT_TOO_LONG` | 400 | Больше 10 000 знаков (`length`, `limit`) |
| `NOT_RUSSIAN` | 400 | Доля кириллицы < 50% |
| `UNSUPPORTED_FORMAT` | 400 | Не docx/pdf или файл не читается |
| `FILE_TOO_LARGE` | 413 | Файл больше 1 MB |
| `PAYLOAD_TOO_LARGE` | 413 | Тело запроса больше 300 KB (JSON) |
| `INVALID_STYLE` | 400 | Стиль не из списка |
| `INVALID_INPUT` | 400 | Некорректные данные запроса |
| `INVALID_EMAIL` / `WEAK_PASSWORD` | 400 | Ошибки регистрации и пароля |
| `CONSENT_REQUIRED` | 400 | Нет согласия на ПДн |
| `EMAIL_TAKEN` | 409 | Email уже зарегистрирован |
| `INVALID_CREDENTIALS` | 401 | Неверный email/пароль |
| `INVALID_RESET_TOKEN` | 400 | Ссылка восстановления истекла или уже использована |
| `MAIL_ERROR` | 502 | Не удалось отправить письмо восстановления |
| `RATE_LIMITED` | 429 | Слишком много попыток входа или запросов восстановления (`retryAfterSec`, заголовок `Retry-After`) |
| `AUTH_REQUIRED` | 401 | Нужен вход (или токен метрик для `/api/metrics`) |
| `NOT_FOUND` | 404 | Запись не найдена |
| `EXPIRED` | 410 | Запись удалена по TTL 10 дней |
| `INVALID_ENGINE` | 400 | Движок не из списка `auto/rules/gigachat` |
| `GIGACHAT_NOT_CONFIGURED` | 503 | Запрошен движок `gigachat`, но ключ не задан |
| `GIGACHAT_ERROR` | 502 | Нейросеть вернула ошибку (только при явном `engine: "gigachat"`) |
| `INTERNAL_ERROR` | 500 | Сбой обработки/сервера |

## Auth

### `POST /api/auth/register`
Тело: `{ "email": "student@example.com", "password": "минимум 8 символов", "consent": true }`
Ответ `201`: `{ "user": { "id", "email", "consent_at", "consent_version", "created_at" } }` + `Set-Cookie`.

### `POST /api/auth/login`
Тело: `{ "email", "password" }`
Ответ `200`: `{ "user": {...} }` + `Set-Cookie`.
Rate limit (окно 15 минут): до 30 попыток с одного IP и до 10 на один email; сверх лимита — `429 RATE_LIMITED` с заголовком `Retry-After`.

### `POST /api/auth/logout`
Ответ `200`: `{ "ok": true }`, cookie очищается.

### `GET /api/auth/me`
Ответ `200`: `{ "user": {...} | null, "stats": { "jobs": n, "documents": n } | null }`.

### `POST /api/auth/forgot`
Тело: `{ "email": "student@example.com" }`.
Ответ `200`: `{ "ok": true, "message": "Если такой адрес зарегистрирован, мы отправили письмо..." }`.
Ответ одинаковый для существующего и несуществующего email.
В режиме разработки (SMTP не настроен) дополнительно приходит `devResetLink`.
Rate limit (окно 15 минут): до 10 запросов с одного IP и до 3 на один email; сверх лимита — `429 RATE_LIMITED` с заголовком `Retry-After`.
Подробности — в `docs/password-reset.md`.

### `GET /api/auth/reset/:token`
Проверяет ссылку. Ответ `200`: `{ "ok": true, "email": "..." }` или `400 INVALID_RESET_TOKEN`.

### `POST /api/auth/reset`
Тело: `{ "token": "...", "password": "минимум 8 символов" }`.
Меняет пароль, завершает все сессии и открывает новую.
Ответ `200`: `{ "ok": true, "user": {...} }` + `Set-Cookie`.

## Документы

### `POST /api/documents/upload` (требует входа)
`multipart/form-data`, поле `file` (docx или pdf, до 1 MB, текст до 10 000 знаков).
Ответ `200`: `{ "text": "...", "filename": "...", "size": n, "chars": n }`.
Документ сохраняется в `documents` с TTL 10 дней.

## Обработка (требует входа)

### `POST /api/process`
Тело: `{ "text": "...", "style": "natural|simple|warm|business", "engine": "auto|rules|gigachat" }`
Поле `engine` необязательное: по умолчанию `auto` — нейросеть GigaChat, если
задан ключ `GIGACHAT_CRED`, иначе движок на правилах. См. `docs/gigachat.md`.
Ответ `200`:
```json
{
  "saved": true,
  "job": {
    "id": 1,
    "style": "natural",
    "styleLabel": "Естественный",
    "engine": "rules",
    "originalText": "...",
    "resultHtml": "<p>...</p>",
    "resultText": "...",
    "factsVerified": true,
    "discrepancies": [],
    "status": "done",
    "createdAt": "...",
    "updatedAt": "...",
    "expiresAt": "..."
  }
}
```
Обработка доступна только авторизованным пользователям: без входа `401 AUTH_REQUIRED`. Запись всегда сохраняется в `processing_jobs` с TTL 10 дней.

## История (требует входа)

### `GET /api/history?limit=20&offset=0`
Ответ: `{ "items": [{ "id", "style", "styleLabel", "factsVerified", "status", "createdAt", "updatedAt", "expiresAt", "snippet" }], "total": n, "limit": n, "offset": n }`.

### `GET /api/history/:id`
Ответ: `{ "job": { ...полная запись, включая originalText, resultHtml, resultText, discrepancies, durationMs } }`.
`410 EXPIRED` — запись удалена по TTL.

### `PUT /api/history/:id`
Тело: `{ "resultHtml": "<h2>...</h2><p>...</p>" }` (до 200 KB HTML, санитизируется).
Пересчитывает `resultText`, `factsVerified`, `discrepancies`.
Ответ: `{ "job": {...} }`.

### `DELETE /api/history/:id`
Ответ: `{ "ok": true }`.

### `DELETE /api/history`
Очищает всю историю пользователя. Ответ: `{ "ok": true, "deleted": n }`.

### `GET /api/history/:id/export`
Ответ: бинарный docx, `Content-Disposition: attachment; filename="text-po-chelovecheski-<id>.docx"`.

## Экспорт (требует входа)

### `POST /api/export`
Тело: `{ "html": "<p>...</p>", "title": "Результат обработки" }` (до 200 KB).
Ответ: бинарный docx.

## Профиль

### `DELETE /api/account`
Удаляет пользователя, историю, документы, сессии, аналитику. Ответ: `{ "ok": true }`.

## Метрики

### `GET /api/metrics`
Закрытый эндпоинт: нужен токен `METRICS_TOKEN` из `.env` — `Authorization: Bearer <токен>` (или `X-Metrics-Token: <токен>`). Без токена или с неверным токеном — `401 AUTH_REQUIRED`. Если `METRICS_TOKEN` не задан, эндпоинт отвечает `404 NOT_FOUND`.
```json
{
  "totalUsers": 1,
  "totalJobs": 5,
  "processStarted": 7,
  "processSuccess": 6,
  "processErrors": 1,
  "successRate": 0.8571,
  "avgProcessingMs": 1,
  "exports": 2,
  "activeUsersLast7Days": 1,
  "retention": 0.5,
  "ttlDays": 10,
  "generatedAt": "..."
}
```

### `GET /api/health`
`{ "ok": true, "version": "1.0.0", "ttlDays": 10, "maxTextChars": 10000, "maxFileBytes": 1048576, "ai": { "enabled": false, "model": null } }`.
Поле `version` берётся из `package.json` (семантическое версионирование, см. README) и показывается в подвале сайта.
Поле `ai.enabled` показывает, включена ли нейросеть (ключ задан). Ключ и токены не раскрываются.
