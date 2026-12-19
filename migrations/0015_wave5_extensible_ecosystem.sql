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
