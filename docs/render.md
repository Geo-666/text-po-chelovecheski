# Деплой на Render (Node.js)

Проект — Node.js-приложение (Express + встроенный `node:sqlite`), поэтому
для публикации подходит Render: он поддерживает Node 22 и запускает сервер
командой `npm start`.

Файлы для деплоя уже в проекте:

- `render.yaml` — Blueprint: сервис, команды сборки и запуска, health check,
  список переменных окружения. Секреты помечены `sync: false` — их значения
  вы вводите вручную в панели Render, в git они не попадают.
- `.node-version` — версия Node.js для сборки (`22`).

## Шаг 1. Подготовить репозиторий GitHub

1. В папке проекта (на компьютере) проверьте, что `.env` не попадёт в git:
   он в `.gitignore` вместе с `node_modules/`, `data/`, `*.log`, `*.zip`.
2. Создайте репозиторий на GitHub и загрузите код (без `.env`):
   ```bash
   git add .
   git status            # убедитесь, что .env и data/ не в списке
   git commit -m "Текст по-человечески"
   git branch -M main
   git remote add origin https://github.com/ВАШ_ЛОГИН/ВАШ_РЕПОЗИТОРИЙ.git
   git push -u origin main
   ```

## Шаг 2. Создать сервис в Render

1. Войдите на [render.com](https://render.com) → **New** → **Blueprint**.
2. Подключите GitHub и выберите репозиторий — Render найдёт `render.yaml`.
3. Нажмите **Apply**. Render создаст Web Service `text-po-chelovecheski`:
   - Runtime: Node, план Free, регион Frankfurt;
   - Build Command: `npm ci --omit=dev`;
   - Start Command: `npm start`;
   - Health Check Path: `/api/health`.
4. При создании Render запросит значения переменных с `sync: false`.
   Впишите их вручную в панели (или оставьте пустыми, если сервис не нужен):

   | Переменная | Что вписать |
   |---|---|
   | `GIGACHAT_CRED` | ключ GigaChat (без него работает движок на правилах) |
   | `VK_GROUP_TOKEN` | ключ доступа сообщества VK |
   | `VK_GROUP_ID` | числовой ID сообщества без минуса |
   | `SMTP_USER` | ящик Mail.ru, например `no-reply-geo@mail.ru` |
   | `SMTP_PASS` | пароль для внешних приложений Mail.ru |
   | `SMTP_FROM` | `Текст по-человечески <no-reply-geo@mail.ru>` |

   `SMTP_HOST=smtp.mail.ru`, `SMTP_PORT=465`, `SMTP_SECURE=1`,
   `GIGACHAT_MODEL=GigaChat-2`, `VK_TIMEZONE=Europe/Moscow`, `TTL_DAYS=10`
   уже заданы в `render.yaml`.

5. Нажмите **Deploy**. Сборка занимает 1–3 минуты.

## Шаг 3. Проверить результат

1. После деплоя Render покажет адрес вида
   `https://text-po-chelovecheski.onrender.com`.
2. Откройте `https://ВАШ-АДРЕС/api/health` — должен вернуться JSON:
   ```json
   {"ok":true,"ttlDays":10,"maxTextChars":10000,"maxFileBytes":1048576,"ai":{"enabled":true,"model":"GigaChat-2"}}
   ```
   `ai.enabled` зависит от того, задан ли `GIGACHAT_CRED`.
3. Откройте сам сайт — страница входа → «Регистрация» → создайте аккаунт
   (с галочкой согласия на ПДн).
4. Обработайте учебный текст, скачайте docx, проверьте историю.
5. «Забыли пароль?» → введите свой email → проверьте письмо. Ссылка в письме
   будет вести на `https://ВАШ-АДРЕС/#/reset?token=...`, потому что
   `APP_BASE_URL` автоматически берётся из `RENDER_EXTERNAL_URL`.

## Особенности бесплатного плана

- **Сон сервиса:** после 15 минут без запросов бесплатный сервис засыпает;
  первый запрос после паузы может ждать 30–60 секунд.
- **Эфемерный диск:** база SQLite (`data/app.db`) не сохраняется между
  деплоями и перезапусками. Для демонстрации это нормально — данные
  пересоздаются при старте. Если нужна история, которая не теряется:
  1. Перейдите на план **Starter** (платный).
  2. В `render.yaml` замените `plan: free` на `plan: starter`,
     раскомментируйте блок `disk` (`mountPath: /var/data`, `sizeGB: 1`).
  3. В `envVars` укажите `DATA_DIR` со значением `/var/data`.
  4. Сделайте commit и push — Render применит изменения.

## Частые проблемы

| Симптом | Причина и решение |
|---|---|
| Сборка падает на `npm ci` | В репозитории нет `package-lock.json` или он устарел. Выполните `npm install` локально и закоммитьте `package-lock.json`. |
| `Deploy failed: missing script: start` | Загружена не та папка: `package.json` должен лежать в корне репозитория. |
| Сервис запущен, но страница 502 | Смотрите логи в Render → Logs. Сервер слушает `process.env.PORT` — Render задаёт его сам, не задавайте `PORT` вручную. |
| Письма не уходят | Проверьте `SMTP_USER`, `SMTP_PASS`, `SMTP_FROM`. В логах будет `[mail] не удалось отправить письмо: <код>` без пароля. |
| `GIGACHAT_ERROR` / 502 | Проверьте ключ `GIGACHAT_CRED` и `GIGACHAT_MODEL`; без ключа уберите явный выбор нейросети. |
| VK-бот молчит | В сообществе включены Long Poll API и «Входящие сообщения»; проверьте `VK_GROUP_ID` без минуса. |

## Переменные окружения на Render

Значения задаются в панели Render: **Service → Environment**. Секреты
(`GIGACHAT_CRED`, `VK_GROUP_TOKEN`, `SMTP_PASS`) вводите только там — в
`render.yaml`, git и чат они не попадают.

`RENDER_EXTERNAL_URL` Render подставляет автоматически; `server/config.js`
использует его для `APP_BASE_URL`, если переменная не задана. Для своего
домена добавьте `APP_BASE_URL=https://ваш-домен` в Environment.
