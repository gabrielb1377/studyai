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
