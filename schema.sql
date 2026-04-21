-- Controla KZ — Schema PostgreSQL
-- Corre este ficheiro uma vez para criar todas as tabelas

CREATE EXTENSION IF NOT EXISTS "pgcrypto";

-- ─── Utilizadores ─────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS users (
  id            UUID          PRIMARY KEY DEFAULT gen_random_uuid(),
  email         VARCHAR(255)  UNIQUE NOT NULL,
  password_hash VARCHAR(255)  NOT NULL,
  verified      BOOLEAN       DEFAULT FALSE,
  is_active     BOOLEAN       DEFAULT TRUE,
  verify_code   VARCHAR(6),
  verify_exp    TIMESTAMPTZ,
  login_count   INTEGER       DEFAULT 0,
  last_login_at TIMESTAMPTZ,
  created_at    TIMESTAMPTZ   DEFAULT NOW()
);

-- ─── Administradores ──────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS admins (
  id            UUID          PRIMARY KEY DEFAULT gen_random_uuid(),
  email         VARCHAR(255)  UNIQUE NOT NULL,
  password_hash VARCHAR(255)  NOT NULL,
  name          VARCHAR(255)  NOT NULL,
  role          VARCHAR(20)   DEFAULT 'admin' CHECK (role IN ('owner','admin','viewer')),
  is_active     BOOLEAN       DEFAULT TRUE,
  last_login_at TIMESTAMPTZ,
  created_at    TIMESTAMPTZ   DEFAULT NOW()
);

-- ─── Configurações (1:1 com users) ────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS settings (
  user_id      UUID          PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  name         VARCHAR(255)  DEFAULT '',
  budget       NUMERIC(15,2) DEFAULT 0,
  currency     VARCHAR(5)    DEFAULT 'KZ',
  plan         VARCHAR(20)   DEFAULT 'free' CHECK (plan IN ('free','pro')),
  alert_at_50  BOOLEAN       DEFAULT TRUE,
  alert_at_70  BOOLEAN       DEFAULT TRUE,
  alert_at_90  BOOLEAN       DEFAULT TRUE,
  updated_at   TIMESTAMPTZ   DEFAULT NOW()
);

-- ─── Transacções ──────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS transactions (
  id          UUID          PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id     UUID          NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  type        VARCHAR(10)   NOT NULL CHECK (type IN ('income','expense')),
  amount      NUMERIC(15,2) NOT NULL CHECK (amount > 0),
  currency    VARCHAR(5)    DEFAULT 'KZ',
  category    VARCHAR(50),
  description TEXT,
  date        DATE          NOT NULL,
  created_at  TIMESTAMPTZ   DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_tx_user_date ON transactions(user_id, date DESC);
CREATE INDEX IF NOT EXISTS idx_tx_user_type ON transactions(user_id, type);

-- ─── Metas de poupança ────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS goals (
  id             UUID          PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id        UUID          NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  title          VARCHAR(255)  NOT NULL,
  target_amount  NUMERIC(15,2) NOT NULL,
  current_amount NUMERIC(15,2) DEFAULT 0,
  deadline       DATE,
  is_completed   BOOLEAN       DEFAULT FALSE,
  created_at     TIMESTAMPTZ   DEFAULT NOW()
);

-- ─── Conquistas ───────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS achievements (
  id             UUID         PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id        UUID         NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  achievement_id VARCHAR(50)  NOT NULL,
  label          VARCHAR(255),
  unlocked_at    TIMESTAMPTZ  DEFAULT NOW(),
  UNIQUE(user_id, achievement_id)
);

-- ─── Streak ───────────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS streaks (
  user_id   UUID    PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  current   INTEGER DEFAULT 0,
  last_date DATE
);
