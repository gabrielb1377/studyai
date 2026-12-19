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
