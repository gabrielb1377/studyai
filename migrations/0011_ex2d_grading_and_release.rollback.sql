-- EX-2D (rollback 0011): uso exclusivo em ambiente descartável.
DROP TABLE IF EXISTS exam_studio_attempt_grades;
ALTER TABLE exam_studio_application_attempts
  DROP CONSTRAINT IF EXISTS exam_studio_attempt_total_score_check;
ALTER TABLE exam_studio_application_attempts
  DROP COLUMN IF EXISTS released_by,
  DROP COLUMN IF EXISTS released_at,
  DROP COLUMN IF EXISTS max_total_score,
  DROP COLUMN IF EXISTS total_score,
  DROP COLUMN IF EXISTS grading_status;
