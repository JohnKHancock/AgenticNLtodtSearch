SET ROLE api_service;

ALTER TABLE app.usage_events ADD COLUMN IF NOT EXISTS client_no text;
ALTER TABLE app.usage_events ADD COLUMN IF NOT EXISTS matter_no text;
ALTER TABLE app.token_usage_events ADD COLUMN IF NOT EXISTS client_no text;
ALTER TABLE app.token_usage_events ADD COLUMN IF NOT EXISTS matter_no text;

UPDATE app.usage_events e
   SET client_no = s.client_no,
       matter_no = s.matter_no
  FROM app.sessions s
 WHERE e.session_id = s.id
   AND (e.client_no IS NULL OR e.matter_no IS NULL);

UPDATE app.token_usage_events e
   SET client_no = s.client_no,
       matter_no = s.matter_no
  FROM app.sessions s
 WHERE e.session_id = s.id
   AND (e.client_no IS NULL OR e.matter_no IS NULL);

CREATE INDEX IF NOT EXISTS usage_events_matter_time_idx
    ON app.usage_events(tenant_id, client_no, matter_no, occurred_at DESC);
CREATE INDEX IF NOT EXISTS token_events_matter_time_idx
    ON app.token_usage_events(tenant_id, client_no, matter_no, occurred_at DESC);

RESET ROLE;
