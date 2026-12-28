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
