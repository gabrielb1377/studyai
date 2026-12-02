-- Only for a disposable database or authorized restoration with a verified backup.
DROP TABLE IF EXISTS exam_studio_exam_versions;
DROP TABLE IF EXISTS exam_studio_exams;
DROP TABLE IF EXISTS exam_studio_question_versions;
DROP TABLE IF EXISTS exam_studio_questions;
DROP FUNCTION IF EXISTS exam_studio_validate_item_owners();
DROP FUNCTION IF EXISTS exam_studio_keep_history();
