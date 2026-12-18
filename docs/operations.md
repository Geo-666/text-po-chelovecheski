# Эксплуатация

## Требования
- Node.js 22+ (используется встроенный `node:sqlite`).
- Свободный порт (по умолчанию 3000).
- Доступ к файловой системе для каталога `data/` (БД SQLite) и `uploads` не нужен — файлы не хранятся на диске, в БД пишется только извлечённый текст.

## Переменные окружения (`.env`)

| Переменная | По умолчанию | Назначение |
|------------|--------------|------------|
| `PORT` | `3000` | Порт HTTP-сервера |
| `DATA_DIR` | `./data` | Каталог БД |
| `DB_PATH` | `<DATA_DIR>/app.db` | Путь к файлу SQLite |
| `SQLITE_JOURNAL_MODE` | `WAL` (локально), `DELETE` на Amvera | Режим журнала SQLite |
| `TTL_DAYS` | `10` | Срок хранения текстов, истории, документов и сессий, дней |
| `GIGACHAT_CRED` | пусто | Ключ авторизации GigaChat; без него нейросеть выключена |
| `GIGACHAT_SCOPE` | `GIGACHAT_API_PERS` | Область API GigaChat |
| `GIGACHAT_MODEL` | `GigaChat-2` | Модель GigaChat |
| `GIGACHAT_CA_CERT` | `./certs/russian_trusted_root_ca.crt` | Сертификат НУЦ Минцифры |
| `GIGACHAT_TIMEOUT_MS` | `25000` | Таймаут запроса к нейросети |
| `GIGACHAT_MAX_TOKENS` | `8192` | Максимум токенов в ответе GigaChat |
| `GIGACHAT_DISABLED` | `0` | `1` — отключить нейросеть принудительно |
| `VK_GROUP_TOKEN` | пусто | Ключ доступа сообщества для VK-бота; без него бот выключен |
| `VK_GROUP_ID` | пусто | Числовой ID сообщества без минуса |
| `VK_API_VERSION` | `5.199` | Версия VK API |
| `VK_LONG_POLL_WAIT` | `25` | Ожидание Long Poll, секунд |
| `VK_TIMEZONE` | `Europe/Moscow` | Часовой пояс в ответах бота |
| `VK_NOTIFY_PEER_IDS` | пусто | Дополнительные получатели автоуведомлений о запросах (через запятую) |
| `VK_BOT_ENABLED` | `1` | `0` — отключить VK-бота принудительно |
| `SMTP_HOST` | пусто | SMTP-сервер для писем восстановления пароля; без него письмо не уходит в сеть |
| `SMTP_PORT` | `587` | Порт SMTP |
| `SMTP_SECURE` | `0` | `1` — TLS сразу (порт 465) |
| `SMTP_USER` / `SMTP_PASS` | пусто | Логин и пароль приложения SMTP (секрет) |
| `SMTP_FROM` | `Текст по-человечески <no-reply@localhost>` | Отправитель в письме |
| `APP_BASE_URL` | `http://localhost:<PORT>` | База для ссылок восстановления в письмах |

`.env` читается при старте (`process.loadEnvFile`); если файла нет — используются значения по умолчанию. Настройка GigaChat описана в `docs/gigachat.md`, VK-бота — в `docs/vk-bot.md`, восстановления пароля — в `docs/password-reset.md`. Секреты можно задать в base64 через `GIGACHAT_CRED_B64`, `VK_GROUP_TOKEN_B64`, `SMTP_PASS_B64` — это нужно на хостингах, которые не принимают спецсимволы (например, Amvera).

## Запуск

```bash
npm install
npm start        # http://localhost:3000
npm run dev      # с автоперезапуском
npm test         # 39 тестов: движок, фактчек, API
```

## Очистка по TTL (10 дней)

- При старте сервера и далее раз в час выполняется `cleanupExpired()`: удаляются `processing_jobs`, `documents`, `sessions` с `expires_at <= now`, а для удалённых задач пишется tombstone в `expired_jobs`.
- Дополнительно очистка вызывается перед каждым чтением истории.
- Ручной запуск для cron/Task Scheduler:

```bash
npm run cleanup
```

Пример cron (ежедневно в 03:00):

```
0 3 * * * cd /opt/text-po-chelovecheski && /usr/bin/node server/cleanup-cli.js >> logs/cleanup.log 2>&1
```

Windows Task Scheduler: программа `node`, аргументы `server\cleanup-cli.js`, рабочая папка — корень проекта.

Проверка TTL на ускоренном сроке: `TTL_DAYS=0.0001 npm start` (≈ 8,6 секунды) или `TTL_DAYS=1`.

## Обслуживание БД

- Файл `data/app.db` (и WAL-файлы `app.db-wal`, `app.db-shm`) — единственное хранилище. Для бэкапа достаточно скопировать эти файлы при остановленном сервере.
- Полный сброс локально: остановить сервер, удалить каталог `data/` (или выполнить `npm run wipe` — очистит все таблицы, не удаляя файл БД).

## Полная очистка пользователей

Удаляет всех пользователей, сессии, документы, историю обработок, токены сброса пароля, аналитику и `usage_log`. Подписчики VK-бота (`vk_subscribers`) не затрагиваются.

- **Локально:** `npm run wipe` (или `node server/wipe-cli.js`). Сервер при этом должен быть остановлен.
- **На хостинге (Amvera):** в панели приложения → **«Переменные»** добавьте `WIPE_USERS` с любой меткой, например `2026-12-18`, и перезапустите приложение. При старте очистка выполнится один раз и в лог попадёт `[wipe] все аккаунты удалены: {...}`. Маркер выполненной очистки хранится в `DATA_DIR/.wipe-users-marker`, поэтому повторный перезапуск с той же меткой ничего не удалит. Для следующей очистки задайте новую метку. После очистки переменную `WIPE_USERS` можно удалить.
- **Вручную на сервере:** остановить процесс и удалить `DATA_DIR/app.db*` (при `AMVERA=1` это `/data/app.db*`).

## Метрики

`GET /api/metrics` возвращает `successRate`, `avgProcessingMs`, `activeUsersLast7Days`, `retention`, `exports`, `totalUsers`, `totalJobs`. Эндпоинт закрыт: доступен только с токеном `METRICS_TOKEN` из `.env` — заголовок `Authorization: Bearer <токен>` (или `X-Metrics-Token`). Если `METRICS_TOKEN` не задан, эндпоинт отвечает `404`. Токен — секрет: не коммитьте его в git и не передавайте в чат.

## Безопасность

- CSP: `default-src 'self'`, без inline-скриптов, `frame-ancestors 'none'`.
- HSTS: `Strict-Transport-Security: max-age=31536000; includeSubDomains`.
- Cookie сессии: `HttpOnly; SameSite=Lax; Path=/`. Флаг `Secure` выставляется автоматически для HTTPS-запросов (в том числе через reverse-proxy с `X-Forwarded-Proto: https`) и если `APP_BASE_URL` начинается с `https://`; принудительно — `COOKIE_SECURE=1`.
- Rate limit входа и восстановления пароля (в памяти процесса, окно 15 минут): вход — 30 попыток на IP и 10 на email; «Забыли пароль?» — 10 запросов на IP и 3 на email. Сверх лимита — `429 RATE_LIMITED` с `Retry-After`. Лимиты переопределяются переменными `RATE_LIMIT_*` (см. `.env.example`).
- Ошибки express.json (тело больше 300 KB, битый JSON) отдаются как JSON без HTML-стектрейса: `413 PAYLOAD_TOO_LARGE`, `400 INVALID_INPUT`.
- Политика ПДн (экран `#/privacy`) описывает передачу данных во внешние AI-сервисы нейтрально, без указания конкретного провайдера.
- Пароли: scrypt + случайная соль. Токен сессии хранится в БД только как SHA-256.
- HTML редактора санитизируется по белому списку тегов.
- Без `GIGACHAT_CRED` внешних сетевых вызовов при обработке нет: тексты не покидают сервер.
- С ключом GigaChat текст уходит в `api.giga.chat` по HTTPS. Ключ и токен не пишутся в лог; проверка TLS-сертификатов не отключается. Если персональные данные не должны покидать сервер — не задавайте ключ или выставьте `GIGACHAT_DISABLED=1`.
- VK-бот: ключ `VK_GROUP_TOKEN` читается только из `.env`, VK API вызывается POST-запросом (токен не попадает в URL), в лог пишутся только события запуска и коды ошибок. Бот видит только метаданные `usage_log` (email, время, токены, стиль).

## Чек-лист деплоя

1. Установить Node.js 22+, выполнить `npm install --omit=dev` (pdfkit нужен только тестам).
2. Задать `.env` (порт, при необходимости `TTL_DAYS`, `DATA_DIR`).
3. Запустить `npm start` под process manager (systemd, pm2) или за reverse-proxy с HTTPS.
4. Настроить cron/планировщик на `server/cleanup-cli.js`.
5. Проверить `GET /api/health` (в том числе `ai.enabled`) и `GET /api/metrics` с токеном `METRICS_TOKEN` (`Authorization: Bearer <токен>`).
6. Проверить регистрацию с согласием, обработку текста, экспорт docx, историю.
7. При публикации по HTTPS убедиться, что `APP_BASE_URL` начинается с `https://` (тогда cookie получает `Secure` автоматически) или задать `COOKIE_SECURE=1`. Если метрики не нужны, не задавайте `METRICS_TOKEN` — эндпоинт будет отвечать `404`.
8. Если включена нейросеть: положить `certs/russian_trusted_root_ca.crt`, задать `GIGACHAT_CRED` в `.env` на сервере (вручную, не через git) и убедиться, что `.env` недоступен по HTTP.
9. Если включён VK-бот: задать `VK_GROUP_TOKEN` и `VK_GROUP_ID` в `.env` на сервере (вручную, не через git), в сообществе включить Long Poll API и событие «Входящие сообщения», проверить ответ на команду `статистика`.

## Деплой на Amvera

Для российского PaaS в проекте есть `amvera.yml` и `.node-version`.
Пошаговая инструкция — в `docs/amvera.md`. Кратко: создать приложение типа
«Приложение» → скопировать адрес из вкладки «Репозиторий» → `git remote add
amvera <адрес>` → `git push amvera main:master` → задать секреты во вкладке
«Переменные» → привязать бесплатный домен → проверить `GET /api/health`.
На Amvera `DATA_DIR` автоматически равен `/data` (постоянное хранилище), а
SQLite работает в режиме `journal_mode = DELETE` — платформа не рекомендует
WAL на сетевом диске.

## Деплой на Render

Для облачного хостинга с Node.js в проекте есть `render.yaml` (Blueprint)
и `.node-version`. Пошаговая инструкция — в `docs/render.md`. Кратко:
GitHub-репозиторий без `.env` → Render **New → Blueprint** → ввести секреты
в панели Environment → проверить `GET /api/health`. На бесплатном плане
диск эфемерный; для постоянного хранения БД нужен платный план и Persistent
Disk (`DATA_DIR=/var/data`).
