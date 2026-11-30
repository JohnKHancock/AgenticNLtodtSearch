SET ROLE api_service;

ALTER TABLE app.users ADD COLUMN IF NOT EXISTS email text;
CREATE UNIQUE INDEX IF NOT EXISTS users_email_unique_idx ON app.users(lower(email)) WHERE email IS NOT NULL;

CREATE TABLE IF NOT EXISTS app.password_reset_tokens (
    token_hash text PRIMARY KEY,
    user_id uuid NOT NULL REFERENCES app.users(id) ON DELETE CASCADE,
    expires_at timestamptz NOT NULL,
    used_at timestamptz,
    created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS app.mail_outbox (
    id uuid PRIMARY KEY,
    recipient text NOT NULL,
    template text NOT NULL,
    subject text NOT NULL,
    body text NOT NULL,
    delivery_status text NOT NULL DEFAULT 'queued' CHECK (delivery_status IN ('queued', 'sent', 'failed')),
    provider_message_id text,
    created_at timestamptz NOT NULL DEFAULT now(),
    sent_at timestamptz
);

CREATE INDEX IF NOT EXISTS password_reset_user_idx ON app.password_reset_tokens(user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS mail_outbox_recipient_idx ON app.mail_outbox(recipient, created_at DESC);

RESET ROLE;
