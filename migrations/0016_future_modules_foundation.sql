-- Módulos futuros (§7.6): base de gamificação auditável, perfil de jogo versionado e documentos de módulos por conta.
CREATE TABLE IF NOT EXISTS gamification_events (
  id UUID PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  event_key TEXT NOT NULL CHECK (char_length(event_key) BETWEEN 3 AND 120),
  kind TEXT NOT NULL CHECK (kind IN (
    'flashcard_review', 'quiz_completed', 'error_resolved', 'study_session', 'exam_attempt',
    'live_room_finished', 'minigame_round', 'lab_activity', 'module_activity', 'mission_bonus'
  )),
  xp INTEGER NOT NULL CHECK (xp BETWEEN 0 AND 500),
  coins INTEGER NOT NULL CHECK (coins BETWEEN 0 AND 100),
  discipline TEXT CHECK (discipline IS NULL OR discipline ~ '^[a-z0-9][a-z0-9-]{0,39}$'),
  source_ref TEXT CHECK (source_ref IS NULL OR char_length(source_ref) <= 120),
  day DATE NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
  UNIQUE (user_id, event_key)
);

CREATE INDEX IF NOT EXISTS gamification_events_user_day_idx
  ON gamification_events (user_id, day DESC, created_at DESC);

CREATE OR REPLACE FUNCTION gamification_events_append_only() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog, public AS $$
BEGIN
  -- A cascata de exclusão da conta preserva o fluxo de privacidade existente.
  IF TG_OP = 'DELETE' AND NOT EXISTS (SELECT 1 FROM public.users WHERE id = OLD.user_id) THEN
    RETURN OLD;
  END IF;
  RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Gamification events are append-only';
END;
$$;

CREATE OR REPLACE TRIGGER gamification_events_immutable
  BEFORE UPDATE OR DELETE ON gamification_events
  FOR EACH ROW EXECUTE FUNCTION gamification_events_append_only();

CREATE TABLE IF NOT EXISTS game_profiles (
  user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  version INTEGER NOT NULL DEFAULT 1 CHECK (version >= 1),
  data JSONB NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(data) = 'object' AND octet_length(data::text) <= 16384),
  created_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp()
);

CREATE TABLE IF NOT EXISTS module_documents (
  id UUID PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  module TEXT NOT NULL CHECK (module IN (
    'sim_lens', 'sim_scenario', 'media', 'studio_academic', 'studio_domain', 'knowledge', 'creator', 'ai_mode'
  )),
  kind TEXT NOT NULL CHECK (kind ~ '^[a-z][a-z0-9_]{1,31}$'),
  title TEXT NOT NULL CHECK (char_length(btrim(title)) BETWEEN 1 AND 160),
  content JSONB NOT NULL CHECK (jsonb_typeof(content) = 'object' AND octet_length(content::text) <= 200000),
  version INTEGER NOT NULL DEFAULT 1 CHECK (version >= 1),
  created_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp()
);

CREATE INDEX IF NOT EXISTS module_documents_user_module_idx
  ON module_documents (user_id, module, updated_at DESC);
