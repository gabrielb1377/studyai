-- Somente para banco descartável: apaga integralmente as trilhas EX-2C.
-- Não restaura a constraint anterior: isso exigiria apagar timestamps de envios invalidados.
DROP TABLE IF EXISTS exam_studio_integrity_reviews;
DROP TABLE IF EXISTS exam_studio_integrity_events;
DROP FUNCTION IF EXISTS exam_studio_integrity_append_only();
