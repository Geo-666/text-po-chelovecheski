# События аналитики

Пишутся в таблицу `analytics_events` (`event`, `meta` JSON, `user_id` — id пользователя). Аналитика не ломает основной сценарий: ошибка записи игнорируется.

| Событие | Когда | `meta` |
|---------|-------|--------|
| `register` | Успешная регистрация | `{}` |

| `login` | Успешный вход | `{}` |
| `document_uploaded` | Файл docx/pdf успешно прочитан | `{ kind, size }` |
| `process_started` | Запрос на обработку прошёл валидацию | `{ style }` |
| `process_success` | Результат готов | `{ style, duration_ms, facts_verified, saved }` |
| `process_error` | Сбой обработки | `{ style, reason }` |
| `job_edited` | Сохранение правок в редакторе | `{ job_id }` |
| `job_deleted` | Удаление записи истории | `{ job_id }` |
| `history_cleared` | Очистка истории в профиле | `{ deleted }` |
| `export_docx` | Скачивание docx | `{ job_id }` |
| `account_deleted` | Удаление аккаунта | `{}` |

## Метрики (GET /api/metrics)

Эндпоинт закрыт: нужен токен `METRICS_TOKEN` из `.env` — `Authorization: Bearer <токен>` (или `X-Metrics-Token`). Если токен не задан, эндпоинт отвечает `404`.

- `successRate` — `process_success / (process_success + process_error)`; цель: отслеживать долю успешных обработок.
- `avgProcessingMs` — среднее `duration_ms` по сохранённым задачам; критерий: ≤ 60 000 мс.
- `activeUsersLast7Days` — число уникальных `user_id` с событиями за 7 дней.
- `retention` — доля пользователей, у которых события были минимум в 2 разные даты (прокси удержания).
- `totalJobs`, `exports`, `totalUsers` — объёмные счётчики.
