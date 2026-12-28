-- EX-3A: fundação de salas multiplayer síncronas e cronômetro autoritativo no servidor.
CREATE TABLE IF NOT EXISTS exam_studio_live_rooms (
  id UUID PRIMARY KEY,
  code TEXT NOT NULL UNIQUE CHECK (code ~ '^[2-9A-HJ-NP-Z]{6,8}$'),
  host_user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  exam_id UUID NOT NULL,
  exam_version_id UUID NOT NULL REFERENCES exam_studio_exam_versions(id) ON DELETE CASCADE,
  title TEXT NOT NULL CHECK (char_length(btrim(title)) BETWEEN 3 AND 140),
  status TEXT NOT NULL DEFAULT 'lobby'
    CHECK (status IN ('lobby', 'question_open', 'question_reveal', 'finished')),
  question_duration_seconds INTEGER NOT NULL CHECK (question_duration_seconds BETWEEN 10 AND 120),
  question_count INTEGER NOT NULL CHECK (question_count BETWEEN 1 AND 200),
  current_question_index INTEGER NOT NULL DEFAULT -1
    CHECK (current_question_index BETWEEN -1 AND 199 AND current_question_index < question_count),
  question_started_at TIMESTAMPTZ,
  question_ends_at TIMESTAMPTZ,
  revision INTEGER NOT NULL DEFAULT 1 CHECK (revision > 0),
  request_key TEXT NOT NULL CHECK (char_length(request_key) BETWEEN 1 AND 120),
  request_hash TEXT NOT NULL CHECK (char_length(request_hash) = 43),
  created_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
  started_at TIMESTAMPTZ,
  finished_at TIMESTAMPTZ,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
  UNIQUE (host_user_id, request_key),
  CHECK (
    (status = 'lobby' AND current_question_index = -1 AND question_started_at IS NULL AND question_ends_at IS NULL AND finished_at IS NULL)
    OR (status IN ('question_open', 'question_reveal') AND current_question_index >= 0 AND question_started_at IS NOT NULL AND question_ends_at IS NOT NULL AND question_ends_at > question_started_at AND finished_at IS NULL)
    OR (status = 'finished' AND finished_at IS NOT NULL)
  )
);

CREATE INDEX IF NOT EXISTS exam_studio_live_rooms_host_created_idx
  ON exam_studio_live_rooms (host_user_id, created_at DESC);

CREATE TABLE IF NOT EXISTS exam_studio_live_participants (
  id UUID PRIMARY KEY,
  room_id UUID NOT NULL REFERENCES exam_studio_live_rooms(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  display_name TEXT NOT NULL CHECK (char_length(btrim(display_name)) BETWEEN 1 AND 80),
  joined_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
  request_key TEXT NOT NULL CHECK (char_length(request_key) BETWEEN 1 AND 120),
  UNIQUE (room_id, user_id),
  UNIQUE (user_id, request_key)
);

CREATE INDEX IF NOT EXISTS exam_studio_live_participants_room_joined_idx
  ON exam_studio_live_participants (room_id, joined_at ASC, id ASC);

CREATE TABLE IF NOT EXISTS exam_studio_live_answers (
  id UUID PRIMARY KEY,
  room_id UUID NOT NULL REFERENCES exam_studio_live_rooms(id) ON DELETE CASCADE,
  participant_id UUID NOT NULL REFERENCES exam_studio_live_participants(id) ON DELETE CASCADE,
  question_index INTEGER NOT NULL CHECK (question_index >= 0),
  item_id TEXT NOT NULL CHECK (char_length(item_id) BETWEEN 1 AND 120),
  answer JSONB NOT NULL CHECK (jsonb_typeof(answer) = 'object'),
  is_correct BOOLEAN NOT NULL,
  score_units INTEGER NOT NULL CHECK (score_units >= 0),
  max_units INTEGER NOT NULL CHECK (max_units >= 1),
  submitted_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
  request_key TEXT NOT NULL CHECK (char_length(request_key) BETWEEN 1 AND 120),
  request_hash TEXT NOT NULL CHECK (char_length(request_hash) = 43),
  UNIQUE (room_id, question_index, participant_id),
  UNIQUE (participant_id, request_key)
);

CREATE INDEX IF NOT EXISTS exam_studio_live_answers_room_question_idx
  ON exam_studio_live_answers (room_id, question_index);
