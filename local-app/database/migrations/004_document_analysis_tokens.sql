SET ROLE api_service;

ALTER TABLE app.sessions
    ADD COLUMN IF NOT EXISTS total_tokens_used integer NOT NULL DEFAULT 0;

ALTER TABLE app.messages
    ADD COLUMN IF NOT EXISTS document_analysis jsonb;

RESET ROLE;
