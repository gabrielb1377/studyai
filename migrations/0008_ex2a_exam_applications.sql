-- EX-2A (migration 0008): aplicações de provas publicadas, convites com hash e participantes autenticados.
CREATE TABLE IF NOT EXISTS exam_studio_applications (
  id UUID PRIMARY KEY,
  owner_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  exam_id UUID NOT NULL,
  exam_version_id UUID NOT NULL REFERENCES exam_studio_exam_versions(id) ON DELETE CASCADE,
  name TEXT NOT NULL CHECK (char_length(name) BETWEEN 3 AND 140),
  instructions TEXT NOT NULL DEFAULT '' CHECK (char_length(instructions) <= 4000),
  status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','scheduled','open','paused','closed','archived')),
  opens_at TIMESTAMPTZ,
  closes_at TIMESTAMPTZ,
  duration_minutes INTEGER CHECK (duration_minutes IS NULL OR duration_minutes BETWEEN 5 AND 480),
  max_attempts INTEGER NOT NULL DEFAULT 1 CHECK (max_attempts BETWEEN 1 AND 10),
  late_entry_policy TEXT NOT NULL DEFAULT 'block' CHECK (late_entry_policy IN ('block','allow_until_close','allow_with_full_duration')),
  reconnect_policy TEXT NOT NULL DEFAULT 'allow_resume' CHECK (reconnect_policy IN ('allow_resume','allow_resume_within_grace','single_session_lock')),
  reconnect_grace_seconds INTEGER NOT NULL DEFAULT 300 CHECK (reconnect_grace_seconds BETWEEN 0 AND 1800),
  score_visibility TEXT NOT NULL DEFAULT 'after_close' CHECK (score_visibility IN ('immediate','after_close','manual')),
  answer_key_visibility TEXT NOT NULL DEFAULT 'never' CHECK (answer_key_visibility IN ('never','after_close','manual')),
  revision INTEGER NOT NULL DEFAULT 1 CHECK (revision > 0),
  request_key TEXT NOT NULL CHECK (char_length(request_key) BETWEEN 1 AND 120),
  request_hash TEXT NOT NULL CHECK (char_length(request_hash) = 43),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  opened_at TIMESTAMPTZ,
  closed_at TIMESTAMPTZ,
  archived_at TIMESTAMPTZ,
  CHECK (opens_at IS NULL OR closes_at IS NULL OR closes_at > opens_at),
  FOREIGN KEY (owner_id, exam_id) REFERENCES exam_studio_exams(owner_id, id) ON DELETE CASCADE,
  UNIQUE (owner_id, id),
  UNIQUE (owner_id, request_key)
);
CREATE INDEX IF NOT EXISTS exam_studio_applications_owner_list
  ON exam_studio_applications (owner_id, status, updated_at DESC, id DESC);
CREATE INDEX IF NOT EXISTS exam_studio_applications_owner_exam
  ON exam_studio_applications (owner_id, exam_id, created_at DESC);

CREATE OR REPLACE FUNCTION exam_studio_validate_application_version() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog, public AS $$
BEGIN
  IF TG_OP = 'UPDATE' AND (
    NEW.owner_id IS DISTINCT FROM OLD.owner_id
    OR NEW.exam_id IS DISTINCT FROM OLD.exam_id
    OR NEW.exam_version_id IS DISTINCT FROM OLD.exam_version_id
    OR NEW.request_key IS DISTINCT FROM OLD.request_key
    OR NEW.request_hash IS DISTINCT FROM OLD.request_hash
  ) THEN
    RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Application exam version reference is immutable';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM public.exam_studio_exam_versions AS v
    WHERE v.id = NEW.exam_version_id AND v.exam_id = NEW.exam_id AND v.owner_id = NEW.owner_id
  ) THEN
    RAISE EXCEPTION USING ERRCODE = '23503', MESSAGE = 'Invalid published exam version reference';
  END IF;
  RETURN NEW;
END;
$$;

CREATE OR REPLACE TRIGGER exam_studio_application_version_guard
  BEFORE INSERT OR UPDATE OF owner_id, exam_id, exam_version_id, request_key, request_hash
  ON exam_studio_applications
  FOR EACH ROW EXECUTE FUNCTION exam_studio_validate_application_version();

CREATE TABLE IF NOT EXISTS exam_studio_application_invites (
  id UUID PRIMARY KEY,
  application_id UUID NOT NULL,
  owner_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  kind TEXT NOT NULL CHECK (kind IN ('private_invite','access_code')),
  label TEXT NOT NULL DEFAULT '' CHECK (char_length(label) <= 120),
  target_email TEXT CHECK (target_email IS NULL OR char_length(target_email) BETWEEN 3 AND 254),
  code_hash TEXT NOT NULL UNIQUE CHECK (char_length(code_hash) = 43),
  code_hint TEXT NOT NULL CHECK (char_length(code_hint) BETWEEN 4 AND 32),
  max_uses INTEGER NOT NULL DEFAULT 1 CHECK (max_uses BETWEEN 1 AND 500),
  used_count INTEGER NOT NULL DEFAULT 0 CHECK (used_count >= 0 AND used_count <= max_uses),
  expires_at TIMESTAMPTZ NOT NULL,
  revoked_at TIMESTAMPTZ,
  request_key TEXT NOT NULL CHECK (char_length(request_key) BETWEEN 1 AND 120),
  request_hash TEXT NOT NULL CHECK (char_length(request_hash) = 43),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  FOREIGN KEY (owner_id, application_id) REFERENCES exam_studio_applications(owner_id, id) ON DELETE CASCADE,
  UNIQUE (application_id, request_key),
  CHECK (
    (kind = 'private_invite' AND target_email IS NOT NULL AND max_uses = 1)
    OR (kind = 'access_code' AND target_email IS NULL)
  )
);
CREATE INDEX IF NOT EXISTS exam_studio_application_invites_app_list
  ON exam_studio_application_invites (application_id, created_at DESC, id DESC);

CREATE TABLE IF NOT EXISTS exam_studio_application_participants (
  id UUID PRIMARY KEY,
  application_id UUID NOT NULL REFERENCES exam_studio_applications(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  invite_id UUID REFERENCES exam_studio_application_invites(id) ON DELETE SET NULL,
  role TEXT NOT NULL DEFAULT 'participant' CHECK (role IN ('participant')),
  status TEXT NOT NULL CHECK (status IN ('accepted','declined','revoked')),
  accepted_at TIMESTAMPTZ,
  declined_at TIMESTAMPTZ,
  revoked_at TIMESTAMPTZ,
  revoked_by TEXT REFERENCES users(id) ON DELETE SET NULL,
  request_key TEXT NOT NULL CHECK (char_length(request_key) BETWEEN 1 AND 120),
  request_hash TEXT NOT NULL CHECK (char_length(request_hash) = 43),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (application_id, user_id),
  UNIQUE (user_id, request_key)
);
CREATE INDEX IF NOT EXISTS exam_studio_application_participants_app_status
  ON exam_studio_application_participants (application_id, status, updated_at DESC, id DESC);
CREATE INDEX IF NOT EXISTS exam_studio_application_participants_user_status
  ON exam_studio_application_participants (user_id, status, updated_at DESC);
