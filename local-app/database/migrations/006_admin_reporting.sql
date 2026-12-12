SET ROLE api_service;

CREATE TABLE IF NOT EXISTS app.usage_events (
    id uuid PRIMARY KEY,
    tenant_id uuid NOT NULL,
    user_id uuid,
    event_type text NOT NULL,
    status text NOT NULL DEFAULT 'completed',
    session_id uuid,
    agent_run_id uuid,
    metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
    schema_version integer NOT NULL DEFAULT 1,
    occurred_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS app.token_usage_events (
    id uuid PRIMARY KEY,
    tenant_id uuid NOT NULL,
    user_id uuid NOT NULL,
    session_id uuid,
    agent_run_id uuid,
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

CREATE TABLE IF NOT EXISTS app.time_entries (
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

CREATE TABLE IF NOT EXISTS app.report_audit_log (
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

CREATE INDEX IF NOT EXISTS usage_events_tenant_time_idx ON app.usage_events(tenant_id, occurred_at DESC);
CREATE INDEX IF NOT EXISTS usage_events_user_time_idx ON app.usage_events(user_id, occurred_at DESC);
CREATE INDEX IF NOT EXISTS usage_events_type_time_idx ON app.usage_events(event_type, occurred_at DESC);
CREATE INDEX IF NOT EXISTS token_events_tenant_time_idx ON app.token_usage_events(tenant_id, occurred_at DESC);
CREATE INDEX IF NOT EXISTS token_events_user_time_idx ON app.token_usage_events(user_id, occurred_at DESC);
CREATE INDEX IF NOT EXISTS token_events_provider_model_idx ON app.token_usage_events(provider, model_name, occurred_at DESC);
CREATE INDEX IF NOT EXISTS time_entries_tenant_time_idx ON app.time_entries(tenant_id, started_at DESC);
CREATE INDEX IF NOT EXISTS time_entries_user_time_idx ON app.time_entries(user_id, started_at DESC);
CREATE UNIQUE INDEX IF NOT EXISTS time_entries_one_open_session_idx ON app.time_entries(session_id) WHERE stopped_at IS NULL;
CREATE INDEX IF NOT EXISTS report_audit_tenant_time_idx ON app.report_audit_log(tenant_id, occurred_at DESC);

INSERT INTO app.usage_events (id, tenant_id, user_id, event_type, status, session_id, occurred_at)
SELECT gen_random_uuid(), s.tenant_id, s.owner_id, 'session_created', 'completed', s.id, s.created_at
  FROM app.sessions s
 WHERE NOT EXISTS (
     SELECT 1 FROM app.usage_events e
      WHERE e.event_type = 'session_created' AND e.session_id = s.id
 );

-- Preserve a timer that was already running when this migration was installed.
INSERT INTO app.time_entries (id, tenant_id, user_id, session_id, started_at)
SELECT gen_random_uuid(), s.tenant_id, s.owner_id, s.id, s.timer_started_at
  FROM app.sessions s
 WHERE s.timer_started_at IS NOT NULL
   AND NOT EXISTS (
     SELECT 1 FROM app.time_entries t WHERE t.session_id = s.id AND t.stopped_at IS NULL
   );

RESET ROLE;
