SET ROLE api_service;

ALTER TABLE app.users ADD COLUMN IF NOT EXISTS cognito_sub text;
CREATE UNIQUE INDEX IF NOT EXISTS users_cognito_sub_unique_idx
    ON app.users(cognito_sub) WHERE cognito_sub IS NOT NULL;

ALTER TABLE app.documents ADD COLUMN IF NOT EXISTS object_key text;
ALTER TABLE app.documents ALTER COLUMN content DROP NOT NULL;
ALTER TABLE app.documents DROP CONSTRAINT IF EXISTS documents_content_location_check;
ALTER TABLE app.documents ADD CONSTRAINT documents_content_location_check
    CHECK (content IS NOT NULL OR object_key IS NOT NULL);
CREATE UNIQUE INDEX IF NOT EXISTS documents_object_key_unique_idx
    ON app.documents(object_key) WHERE object_key IS NOT NULL;

RESET ROLE;
