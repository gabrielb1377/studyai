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
