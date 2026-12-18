CREATE ROLE api_service LOGIN PASSWORD 'local-api-only';
CREATE ROLE agent_service LOGIN PASSWORD 'local-agent-only';
GRANT api_service, agent_service TO CURRENT_USER;

CREATE SCHEMA app AUTHORIZATION api_service;
CREATE SCHEMA agent AUTHORIZATION agent_service;

REVOKE ALL ON SCHEMA public FROM PUBLIC;
GRANT USAGE ON SCHEMA app TO agent_service;

SET ROLE api_service;

CREATE TABLE app.tenants (
    id uuid PRIMARY KEY,
    name text NOT NULL,
    allow_cross_tenant_sharing boolean NOT NULL DEFAULT true,
    created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE app.users (
    id uuid PRIMARY KEY,
    tenant_id uuid NOT NULL REFERENCES app.tenants(id),
    email text UNIQUE,
    username text NOT NULL UNIQUE,
    public_username text UNIQUE,
    password_hash text NOT NULL,
    cognito_sub text UNIQUE,
    role text NOT NULL DEFAULT 'user' CHECK (role IN ('user', 'expert', 'admin')),
    created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE app.password_reset_tokens (
    token_hash text PRIMARY KEY,
    user_id uuid NOT NULL REFERENCES app.users(id) ON DELETE CASCADE,
    expires_at timestamptz NOT NULL,
    used_at timestamptz,
    created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE app.mail_outbox (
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

CREATE TABLE app.auth_sessions (
    token_hash text PRIMARY KEY,
    user_id uuid NOT NULL REFERENCES app.users(id) ON DELETE CASCADE,
    expires_at timestamptz NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE app.sessions (
    id uuid PRIMARY KEY,
    tenant_id uuid NOT NULL REFERENCES app.tenants(id),
    owner_id uuid NOT NULL REFERENCES app.users(id),
    client_no text NOT NULL,
    matter_no text NOT NULL,
    title text NOT NULL,
    elapsed_seconds integer NOT NULL DEFAULT 0 CHECK (elapsed_seconds >= 0),
    timer_started_at timestamptz,
    total_tokens_used integer NOT NULL DEFAULT 0 CHECK (total_tokens_used >= 0),
    version integer NOT NULL DEFAULT 1,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE app.messages (
    id uuid PRIMARY KEY,
    session_id uuid NOT NULL REFERENCES app.sessions(id) ON DELETE CASCADE,
    author_id uuid REFERENCES app.users(id),
    role text NOT NULL CHECK (role IN ('user', 'assistant', 'system')),
    content text NOT NULL,
    result jsonb,
    document_analysis jsonb,
    created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE app.documents (
    id uuid PRIMARY KEY,
    session_id uuid NOT NULL REFERENCES app.sessions(id) ON DELETE CASCADE,
    uploaded_by uuid NOT NULL REFERENCES app.users(id),
    filename text NOT NULL,
    content_type text NOT NULL DEFAULT 'application/pdf',
    size_bytes integer NOT NULL CHECK (size_bytes > 0),
    content bytea,
    object_key text UNIQUE,
    created_at timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT documents_content_location_check CHECK (content IS NOT NULL OR object_key IS NOT NULL)
);

CREATE TABLE app.shares (
    session_id uuid NOT NULL REFERENCES app.sessions(id) ON DELETE CASCADE,
    grantee_user_id uuid NOT NULL REFERENCES app.users(id) ON DELETE CASCADE,
    permission text NOT NULL CHECK (permission IN ('viewer', 'collaborator')),
    granted_by uuid NOT NULL REFERENCES app.users(id),
    created_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (session_id, grantee_user_id)
);

CREATE TABLE app.publications (
    session_id uuid PRIMARY KEY REFERENCES app.sessions(id) ON DELETE CASCADE,
    public_id uuid NOT NULL UNIQUE,
    snapshot jsonb NOT NULL,
    published_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE app.reviewer_assignments (
    session_id uuid PRIMARY KEY REFERENCES app.sessions(id) ON DELETE CASCADE,
    reviewer_id uuid NOT NULL REFERENCES app.users(id),
    assigned_by uuid NOT NULL REFERENCES app.users(id),
    assigned_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE app.reviews (
    id uuid PRIMARY KEY,
    session_id uuid NOT NULL REFERENCES app.sessions(id) ON DELETE CASCADE,
    reviewer_id uuid NOT NULL REFERENCES app.users(id),
    syntax_score integer NOT NULL CHECK (syntax_score BETWEEN 1 AND 5),
    intent_score integer NOT NULL CHECK (intent_score BETWEEN 1 AND 5),
    explanation_score integer NOT NULL CHECK (explanation_score BETWEEN 1 AND 5),
    usefulness_score integer NOT NULL CHECK (usefulness_score BETWEEN 1 AND 5),
    disposition text NOT NULL CHECK (disposition IN ('accept','minor_edit','major_edit','reject','another_strategy')),
    notes text NOT NULL DEFAULT '',
    created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE app.public_reports (
    id uuid PRIMARY KEY,
    public_id uuid NOT NULL,
    category text NOT NULL,
    details text NOT NULL DEFAULT '',
    status text NOT NULL DEFAULT 'received',
    created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE app.usage_events (
    id uuid PRIMARY KEY,
    tenant_id uuid NOT NULL,
    user_id uuid,
    event_type text NOT NULL,
    status text NOT NULL DEFAULT 'completed',
    session_id uuid,
    agent_run_id uuid,
    client_no text,
    matter_no text,
    metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
    schema_version integer NOT NULL DEFAULT 1,
    occurred_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE app.token_usage_events (
    id uuid PRIMARY KEY,
    tenant_id uuid NOT NULL,
    user_id uuid NOT NULL,
    session_id uuid,
    agent_run_id uuid,
    client_no text,
    matter_no text,
    request_kind text NOT NULL,
    provider text NOT NULL,
    model_name text NOT NULL,
    input_tokens integer CHECK (input_tokens IS NULL OR input_tokens >= 0),
    output_tokens integer CHECK (output_tokens IS NULL OR output_tokens >= 0),
    cached_tokens integer CHECK (cached_tokens IS NULL OR cached_tokens >= 0),
    total_tokens integer NOT NULL CHECK (total_tokens >= 0),
    measurement_source text NOT NULL DEFAULT 'provider_reported',
    status text NOT NULL DEFAULT 'completed',
    idempotency_key text NOT NULL UNIQUE,
    occurred_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE app.time_entries (
    id uuid PRIMARY KEY,
    tenant_id uuid NOT NULL,
    user_id uuid NOT NULL,
    session_id uuid NOT NULL,
    started_at timestamptz NOT NULL,
    stopped_at timestamptz,
    duration_seconds integer CHECK (duration_seconds IS NULL OR duration_seconds >= 0),
    stop_reason text,
    source text NOT NULL DEFAULT 'matter_timer',
    created_at timestamptz NOT NULL DEFAULT now(),
    CHECK ((stopped_at IS NULL AND duration_seconds IS NULL) OR (stopped_at IS NOT NULL AND duration_seconds IS NOT NULL))
);

CREATE TABLE app.report_audit_log (
    id uuid PRIMARY KEY,
    tenant_id uuid NOT NULL,
    administrator_id uuid NOT NULL,
    report_type text NOT NULL,
    action text NOT NULL CHECK (action IN ('view', 'export', 'denied')),
    filter_summary jsonb NOT NULL DEFAULT '{}'::jsonb,
    export_format text,
    result_status text NOT NULL DEFAULT 'completed',
    request_correlation_id uuid NOT NULL,
    occurred_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX sessions_owner_updated_idx ON app.sessions(owner_id, updated_at DESC);
CREATE INDEX sessions_owner_matter_idx ON app.sessions(owner_id, client_no, matter_no, title);
CREATE INDEX messages_session_created_idx ON app.messages(session_id, created_at);
CREATE INDEX documents_session_created_idx ON app.documents(session_id, created_at DESC);
CREATE INDEX shares_grantee_idx ON app.shares(grantee_user_id);
CREATE INDEX password_reset_user_idx ON app.password_reset_tokens(user_id, created_at DESC);
CREATE INDEX mail_outbox_recipient_idx ON app.mail_outbox(recipient, created_at DESC);
CREATE INDEX usage_events_tenant_time_idx ON app.usage_events(tenant_id, occurred_at DESC);
CREATE INDEX usage_events_user_time_idx ON app.usage_events(user_id, occurred_at DESC);
CREATE INDEX usage_events_type_time_idx ON app.usage_events(event_type, occurred_at DESC);
CREATE INDEX usage_events_matter_time_idx ON app.usage_events(tenant_id, client_no, matter_no, occurred_at DESC);
CREATE INDEX token_events_tenant_time_idx ON app.token_usage_events(tenant_id, occurred_at DESC);
CREATE INDEX token_events_user_time_idx ON app.token_usage_events(user_id, occurred_at DESC);
CREATE INDEX token_events_provider_model_idx ON app.token_usage_events(provider, model_name, occurred_at DESC);
CREATE INDEX token_events_matter_time_idx ON app.token_usage_events(tenant_id, client_no, matter_no, occurred_at DESC);
CREATE INDEX time_entries_tenant_time_idx ON app.time_entries(tenant_id, started_at DESC);
CREATE INDEX time_entries_user_time_idx ON app.time_entries(user_id, started_at DESC);
CREATE UNIQUE INDEX time_entries_one_open_session_idx ON app.time_entries(session_id) WHERE stopped_at IS NULL;
CREATE INDEX report_audit_tenant_time_idx ON app.report_audit_log(tenant_id, occurred_at DESC);

RESET ROLE;
GRANT USAGE ON SCHEMA app TO agent_service;
GRANT SELECT ON app.sessions TO agent_service;

SET ROLE agent_service;

CREATE TABLE agent.runs (
    id uuid PRIMARY KEY,
    session_id uuid NOT NULL,
    user_id uuid NOT NULL,
    objective text NOT NULL,
    strategy text NOT NULL,
    status text NOT NULL,
    result jsonb,
    error text,
    attempt_count integer NOT NULL DEFAULT 0,
    started_at timestamptz NOT NULL DEFAULT now(),
    completed_at timestamptz
);

CREATE INDEX runs_session_started_idx ON agent.runs(session_id, started_at DESC);

RESET ROLE;
