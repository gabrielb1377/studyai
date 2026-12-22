-- V1.4: links curtos de deck/simulado, check-in de sala e uso BYOK por mês.
CREATE TABLE IF NOT EXISTS share_links (
  code TEXT PRIMARY KEY,
  owner_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  kind TEXT NOT NULL CHECK (kind IN ('flashcards','quiz')),
  title TEXT NOT NULL,
  items JSONB NOT NULL,
  expires_at TIMESTAMPTZ NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS share_links_owner ON share_links(owner_id);

ALTER TABLE study_rooms ADD COLUMN IF NOT EXISTS weekly_goal INTEGER NOT NULL DEFAULT 3;
CREATE TABLE IF NOT EXISTS room_checkins (
  room_id TEXT NOT NULL REFERENCES study_rooms(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  day DATE NOT NULL,
  PRIMARY KEY (room_id,user_id,day)
);

CREATE TABLE IF NOT EXISTS byok_usage (
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  month TEXT NOT NULL,
  provider TEXT NOT NULL,
  requests INTEGER NOT NULL DEFAULT 0,
  tokens BIGINT NOT NULL DEFAULT 0,
  PRIMARY KEY (user_id,month,provider)
);
