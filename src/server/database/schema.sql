CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  email TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  email_verified_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS user_profiles (
  user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  photo_url TEXT,
  language TEXT NOT NULL DEFAULT 'pt-BR',
  theme TEXT NOT NULL DEFAULT 'system',
  preferences JSONB NOT NULL DEFAULT '{}',
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS refresh_tokens (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  token_hash TEXT NOT NULL UNIQUE,
  device_id TEXT NOT NULL,
  device_name TEXT NOT NULL,
  expires_at TIMESTAMPTZ NOT NULL,
  last_used_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  revoked_at TIMESTAMPTZ,
  family_id TEXT,
  replaced_by TEXT,
  rotated_at TIMESTAMPTZ
);
ALTER TABLE refresh_tokens ADD COLUMN IF NOT EXISTS family_id TEXT;
ALTER TABLE refresh_tokens ADD COLUMN IF NOT EXISTS replaced_by TEXT;
ALTER TABLE refresh_tokens ADD COLUMN IF NOT EXISTS rotated_at TIMESTAMPTZ;
CREATE INDEX IF NOT EXISTS refresh_tokens_user_id ON refresh_tokens(user_id);
CREATE INDEX IF NOT EXISTS refresh_tokens_user_family ON refresh_tokens(user_id, family_id) WHERE family_id IS NOT NULL;

CREATE TABLE IF NOT EXISTS account_tokens (
  token_hash TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  type TEXT NOT NULL,
  expires_at TIMESTAMPTZ NOT NULL,
  used_at TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS account_tokens_user_id ON account_tokens(user_id);

CREATE TABLE IF NOT EXISTS sync_records (
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  entity TEXT NOT NULL,
  record_id TEXT NOT NULL,
  payload JSONB,
  version BIGINT NOT NULL DEFAULT 1,
  hash TEXT NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL,
  deleted_at TIMESTAMPTZ,
  device_id TEXT NOT NULL,
  PRIMARY KEY (user_id, entity, record_id)
);

CREATE TABLE IF NOT EXISTS sync_logs (
  sequence BIGSERIAL PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  entity TEXT NOT NULL,
  record_id TEXT NOT NULL,
  operation TEXT NOT NULL,
  version BIGINT NOT NULL,
  hash TEXT NOT NULL,
  device_id TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS sync_logs_user_sequence ON sync_logs(user_id, sequence);

CREATE TABLE IF NOT EXISTS backups (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  payload JSONB NOT NULL,
  size_bytes BIGINT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS backups_user_created ON backups(user_id, created_at DESC);

CREATE TABLE IF NOT EXISTS shares (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  token TEXT NOT NULL UNIQUE,
  entity TEXT NOT NULL,
  record_id TEXT NOT NULL,
  expires_at TIMESTAMPTZ,
  revoked_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
ALTER TABLE shares ADD COLUMN IF NOT EXISTS visibility TEXT NOT NULL DEFAULT 'public';
ALTER TABLE shares ADD COLUMN IF NOT EXISTS access_level TEXT NOT NULL DEFAULT 'read';
CREATE INDEX IF NOT EXISTS shares_user_created ON shares(user_id, created_at DESC);

CREATE TABLE IF NOT EXISTS files (
  id TEXT NOT NULL,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  mime_type TEXT NOT NULL,
  hash TEXT NOT NULL,
  size_bytes BIGINT NOT NULL,
  content BYTEA,
  storage_key TEXT,
  storage_provider TEXT NOT NULL DEFAULT 'database',
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (user_id, id)
);

ALTER TABLE files ALTER COLUMN content DROP NOT NULL;
ALTER TABLE files ADD COLUMN IF NOT EXISTS storage_key TEXT;
ALTER TABLE files ADD COLUMN IF NOT EXISTS storage_provider TEXT NOT NULL DEFAULT 'database';
CREATE INDEX IF NOT EXISTS files_user_hash ON files(user_id, hash);

DO $$
DECLARE table_name TEXT;
BEGIN
  FOREACH table_name IN ARRAY ARRAY['materials','studies','workspace','mentor','learning','knowledge','flashcards','quizzes','summaries','notes']
  LOOP
    EXECUTE format('CREATE TABLE IF NOT EXISTS %I (user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE, id TEXT NOT NULL, payload JSONB, version BIGINT NOT NULL DEFAULT 1, hash TEXT NOT NULL, updated_at TIMESTAMPTZ NOT NULL, deleted_at TIMESTAMPTZ, PRIMARY KEY (user_id, id))', table_name);
  END LOOP;
END $$;

CREATE TABLE IF NOT EXISTS study_rooms (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  kind TEXT NOT NULL DEFAULT 'study' CHECK (kind IN ('study','classroom')),
  owner_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS room_members (
  room_id TEXT NOT NULL REFERENCES study_rooms(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  role TEXT NOT NULL CHECK (role IN ('admin','editor','commenter','reader')),
  joined_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (room_id,user_id)
);
CREATE INDEX IF NOT EXISTS room_members_user ON room_members(user_id);

CREATE TABLE IF NOT EXISTS room_invites (
  id TEXT PRIMARY KEY,
  room_id TEXT NOT NULL REFERENCES study_rooms(id) ON DELETE CASCADE,
  token TEXT NOT NULL UNIQUE,
  role TEXT NOT NULL CHECK (role IN ('editor','commenter','reader')),
  created_by TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  expires_at TIMESTAMPTZ,
  max_uses INTEGER NOT NULL DEFAULT 25,
  uses INTEGER NOT NULL DEFAULT 0,
  revoked_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS room_resources (
  id TEXT PRIMARY KEY,
  room_id TEXT NOT NULL REFERENCES study_rooms(id) ON DELETE CASCADE,
  type TEXT NOT NULL CHECK (type IN ('material','note','flashcards','quiz','workspace','study-plan')),
  record_id TEXT,
  title TEXT NOT NULL,
  data JSONB NOT NULL DEFAULT '{}',
  version BIGINT NOT NULL DEFAULT 1,
  created_by TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  updated_by TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS room_resources_room ON room_resources(room_id,updated_at DESC);

CREATE TABLE IF NOT EXISTS collaboration_revisions (
  id TEXT PRIMARY KEY,
  resource_id TEXT NOT NULL REFERENCES room_resources(id) ON DELETE CASCADE,
  version BIGINT NOT NULL,
  data JSONB NOT NULL,
  edited_by TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS collaboration_comments (
  id TEXT PRIMARY KEY,
  room_id TEXT NOT NULL REFERENCES study_rooms(id) ON DELETE CASCADE,
  target_type TEXT NOT NULL,
  target_id TEXT NOT NULL,
  parent_id TEXT REFERENCES collaboration_comments(id) ON DELETE CASCADE,
  anchor TEXT,
  content TEXT NOT NULL,
  author_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  deleted_at TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS collaboration_comments_target ON collaboration_comments(room_id,target_type,target_id);

CREATE TABLE IF NOT EXISTS collaboration_presence (
  room_id TEXT NOT NULL REFERENCES study_rooms(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  status TEXT NOT NULL CHECK (status IN ('studying','typing','away')),
  resource_id TEXT,
  last_seen_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (room_id,user_id)
);

CREATE TABLE IF NOT EXISTS collaboration_activity (
  id TEXT PRIMARY KEY,
  room_id TEXT NOT NULL REFERENCES study_rooms(id) ON DELETE CASCADE,
  actor_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  action TEXT NOT NULL,
  target_type TEXT NOT NULL,
  target_id TEXT,
  details JSONB NOT NULL DEFAULT '{}',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS collaboration_activity_room ON collaboration_activity(room_id,created_at DESC);

CREATE TABLE IF NOT EXISTS user_api_keys (
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  provider TEXT NOT NULL,
  encrypted_key TEXT NOT NULL,
  key_hint TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (user_id, provider)
);

CREATE TABLE IF NOT EXISTS usage_quotas (
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  date DATE NOT NULL DEFAULT CURRENT_DATE,
  minute_bucket INT NOT NULL DEFAULT 0,
  requests_count BIGINT NOT NULL DEFAULT 0,
  tokens_count BIGINT NOT NULL DEFAULT 0,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (user_id, date, minute_bucket)
);
CREATE INDEX IF NOT EXISTS usage_quotas_user_date ON usage_quotas(user_id, date);
CREATE INDEX IF NOT EXISTS usage_quotas_user_minute ON usage_quotas(user_id, minute_bucket);

CREATE TABLE IF NOT EXISTS rate_limits (
  key TEXT NOT NULL,
  window_bucket BIGINT NOT NULL,
  count BIGINT NOT NULL DEFAULT 1,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (key, window_bucket)
);
CREATE INDEX IF NOT EXISTS rate_limits_bucket ON rate_limits(window_bucket);

CREATE TABLE IF NOT EXISTS collaboration_progress (
  room_id TEXT NOT NULL REFERENCES study_rooms(id) ON DELETE CASCADE,
  resource_id TEXT NOT NULL REFERENCES room_resources(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  mode TEXT NOT NULL DEFAULT 'individual' CHECK (mode IN ('individual','group','teacher')),
  completed INTEGER NOT NULL DEFAULT 0,
  total INTEGER NOT NULL DEFAULT 0,
  score NUMERIC,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (room_id,resource_id,user_id)
);

-- Sprint 41G.2A: tentativas protegidas do Modo Prova.
-- O gabarito e as explicações vivem apenas aqui; o cliente recebe
-- questões sanitizadas e o resultado completo só após a entrega autorizada.
-- Tabela dedicada de propósito: sync_records é lido por /sync e vazaria o gabarito.
CREATE TABLE IF NOT EXISTS exam_attempts (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  status TEXT NOT NULL DEFAULT 'created' CHECK (status IN ('created','in_progress','completed')),
  title TEXT,
  questions JSONB NOT NULL,
  answers JSONB,
  score NUMERIC,
  correct_count INTEGER,
  total_count INTEGER NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  completed_at TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS exam_attempts_user_status ON exam_attempts(user_id, status);
-- Protected answers are available only to the server database role.
ALTER TABLE exam_attempts ENABLE ROW LEVEL SECURITY;

-- Lote 3A/3B: governanca de tokens/orcamento global de IA compartilhada e cotas de armazenamento.
ALTER TABLE usage_quotas ADD COLUMN IF NOT EXISTS reserved_tokens BIGINT NOT NULL DEFAULT 0;

CREATE TABLE IF NOT EXISTS ai_global_daily_budgets (
  date DATE PRIMARY KEY,
  reserved_tokens BIGINT NOT NULL DEFAULT 0 CHECK (reserved_tokens >= 0),
  consumed_tokens BIGINT NOT NULL DEFAULT 0 CHECK (consumed_tokens >= 0),
  requests_count BIGINT NOT NULL DEFAULT 0 CHECK (requests_count >= 0),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS ai_token_reservations (
  id TEXT PRIMARY KEY,
  request_id TEXT NOT NULL,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  usage_date DATE NOT NULL DEFAULT CURRENT_DATE,
  provider TEXT NOT NULL,
  model TEXT,
  credential_origin TEXT NOT NULL CHECK (credential_origin IN ('shared','byok','local')),
  reserved_tokens BIGINT NOT NULL CHECK (reserved_tokens >= 0),
  actual_input_tokens BIGINT,
  actual_output_tokens BIGINT,
  actual_total_tokens BIGINT,
  usage_source TEXT NOT NULL DEFAULT 'reserved' CHECK (usage_source IN ('reserved','provider','estimated','unknown')),
  status TEXT NOT NULL DEFAULT 'reserved' CHECK (status IN ('reserved','reconciled','failed','cancelled','expired')),
  expires_at TIMESTAMPTZ NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  reconciled_at TIMESTAMPTZ,
  UNIQUE (user_id, request_id)
);
CREATE INDEX IF NOT EXISTS ai_token_reservations_status_expires ON ai_token_reservations(status, expires_at);
CREATE INDEX IF NOT EXISTS ai_token_reservations_user_date ON ai_token_reservations(user_id, usage_date);

CREATE TABLE IF NOT EXISTS storage_reservations (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  kind TEXT NOT NULL CHECK (kind IN ('files','backups')),
  resource_id TEXT,
  reserved_bytes BIGINT NOT NULL CHECK (reserved_bytes >= 0),
  status TEXT NOT NULL DEFAULT 'reserved' CHECK (status IN ('reserved','committed','released','expired')),
  expires_at TIMESTAMPTZ NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS storage_reservations_user_kind_status ON storage_reservations(user_id, kind, status);
CREATE INDEX IF NOT EXISTS storage_reservations_expires ON storage_reservations(status, expires_at);

-- MM-2E (migration 0004): Central de Feedback autenticada, historico de relatos e triagem administrativa.
CREATE TABLE IF NOT EXISTS feedback_reports (
  id UUID PRIMARY KEY,
  owner_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  category TEXT NOT NULL CHECK (category IN ('feature','bug','content','ai','performance','interface','general')),
  title TEXT NOT NULL CHECK (char_length(title) BETWEEN 3 AND 120),
  payload JSONB NOT NULL,
  status TEXT NOT NULL DEFAULT 'received' CHECK (status IN ('received','review','planned','development','resolved','archived')),
  priority TEXT NOT NULL DEFAULT 'normal' CHECK (priority IN ('low','normal','high')),
  duplicate_of UUID REFERENCES feedback_reports(id) ON DELETE SET NULL CHECK (id <> duplicate_of),
  revision INTEGER NOT NULL DEFAULT 1,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS feedback_reports_owner_created_idx ON feedback_reports(owner_id, created_at DESC, id DESC);
CREATE INDEX IF NOT EXISTS feedback_reports_created_idx ON feedback_reports(created_at DESC, id DESC);

CREATE TABLE IF NOT EXISTS feedback_report_events (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  report_id UUID NOT NULL REFERENCES feedback_reports(id) ON DELETE CASCADE,
  actor_id TEXT REFERENCES users(id) ON DELETE SET NULL,
  previous_status TEXT NOT NULL,
  status TEXT NOT NULL,
  priority TEXT NOT NULL,
  duplicate_of UUID,
  reply TEXT NOT NULL DEFAULT '',
  private_note TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS feedback_report_events_report_idx ON feedback_report_events(report_id, id DESC);

-- EX-1A (migration 0005): autoria privada e versões imutáveis.
CREATE TABLE IF NOT EXISTS exam_studio_questions (
  id UUID PRIMARY KEY,
  owner_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  revision INTEGER NOT NULL DEFAULT 1 CHECK (revision > 0),
  archived BOOLEAN NOT NULL DEFAULT FALSE,
  draft JSONB NOT NULL CHECK (jsonb_typeof(draft) = 'object'),
  request_key TEXT NOT NULL CHECK (char_length(request_key) BETWEEN 1 AND 120),
  request_hash TEXT NOT NULL CHECK (char_length(request_hash) = 43),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (owner_id, id),
  UNIQUE (owner_id, request_key)
);
CREATE INDEX IF NOT EXISTS exam_studio_questions_owner_list
  ON exam_studio_questions (owner_id, archived, updated_at DESC, id DESC);
CREATE INDEX IF NOT EXISTS exam_studio_questions_owner_discipline
  ON exam_studio_questions (owner_id, lower(draft->>'discipline'));

CREATE TABLE IF NOT EXISTS exam_studio_question_versions (
  id UUID PRIMARY KEY,
  owner_id TEXT NOT NULL,
  question_id UUID NOT NULL,
  source_revision INTEGER NOT NULL CHECK (source_revision > 0),
  request_key TEXT NOT NULL CHECK (char_length(request_key) BETWEEN 1 AND 120),
  payload JSONB NOT NULL CHECK (jsonb_typeof(payload) = 'object'),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  FOREIGN KEY (owner_id, question_id) REFERENCES exam_studio_questions(owner_id, id) ON DELETE CASCADE,
  UNIQUE (owner_id, question_id, source_revision),
  UNIQUE (owner_id, question_id, request_key)
);

CREATE TABLE IF NOT EXISTS exam_studio_exams (
  id UUID PRIMARY KEY,
  owner_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  revision INTEGER NOT NULL DEFAULT 1 CHECK (revision > 0),
  archived BOOLEAN NOT NULL DEFAULT FALSE,
  draft JSONB NOT NULL CHECK (
    jsonb_typeof(draft) = 'object' AND draft ? 'items' AND jsonb_typeof(draft->'items') = 'array'
  ),
  request_key TEXT NOT NULL CHECK (char_length(request_key) BETWEEN 1 AND 120),
  request_hash TEXT NOT NULL CHECK (char_length(request_hash) = 43),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (owner_id, id),
  UNIQUE (owner_id, request_key)
);
CREATE INDEX IF NOT EXISTS exam_studio_exams_owner_list
  ON exam_studio_exams (owner_id, archived, updated_at DESC, id DESC);

CREATE TABLE IF NOT EXISTS exam_studio_exam_versions (
  id UUID PRIMARY KEY,
  owner_id TEXT NOT NULL,
  exam_id UUID NOT NULL,
  source_revision INTEGER NOT NULL CHECK (source_revision > 0),
  request_key TEXT NOT NULL CHECK (char_length(request_key) BETWEEN 1 AND 120),
  payload JSONB NOT NULL CHECK (
    jsonb_typeof(payload) = 'object' AND payload ? 'items' AND jsonb_typeof(payload->'items') = 'array'
  ),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  FOREIGN KEY (owner_id, exam_id) REFERENCES exam_studio_exams(owner_id, id) ON DELETE CASCADE,
  UNIQUE (owner_id, exam_id, source_revision),
  UNIQUE (owner_id, exam_id, request_key)
);

CREATE OR REPLACE FUNCTION exam_studio_validate_item_owners() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog, public AS $$
DECLARE
  items jsonb;
BEGIN
  IF TG_TABLE_NAME = 'exam_studio_exams' THEN
    items := NEW.draft->'items';
  ELSE
    items := NEW.payload->'items';
  END IF;
  IF EXISTS (
    SELECT 1 FROM jsonb_array_elements(items) AS item
    WHERE NOT EXISTS (
      SELECT 1 FROM public.exam_studio_question_versions AS version
      WHERE version.id = (item->>'questionVersionId')::uuid AND version.owner_id = NEW.owner_id
    )
  ) THEN
    RAISE EXCEPTION USING ERRCODE = '23503', MESSAGE = 'Invalid exam question version reference';
  END IF;
  RETURN NEW;
END;
$$;

CREATE OR REPLACE TRIGGER exam_studio_draft_item_owners
  BEFORE INSERT OR UPDATE OF draft, owner_id ON exam_studio_exams
  FOR EACH ROW EXECUTE FUNCTION exam_studio_validate_item_owners();
CREATE OR REPLACE TRIGGER exam_studio_version_item_owners
  BEFORE INSERT ON exam_studio_exam_versions
  FOR EACH ROW EXECUTE FUNCTION exam_studio_validate_item_owners();

CREATE OR REPLACE FUNCTION exam_studio_keep_history() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog, public AS $$
BEGIN
  -- Cascada de exclusão da conta preserva o fluxo de privacidade existente.
  IF TG_OP = 'DELETE' AND NOT EXISTS (SELECT 1 FROM public.users WHERE id = OLD.owner_id) THEN
    RETURN OLD;
  END IF;
  RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Exam Studio history is immutable';
END;
$$;

CREATE OR REPLACE TRIGGER exam_studio_question_version_history
  BEFORE UPDATE OR DELETE ON exam_studio_question_versions
  FOR EACH ROW EXECUTE FUNCTION exam_studio_keep_history();
CREATE OR REPLACE TRIGGER exam_studio_exam_version_history
  BEFORE UPDATE OR DELETE ON exam_studio_exam_versions
  FOR EACH ROW EXECUTE FUNCTION exam_studio_keep_history();
CREATE OR REPLACE TRIGGER exam_studio_question_history
  BEFORE DELETE OR UPDATE OF id, owner_id, request_key, request_hash ON exam_studio_questions
  FOR EACH ROW EXECUTE FUNCTION exam_studio_keep_history();
CREATE OR REPLACE TRIGGER exam_studio_exam_history
  BEFORE DELETE OR UPDATE OF id, owner_id, request_key, request_hash ON exam_studio_exams
  FOR EACH ROW EXECUTE FUNCTION exam_studio_keep_history();

-- EX-1D: distributed admission and retry marker with no material or provider secrets.
CREATE TABLE IF NOT EXISTS exam_studio_ai_operations (
  owner_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  operation_key TEXT NOT NULL CHECK (operation_key ~ '^[0-9a-f]{64}$'),
  fallback_keys TEXT[] NOT NULL DEFAULT '{}',
  active_until TIMESTAMPTZ NOT NULL,
  retain_until TIMESTAMPTZ NOT NULL,
  PRIMARY KEY (owner_id, operation_key),
  CHECK (active_until <= retain_until)
);
CREATE INDEX IF NOT EXISTS exam_studio_ai_operations_expiry
  ON exam_studio_ai_operations (retain_until);

-- EX-1E (migration 0007): retenção protegida de mídia vinculada a versões publicadas de provas.
CREATE TABLE IF NOT EXISTS exam_studio_published_assets (
  exam_version_id UUID NOT NULL REFERENCES exam_studio_exam_versions(id) ON DELETE CASCADE,
  owner_id TEXT NOT NULL,
  file_id TEXT NOT NULL,
  asset_hash TEXT NOT NULL CHECK (char_length(asset_hash) BETWEEN 1 AND 128),
  mime_kind TEXT NOT NULL CHECK (mime_kind IN ('image', 'audio', 'video')),
  retained_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (exam_version_id, file_id),
  FOREIGN KEY (owner_id, file_id) REFERENCES files(user_id, id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS exam_studio_published_assets_owner_file
  ON exam_studio_published_assets (owner_id, file_id);

CREATE OR REPLACE TRIGGER exam_studio_published_assets_history
  BEFORE UPDATE OR DELETE ON exam_studio_published_assets
  FOR EACH ROW EXECUTE FUNCTION exam_studio_keep_history();

CREATE OR REPLACE FUNCTION exam_studio_protect_published_files() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog, public AS $$
BEGIN
  -- Cascada de exclusão da conta preserva o fluxo de privacidade existente (LGPD).
  IF TG_OP = 'DELETE' AND NOT EXISTS (SELECT 1 FROM public.users WHERE id = OLD.user_id) THEN
    RETURN OLD;
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.exam_studio_published_assets AS asset
    WHERE asset.owner_id = OLD.user_id AND asset.file_id = OLD.id
  ) THEN
    IF TG_OP = 'DELETE' OR NEW.hash IS DISTINCT FROM OLD.hash OR NEW.mime_type IS DISTINCT FROM OLD.mime_type THEN
      RAISE EXCEPTION USING ERRCODE = '23503', MESSAGE = 'File is retained by a published exam version';
    END IF;
  END IF;
  RETURN COALESCE(NEW, OLD);
END;
$$;

CREATE OR REPLACE TRIGGER exam_studio_files_retention_guard
  BEFORE DELETE OR UPDATE OF hash, mime_type ON files
  FOR EACH ROW EXECUTE FUNCTION exam_studio_protect_published_files();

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

-- EX-2C: sinais não confiáveis e pareceres humanos, preservados em trilhas distintas.
-- Uma invalidação humana posterior ao envio preserva a data original de submissão.
ALTER TABLE exam_studio_application_attempts DROP CONSTRAINT IF EXISTS exam_studio_application_attempts_check1;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = 'exam_studio_application_attempts'::regclass AND conname = 'exam_studio_attempt_finalization_check') THEN
    ALTER TABLE exam_studio_application_attempts ADD CONSTRAINT exam_studio_attempt_finalization_check CHECK (
      (status = 'in_progress' AND finalized_at IS NULL AND submitted_at IS NULL) OR
      (status = 'submitted' AND finalized_at IS NOT NULL AND submitted_at IS NOT NULL) OR
      (status = 'expired' AND finalized_at IS NOT NULL AND submitted_at IS NULL) OR
      (status = 'invalidated' AND finalized_at IS NOT NULL)
    );
  END IF;
END $$;
CREATE TABLE IF NOT EXISTS exam_studio_integrity_events (
  id UUID PRIMARY KEY,
  attempt_id UUID NOT NULL REFERENCES exam_studio_application_attempts(id) ON DELETE CASCADE,
  event_type TEXT NOT NULL CHECK (event_type IN ('fullscreen_enter','fullscreen_exit','focus_lost','visibility_hidden')),
  client_timestamp TIMESTAMPTZ NOT NULL,
  server_recorded_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp()
);
CREATE INDEX IF NOT EXISTS exam_studio_integrity_events_attempt_time
  ON exam_studio_integrity_events (attempt_id, server_recorded_at, id);

CREATE TABLE IF NOT EXISTS exam_studio_integrity_reviews (
  id UUID PRIMARY KEY,
  attempt_id UUID NOT NULL REFERENCES exam_studio_application_attempts(id) ON DELETE CASCADE,
  reviewer_user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
  status TEXT NOT NULL CHECK (status IN ('cleared','flagged','invalidated')),
  rationale TEXT NOT NULL CHECK (char_length(btrim(rationale)) BETWEEN 1 AND 2000),
  created_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp()
);
CREATE INDEX IF NOT EXISTS exam_studio_integrity_reviews_attempt_time
  ON exam_studio_integrity_reviews (attempt_id, created_at, id);

-- Bloqueia alterações diretas; operações de cascata de exclusão da conta continuam possíveis.
CREATE OR REPLACE FUNCTION exam_studio_integrity_append_only() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog, public AS $$
BEGIN
  IF TG_OP = 'DELETE' AND pg_trigger_depth() > 1 THEN RETURN OLD; END IF;
  IF TG_OP = 'UPDATE' AND pg_trigger_depth() > 1 AND TG_TABLE_NAME = 'exam_studio_integrity_reviews'
    AND NEW.reviewer_user_id IS NULL AND OLD.reviewer_user_id IS NOT NULL
    AND (to_jsonb(NEW) - 'reviewer_user_id') = (to_jsonb(OLD) - 'reviewer_user_id') THEN RETURN NEW; END IF;
  RAISE EXCEPTION USING ERRCODE = '55000', MESSAGE = 'Integrity audit records are append-only';
END;
$$;
CREATE OR REPLACE TRIGGER exam_studio_integrity_events_append_only
  BEFORE UPDATE OR DELETE ON exam_studio_integrity_events
  FOR EACH ROW EXECUTE FUNCTION exam_studio_integrity_append_only();
CREATE OR REPLACE TRIGGER exam_studio_integrity_reviews_append_only
  BEFORE UPDATE OR DELETE ON exam_studio_integrity_reviews
  FOR EACH ROW EXECUTE FUNCTION exam_studio_integrity_append_only();

-- EX-2D: correção determinística/assistida por questão e liberação controlada de resultados.
ALTER TABLE exam_studio_application_attempts
  ADD COLUMN IF NOT EXISTS grading_status TEXT NOT NULL DEFAULT 'pending'
    CHECK (grading_status IN ('pending', 'partial', 'graded', 'released')),
  ADD COLUMN IF NOT EXISTS total_score INTEGER
    CHECK (total_score IS NULL OR total_score >= 0),
  ADD COLUMN IF NOT EXISTS max_total_score INTEGER
    CHECK (max_total_score IS NULL OR max_total_score >= 0),
  ADD COLUMN IF NOT EXISTS released_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS released_by TEXT REFERENCES users(id) ON DELETE SET NULL;

DO $$ BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'exam_studio_application_attempts'::regclass
      AND conname = 'exam_studio_attempt_total_score_check'
  ) THEN
    ALTER TABLE exam_studio_application_attempts
      ADD CONSTRAINT exam_studio_attempt_total_score_check
      CHECK (total_score IS NULL OR max_total_score IS NULL OR total_score <= max_total_score);
  END IF;
END $$;

CREATE TABLE IF NOT EXISTS exam_studio_attempt_grades (
  attempt_id UUID NOT NULL REFERENCES exam_studio_application_attempts(id) ON DELETE CASCADE,
  item_id TEXT NOT NULL CHECK (char_length(item_id) BETWEEN 1 AND 120),
  question_version_id UUID NOT NULL,
  auto_score INTEGER CHECK (auto_score IS NULL OR (auto_score >= 0 AND auto_score <= max_score)),
  ai_suggested_score INTEGER CHECK (ai_suggested_score IS NULL OR (ai_suggested_score >= 0 AND ai_suggested_score <= max_score)),
  final_score INTEGER CHECK (final_score IS NULL OR (final_score >= 0 AND final_score <= max_score)),
  max_score INTEGER NOT NULL CHECK (max_score BETWEEN 1 AND 100000),
  grading_source TEXT NOT NULL DEFAULT 'pending'
    CHECK (grading_source IN ('pending', 'deterministic', 'ai_assisted', 'manual')),
  feedback TEXT NOT NULL DEFAULT '' CHECK (char_length(feedback) <= 2000),
  ai_rationale TEXT NOT NULL DEFAULT '' CHECK (char_length(ai_rationale) <= 2000),
  reviewed_by TEXT REFERENCES users(id) ON DELETE SET NULL,
  reviewed_at TIMESTAMPTZ,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (attempt_id, item_id)
);

CREATE INDEX IF NOT EXISTS exam_studio_attempt_grades_attempt_idx
  ON exam_studio_attempt_grades (attempt_id);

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

-- EX-3B: pontuação por velocidade (tempo medido no servidor), equipes e ranking das salas ao vivo.
ALTER TABLE exam_studio_live_rooms
  ADD COLUMN IF NOT EXISTS match_mode TEXT NOT NULL DEFAULT 'individual'
    CHECK (match_mode IN ('individual', 'teams')),
  ADD COLUMN IF NOT EXISTS team_count INTEGER;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'exam_studio_live_rooms_team_config_check'
      AND conrelid = 'exam_studio_live_rooms'::regclass
  ) THEN
    ALTER TABLE exam_studio_live_rooms
      ADD CONSTRAINT exam_studio_live_rooms_team_config_check CHECK (
        (match_mode = 'individual' AND team_count IS NULL)
        OR (match_mode = 'teams' AND team_count BETWEEN 2 AND 4)
      );
  END IF;
END $$;

ALTER TABLE exam_studio_live_participants
  ADD COLUMN IF NOT EXISTS team_key TEXT
    CHECK (team_key IS NULL OR team_key IN ('team_1', 'team_2', 'team_3', 'team_4')),
  ADD COLUMN IF NOT EXISTS team_label TEXT
    CHECK (team_label IS NULL OR char_length(btrim(team_label)) BETWEEN 1 AND 40),
  ADD COLUMN IF NOT EXISTS total_points INTEGER NOT NULL DEFAULT 0
    CHECK (total_points >= 0);

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'exam_studio_live_participants_team_pair_check'
      AND conrelid = 'exam_studio_live_participants'::regclass
  ) THEN
    ALTER TABLE exam_studio_live_participants
      ADD CONSTRAINT exam_studio_live_participants_team_pair_check CHECK (
        (team_key IS NULL AND team_label IS NULL) OR (team_key IS NOT NULL AND team_label IS NOT NULL)
      );
  END IF;
END $$;

ALTER TABLE exam_studio_live_answers
  ADD COLUMN IF NOT EXISTS response_time_ms INTEGER NOT NULL DEFAULT 0
    CHECK (response_time_ms >= 0),
  ADD COLUMN IF NOT EXISTS points_awarded INTEGER NOT NULL DEFAULT 0
    CHECK (points_awarded >= 0);

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'exam_studio_live_answers_points_correct_check'
      AND conrelid = 'exam_studio_live_answers'::regclass
  ) THEN
    ALTER TABLE exam_studio_live_answers
      ADD CONSTRAINT exam_studio_live_answers_points_correct_check CHECK (is_correct OR points_awarded = 0);
  END IF;
END $$;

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

-- Onda 5 (W5-A): ecossistema extensível — pacotes por conta, instalação com permissões e trilha de auditoria append-only.
CREATE TABLE IF NOT EXISTS extension_packages (
  id UUID PRIMARY KEY,
  owner_user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  slug TEXT NOT NULL CHECK (slug ~ '^[a-z][a-z0-9-]{2,39}$'),
  version TEXT NOT NULL CHECK (version ~ '^[0-9]+\.[0-9]+\.[0-9]+$'),
  name TEXT NOT NULL CHECK (char_length(btrim(name)) BETWEEN 3 AND 80),
  description TEXT NOT NULL CHECK (char_length(description) <= 500),
  author TEXT NOT NULL CHECK (char_length(btrim(author)) BETWEEN 2 AND 80),
  license_spdx TEXT NOT NULL CHECK (char_length(license_spdx) BETWEEN 2 AND 40),
  privacy_summary TEXT NOT NULL CHECK (char_length(btrim(privacy_summary)) BETWEEN 10 AND 500),
  requested_permissions JSONB NOT NULL CHECK (jsonb_typeof(requested_permissions) = 'array'),
  manifest_json JSONB NOT NULL CHECK (jsonb_typeof(manifest_json) = 'object'),
  manifest_sha256 TEXT NOT NULL CHECK (manifest_sha256 ~ '^[0-9a-f]{64}$'),
  signature_status TEXT NOT NULL CHECK (signature_status IN ('verified', 'unsigned', 'invalid')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
  UNIQUE (owner_user_id, manifest_sha256)
);

CREATE TABLE IF NOT EXISTS user_installed_extensions (
  id UUID PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  package_id UUID NOT NULL REFERENCES extension_packages(id) ON DELETE CASCADE,
  package_slug TEXT NOT NULL CHECK (package_slug ~ '^[a-z][a-z0-9-]{2,39}$'),
  status TEXT NOT NULL DEFAULT 'disabled' CHECK (status IN ('disabled', 'enabled', 'revoked')),
  granted_permissions JSONB NOT NULL DEFAULT '{"scopes": [], "unsignedRiskAccepted": false}'::jsonb
    CHECK (jsonb_typeof(granted_permissions) = 'object'),
  approved_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
  UNIQUE (user_id, package_id),
  UNIQUE (user_id, package_slug),
  CHECK (status <> 'enabled' OR approved_at IS NOT NULL)
);

CREATE INDEX IF NOT EXISTS user_installed_extensions_user_idx
  ON user_installed_extensions (user_id, created_at DESC);

CREATE TABLE IF NOT EXISTS extension_audit_logs (
  id UUID PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  installation_id UUID NOT NULL,
  action TEXT NOT NULL CHECK (action IN (
    'install', 'approve_permissions', 'revoke_permissions', 'enable', 'disable', 'sandbox_execute', 'sandbox_blocked'
  )),
  detail JSONB NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(detail) = 'object'),
  created_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp()
);

CREATE INDEX IF NOT EXISTS extension_audit_logs_installation_idx
  ON extension_audit_logs (installation_id, created_at DESC);
CREATE INDEX IF NOT EXISTS extension_audit_logs_user_idx
  ON extension_audit_logs (user_id, created_at DESC);

CREATE OR REPLACE FUNCTION extension_audit_logs_append_only() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog, public AS $$
BEGIN
  -- A cascata de exclusão da conta preserva o fluxo de privacidade existente.
  IF TG_OP = 'DELETE' AND NOT EXISTS (SELECT 1 FROM public.users WHERE id = OLD.user_id) THEN
    RETURN OLD;
  END IF;
  RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Extension audit log is append-only';
END;
$$;

CREATE OR REPLACE TRIGGER extension_audit_logs_immutable
  BEFORE UPDATE OR DELETE ON extension_audit_logs
  FOR EACH ROW EXECUTE FUNCTION extension_audit_logs_append_only();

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

-- Busca por intervalo de datas dentro de uma sala e limpeza dos links vencidos.
CREATE INDEX IF NOT EXISTS room_checkins_room_day ON room_checkins (room_id, day) INCLUDE (user_id);
CREATE INDEX IF NOT EXISTS share_links_expiry ON share_links (expires_at);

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
