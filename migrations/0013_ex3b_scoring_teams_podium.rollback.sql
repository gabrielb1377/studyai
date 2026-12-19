-- EX-3B (rollback 0013): uso exclusivo em ambiente descartável. Remove colunas (e restrições dependentes).
ALTER TABLE IF EXISTS exam_studio_live_answers
  DROP COLUMN IF EXISTS points_awarded,
  DROP COLUMN IF EXISTS response_time_ms;
ALTER TABLE IF EXISTS exam_studio_live_participants
  DROP COLUMN IF EXISTS total_points,
  DROP COLUMN IF EXISTS team_label,
  DROP COLUMN IF EXISTS team_key;
ALTER TABLE IF EXISTS exam_studio_live_rooms
  DROP COLUMN IF EXISTS team_count,
  DROP COLUMN IF EXISTS match_mode;
