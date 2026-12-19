-- EX-3C: campeonatos encadeados de salas ao vivo e ponte pós-partida com o estudo.
CREATE TABLE IF NOT EXISTS exam_studio_live_championships (
  id UUID PRIMARY KEY,
  host_user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  title TEXT NOT NULL CHECK (char_length(btrim(title)) BETWEEN 3 AND 140),
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'finished')),
  request_key TEXT NOT NULL CHECK (char_length(request_key) BETWEEN 1 AND 120),
  request_hash TEXT NOT NULL CHECK (char_length(request_hash) = 43),
  created_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
  finished_at TIMESTAMPTZ,
  UNIQUE (host_user_id, request_key),
  CHECK ((status = 'finished') = (finished_at IS NOT NULL))
);

CREATE INDEX IF NOT EXISTS exam_studio_live_championships_host_created_idx
  ON exam_studio_live_championships (host_user_id, created_at DESC);

CREATE TABLE IF NOT EXISTS exam_studio_live_championship_rooms (
  championship_id UUID NOT NULL REFERENCES exam_studio_live_championships(id) ON DELETE CASCADE,
  room_id UUID NOT NULL REFERENCES exam_studio_live_rooms(id) ON DELETE CASCADE,
  stage_order INTEGER NOT NULL CHECK (stage_order BETWEEN 1 AND 50),
  weight_multiplier NUMERIC(4, 2) NOT NULL DEFAULT 1.0 CHECK (weight_multiplier >= 0.1 AND weight_multiplier <= 10),
  linked_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (championship_id, room_id),
  UNIQUE (room_id),
  UNIQUE (championship_id, stage_order)
);

CREATE TABLE IF NOT EXISTS exam_studio_live_study_actions (
  id UUID PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  room_id UUID NOT NULL REFERENCES exam_studio_live_rooms(id) ON DELETE CASCADE,
  action TEXT NOT NULL CHECK (action IN ('spaced_review', 'flashcards', 'tutor_context')),
  error_count INTEGER NOT NULL CHECK (error_count >= 1),
  payload JSONB NOT NULL CHECK (jsonb_typeof(payload) = 'object'),
  created_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
  UNIQUE (user_id, room_id, action)
);
