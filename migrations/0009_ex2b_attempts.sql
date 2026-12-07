-- EX-2B: durable attempts and idempotent writes for published exam applications.
CREATE UNIQUE INDEX IF NOT EXISTS exam_studio_applications_id_version_unique
  ON exam_studio_applications (id, exam_version_id);
CREATE UNIQUE INDEX IF NOT EXISTS exam_studio_participants_id_app_user_unique
  ON exam_studio_application_participants (id, application_id, user_id);

CREATE TABLE IF NOT EXISTS exam_studio_application_attempts (
  id UUID PRIMARY KEY,
  application_id UUID NOT NULL,
  exam_version_id UUID NOT NULL,
  participant_id UUID NOT NULL,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  attempt_number INTEGER NOT NULL CHECK (attempt_number BETWEEN 1 AND 10),
  status TEXT NOT NULL DEFAULT 'in_progress'
    CHECK (status IN ('in_progress', 'submitted', 'expired', 'invalidated')),
  started_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
  deadline_at TIMESTAMPTZ,
  submitted_at TIMESTAMPTZ,
  finalized_at TIMESTAMPTZ,
  last_saved_at TIMESTAMPTZ,
  last_activity_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
  session_id TEXT NOT NULL,
  revision INTEGER NOT NULL DEFAULT 1 CHECK (revision > 0),
  answers JSONB NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(answers) = 'object'),
  start_key TEXT NOT NULL CHECK (char_length(start_key) BETWEEN 1 AND 120),
  start_hash TEXT NOT NULL CHECK (char_length(start_hash) = 43),
  FOREIGN KEY (application_id, exam_version_id)
    REFERENCES exam_studio_applications(id, exam_version_id) ON DELETE CASCADE,
  FOREIGN KEY (participant_id, application_id, user_id)
    REFERENCES exam_studio_application_participants(id, application_id, user_id) ON DELETE CASCADE,
  UNIQUE (application_id, user_id, attempt_number),
  UNIQUE (user_id, start_key),
  CHECK (deadline_at IS NULL OR deadline_at > started_at),
  CHECK ((status = 'in_progress' AND finalized_at IS NULL AND submitted_at IS NULL)
    OR (status = 'submitted' AND finalized_at IS NOT NULL AND submitted_at IS NOT NULL)
    OR (status IN ('expired', 'invalidated') AND finalized_at IS NOT NULL AND submitted_at IS NULL))
);
-- Reaplicação sobre o checkpoint local anterior de 0009, sem atribuir sessão de outra conta.
ALTER TABLE exam_studio_application_attempts
  ADD COLUMN IF NOT EXISTS last_activity_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp();
ALTER TABLE exam_studio_application_attempts
  ADD COLUMN IF NOT EXISTS session_id TEXT NOT NULL DEFAULT '';
ALTER TABLE exam_studio_application_attempts ALTER COLUMN session_id DROP DEFAULT;
CREATE UNIQUE INDEX IF NOT EXISTS exam_studio_one_open_attempt
  ON exam_studio_application_attempts (application_id, user_id) WHERE status = 'in_progress';
CREATE INDEX IF NOT EXISTS exam_studio_attempts_user_app
  ON exam_studio_application_attempts (user_id, application_id, attempt_number DESC);

CREATE TABLE IF NOT EXISTS exam_studio_attempt_operations (
  attempt_id UUID NOT NULL REFERENCES exam_studio_application_attempts(id) ON DELETE CASCADE,
  request_key TEXT NOT NULL CHECK (char_length(request_key) BETWEEN 1 AND 120),
  request_hash TEXT NOT NULL CHECK (char_length(request_hash) = 43),
  operation TEXT NOT NULL CHECK (operation IN ('save', 'submit')),
  result_revision INTEGER NOT NULL CHECK (result_revision > 0),
  created_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (attempt_id, request_key)
);
