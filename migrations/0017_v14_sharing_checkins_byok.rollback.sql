-- Rollback 0017: uso exclusivo em ambiente descartável.
DROP TABLE IF EXISTS byok_usage;
DROP TABLE IF EXISTS room_checkins;
ALTER TABLE study_rooms DROP COLUMN IF EXISTS weekly_goal;
DROP TABLE IF EXISTS share_links;
