-- Módulos futuros (rollback 0016): uso exclusivo em ambiente descartável.
DROP TABLE IF EXISTS module_documents;
DROP TABLE IF EXISTS game_profiles;
DROP TRIGGER IF EXISTS gamification_events_immutable ON gamification_events;
DROP FUNCTION IF EXISTS gamification_events_append_only();
DROP TABLE IF EXISTS gamification_events;
