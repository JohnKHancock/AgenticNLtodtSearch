SET ROLE api_service;

CREATE TABLE IF NOT EXISTS app.documents (
    id uuid PRIMARY KEY,
    session_id uuid NOT NULL REFERENCES app.sessions(id) ON DELETE CASCADE,
    uploaded_by uuid NOT NULL REFERENCES app.users(id),
    filename text NOT NULL,
    content_type text NOT NULL DEFAULT 'application/pdf',
    size_bytes integer NOT NULL CHECK (size_bytes > 0),
    content bytea NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS documents_session_created_idx
    ON app.documents(session_id, created_at DESC);

RESET ROLE;
