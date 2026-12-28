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
