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
