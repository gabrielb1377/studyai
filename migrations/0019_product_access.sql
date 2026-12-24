-- Configuração do produto e métricas agregáveis, sem armazenar o conteúdo dos estudos.
CREATE TABLE IF NOT EXISTS product_flags (
  name TEXT PRIMARY KEY CHECK (name IN ('arcade_boss','rewarded_ads','pro_billing','byok_managed','sponsorship','pro_trial')),
  enabled BOOLEAN NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE TABLE IF NOT EXISTS product_access (
  user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  plan TEXT NOT NULL DEFAULT 'free' CHECK (plan IN ('free','pro','team')),
  paid_until TIMESTAMPTZ,
  grace_until TIMESTAMPTZ,
  trial_started_at TIMESTAMPTZ,
  trial_until TIMESTAMPTZ,
  invite_code TEXT UNIQUE NOT NULL,
  referred_by TEXT REFERENCES users(id) ON DELETE SET NULL,
  referral_rewarded BOOLEAN NOT NULL DEFAULT FALSE,
  CHECK (user_id IS DISTINCT FROM referred_by)
);
CREATE TABLE IF NOT EXISTS product_activity (
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  day DATE NOT NULL DEFAULT CURRENT_DATE,
  activity TEXT NOT NULL CHECK (char_length(activity) BETWEEN 1 AND 32),
  count INTEGER NOT NULL DEFAULT 1 CHECK (count > 0),
  PRIMARY KEY(user_id, day, activity)
);
CREATE INDEX IF NOT EXISTS product_activity_day ON product_activity(day, activity, user_id);
