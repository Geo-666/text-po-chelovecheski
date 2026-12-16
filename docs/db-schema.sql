-- Схема БД «Текст по-человечески» (SQLite, создаётся в server/db.js)
-- Поля времени — ISO 8601 (UTC).

CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  email TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,          -- scrypt, hex
  salt TEXT NOT NULL,                   -- случайная соль, hex
  consent_at TEXT NOT NULL,             -- дата и время согласия на обработку ПДн
  consent_version TEXT NOT NULL,        -- версия текста согласия
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS sessions (
  token_hash TEXT PRIMARY KEY,          -- SHA-256 от токена из cookie
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at TEXT NOT NULL,
  expires_at TEXT NOT NULL              -- TTL 30 дней
);

CREATE TABLE IF NOT EXISTS documents (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER REFERENCES users(id) ON DELETE CASCADE,
  filename TEXT NOT NULL,
  mime TEXT NOT NULL,
  size INTEGER NOT NULL,
  content_text TEXT NOT NULL,           -- извлечённый текст (до 5 000 знаков)
  created_at TEXT NOT NULL,
  expires_at TEXT NOT NULL              -- created_at + 10 дней
);

CREATE TABLE IF NOT EXISTS processing_jobs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  style TEXT NOT NULL,                  -- natural | simple | warm | business
  original_text TEXT NOT NULL,
  result_html TEXT NOT NULL,            -- санитизированный HTML результата
  result_text TEXT NOT NULL,            -- плоский текст результата
  facts_verified INTEGER NOT NULL DEFAULT 1,   -- 0/1, результат авто-сверки
  discrepancies TEXT NOT NULL DEFAULT '[]',    -- JSON-массив расхождений
  status TEXT NOT NULL DEFAULT 'done',         -- done | error
  duration_ms INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  expires_at TEXT NOT NULL              -- created_at + 10 дней (TTL)
);
CREATE INDEX IF NOT EXISTS idx_jobs_user ON processing_jobs(user_id, created_at DESC);

-- Tombstone для состояния «Истёк срок хранения» (запись удалена по TTL)
CREATE TABLE IF NOT EXISTS expired_jobs (
  id INTEGER PRIMARY KEY,
  user_id INTEGER NOT NULL,
  expired_at TEXT NOT NULL
);

-- События аналитики: process_started, process_success, process_error,
-- export_docx, register, login, document_uploaded, job_edited, job_deleted,
-- history_cleared, account_deleted
CREATE TABLE IF NOT EXISTS analytics_events (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER,
  event TEXT NOT NULL,
  meta TEXT NOT NULL DEFAULT '{}',
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_events_name ON analytics_events(event, created_at);

-- Учёт запросов на обработку: кто, когда и сколько токенов потрачено.
-- Используется VK-ботом (команды «статистика» и «последние»).
-- Тексты запросов и документы здесь не хранятся.
CREATE TABLE IF NOT EXISTS usage_log (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER,                      -- id пользователя или NULL для гостя
  user_email TEXT,                      -- email на момент запроса или NULL
  style TEXT NOT NULL,                  -- natural | simple | warm | business
  engine TEXT NOT NULL,                 -- rules | gigachat
  tokens_prompt INTEGER NOT NULL DEFAULT 0,
  tokens_completion INTEGER NOT NULL DEFAULT 0,
  tokens_total INTEGER NOT NULL DEFAULT 0,     -- 0 для движка на правилах
  duration_ms INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_usage_created ON usage_log(created_at DESC);

-- Подписчики на автоуведомления VK-бота о каждом новом запросе.
CREATE TABLE IF NOT EXISTS vk_subscribers (
  peer_id INTEGER PRIMARY KEY,          -- диалог (пользователь или беседа)
  added_at TEXT NOT NULL
);

-- Одноразовые ссылки восстановления пароля.
-- Хранится SHA-256 от токена из письма; токен живёт 30 минут.
CREATE TABLE IF NOT EXISTS password_resets (
  token_hash TEXT PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  used_at TEXT                          -- NULL, пока ссылка не использована
);
CREATE INDEX IF NOT EXISTS idx_resets_user ON password_resets(user_id, created_at DESC);
