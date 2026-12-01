-- Rollback opcional da migration 0004 (MM-2E — Central de Feedback).
-- Remove apenas as tabelas e índices aditivos criados pela migration 0004,
-- sem tocar em usuários, sessões, quotas ou demais tabelas do StudyAI.
-- ATENÇÃO: apaga relatos de feedback e histórico de eventos existentes.
-- NÃO executar em bancos com dados reais sem snapshot confirmado, teste de
-- restauração e autorização explícita.
DROP INDEX IF EXISTS feedback_report_events_report_idx;
DROP TABLE IF EXISTS feedback_report_events;
DROP INDEX IF EXISTS feedback_reports_created_idx;
DROP INDEX IF EXISTS feedback_reports_owner_created_idx;
DROP TABLE IF EXISTS feedback_reports;
