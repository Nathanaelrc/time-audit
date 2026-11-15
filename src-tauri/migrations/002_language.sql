INSERT INTO settings(key, value) VALUES('language', 'es');

CREATE TRIGGER validate_language_insert BEFORE INSERT ON settings
WHEN NEW.key = 'language' AND NEW.value NOT IN ('es', 'en')
BEGIN SELECT RAISE(ABORT, 'Invalid language preference'); END;

CREATE TRIGGER validate_language_update BEFORE UPDATE ON settings
WHEN NEW.key = 'language' AND NEW.value NOT IN ('es', 'en')
BEGIN SELECT RAISE(ABORT, 'Invalid language preference'); END;
