-- EX-2A (rollback 0008): uso exclusivo em ambiente descartável ou com snapshot confirmado e autorização explícita.
DROP TABLE IF EXISTS exam_studio_application_participants;
DROP TABLE IF EXISTS exam_studio_application_invites;
DROP TRIGGER IF EXISTS exam_studio_application_version_guard ON exam_studio_applications;
DROP FUNCTION IF EXISTS exam_studio_validate_application_version();
DROP TABLE IF EXISTS exam_studio_applications;
