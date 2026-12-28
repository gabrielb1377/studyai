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
