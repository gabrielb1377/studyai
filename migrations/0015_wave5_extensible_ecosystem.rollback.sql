-- Onda 5 (rollback 0015): uso exclusivo em ambiente descartável.
DROP TRIGGER IF EXISTS extension_audit_logs_immutable ON extension_audit_logs;
DROP FUNCTION IF EXISTS extension_audit_logs_append_only();
DROP TABLE IF EXISTS extension_audit_logs;
DROP TABLE IF EXISTS user_installed_extensions;
DROP TABLE IF EXISTS extension_packages;
