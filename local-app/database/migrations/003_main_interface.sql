SET ROLE api_service;

ALTER TABLE app.sessions ADD COLUMN IF NOT EXISTS client_no text;
ALTER TABLE app.sessions ADD COLUMN IF NOT EXISTS matter_no text;
ALTER TABLE app.sessions ADD COLUMN IF NOT EXISTS elapsed_seconds integer NOT NULL DEFAULT 0;
ALTER TABLE app.sessions ADD COLUMN IF NOT EXISTS timer_started_at timestamptz;

UPDATE app.sessions SET client_no = 'GENERAL' WHERE client_no IS NULL;
UPDATE app.sessions SET matter_no = 'GENERAL' WHERE matter_no IS NULL;

ALTER TABLE app.sessions ALTER COLUMN client_no SET NOT NULL;
ALTER TABLE app.sessions ALTER COLUMN matter_no SET NOT NULL;

CREATE INDEX IF NOT EXISTS sessions_owner_matter_idx
    ON app.sessions(owner_id, client_no, matter_no, title);

RESET ROLE;
