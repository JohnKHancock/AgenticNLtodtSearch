import { randomUUID } from "node:crypto";
import { Router, type NextFunction, type Response } from "express";
import { authenticate } from "./auth.js";
import { pool } from "./db.js";
import type { AuthenticatedRequest } from "./types.js";
import { isAdministrator } from "./permissions.js";
import { cognitoEnabled, createManagedCognitoUser, deleteManagedCognitoUser, listManagedCognitoUsers } from "./aws.js";

type Bucket = "hour" | "day" | "month" | "year";

interface ReportQuery {
  start: Date;
  end: Date;
  bucket: Bucket;
  timeZone: string;
  userId: string | null;
  page: number;
  limit: number;
}

const router = Router();
const bucketIntervals: Record<Bucket, string> = {
  hour: "1 hour",
  day: "1 day",
  month: "1 month",
  year: "1 year",
};
const bucketFormats: Record<Bucket, string> = {
  hour: "YYYY-MM-DD HH24:00",
  day: "YYYY-MM-DD",
  month: "YYYY-MM",
  year: "YYYY",
};

function parseReportQuery(req: AuthenticatedRequest): ReportQuery {
  const now = new Date();
  const defaultStart = new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000);
  const start = new Date(typeof req.query.start === "string" ? req.query.start : defaultStart.toISOString());
  const end = new Date(typeof req.query.end === "string" ? req.query.end : now.toISOString());
  if (!Number.isFinite(start.getTime()) || !Number.isFinite(end.getTime()) || start >= end) {
    throw new Error("INVALID_RANGE");
  }
  const bucket = (["hour", "day", "month", "year"].includes(String(req.query.bucket))
    ? String(req.query.bucket)
    : "day") as Bucket;
  if (bucket === "hour" && end.getTime() - start.getTime() > 366 * 24 * 60 * 60 * 1000) {
    throw new Error("HOURLY_RANGE_TOO_LARGE");
  }
  const timeZone = typeof req.query.timeZone === "string" ? req.query.timeZone.slice(0, 64) : "America/New_York";
  try {
    new Intl.DateTimeFormat("en-US", { timeZone }).format(now);
  } catch {
    throw new Error("INVALID_TIME_ZONE");
  }
  const userId = typeof req.query.userId === "string" && /^[0-9a-f-]{36}$/i.test(req.query.userId) ? req.query.userId : null;
  const page = Math.max(1, Math.trunc(Number(req.query.page) || 1));
  const limit = Math.min(100, Math.max(10, Math.trunc(Number(req.query.limit) || 25)));
  return { start, end, bucket, timeZone, userId, page, limit };
}

async function audit(
  req: AuthenticatedRequest,
  reportType: string,
  action: "view" | "export" | "denied",
  filters: Record<string, unknown>,
  format?: string,
): Promise<void> {
  if (!req.user) return;
  await pool.query(
    `INSERT INTO app.report_audit_log
       (id, tenant_id, administrator_id, report_type, action, filter_summary, export_format, request_correlation_id)
     VALUES ($1::uuid, $2::uuid, $3::uuid, $4, $5, $6::jsonb, $7, $8::uuid)`,
    [randomUUID(), req.user.tenantId, req.user.id, reportType, action, JSON.stringify(filters), format ?? null, randomUUID()],
  );
}

async function requireAdministrator(req: AuthenticatedRequest, res: Response, next: NextFunction) {
  if (!isAdministrator(req.user?.role)) {
    await audit(req, "administration", "denied", { method: req.method, path: req.path }).catch(() => undefined);
    res.status(403).json({ error: "Administrator access is required" });
    return;
  }
  next();
}

function handleReportError(error: unknown, res: Response, next: NextFunction): void {
  const message = (error as Error).message;
  if (message === "INVALID_RANGE") res.status(400).json({ error: "Choose a valid start and end time" });
  else if (message === "HOURLY_RANGE_TOO_LARGE") res.status(400).json({ error: "Hourly reports are limited to 366 days" });
  else if (message === "INVALID_TIME_ZONE") res.status(400).json({ error: "Choose a valid time zone" });
  else next(error);
}

function asyncAdmin(handler: (req: AuthenticatedRequest, res: Response) => Promise<void>) {
  return (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    void handler(req, res).catch((error) => handleReportError(error, res, next));
  };
}

function reportFilters(query: ReportQuery): Record<string, unknown> {
  return {
    start: query.start.toISOString(), end: query.end.toISOString(), bucket: query.bucket,
    timeZone: query.timeZone, userId: query.userId,
  };
}

router.use(authenticate, requireAdministrator);

router.get("/accounts", asyncAdmin(async (_req, res) => {
  if (!cognitoEnabled) {
    res.status(409).json({ error: "Managed user administration is available only in the AWS deployment" });
    return;
  }
  res.json({ users: await listManagedCognitoUsers() });
}));

router.post("/accounts", asyncAdmin(async (req, res) => {
  if (!cognitoEnabled) {
    res.status(409).json({ error: "Managed user administration is available only in the AWS deployment" });
    return;
  }
  const username = typeof req.body?.username === "string" ? req.body.username.trim().toLowerCase() : "";
  const email = typeof req.body?.email === "string" ? req.body.email.trim().toLowerCase() : "";
  const temporaryPassword = typeof req.body?.temporaryPassword === "string" ? req.body.temporaryPassword : "";
  const role = (["user", "expert", "admin"].includes(String(req.body?.role)) ? req.body.role : "user") as "user" | "expert" | "admin";
  const validPassword = temporaryPassword.length >= 12 && /[A-Z]/.test(temporaryPassword) && /[a-z]/.test(temporaryPassword)
    && /[0-9]/.test(temporaryPassword) && /[^A-Za-z0-9]/.test(temporaryPassword);
  if (!/^[a-z][a-z0-9_-]{2,31}$/.test(username) || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || !validPassword) {
    res.status(400).json({ error: "Enter a valid email and username and a temporary password with at least 12 characters, uppercase, lowercase, number, and symbol" });
    return;
  }
  try {
    const user = await createManagedCognitoUser({ username, email, temporaryPassword, role });
    res.status(201).json({ user });
  } catch (error) {
    const failure = error as { name?: string };
    if (failure.name === "UsernameExistsException" || failure.name === "AliasExistsException") {
      res.status(409).json({ error: "That username or email address is already assigned" });
      return;
    }
    throw error;
  }
}));

router.delete("/accounts/:username", asyncAdmin(async (req, res) => {
  if (!cognitoEnabled) {
    res.status(409).json({ error: "Managed user administration is available only in the AWS deployment" });
    return;
  }
  const username = req.params.username.trim().toLowerCase();
  if (!/^[a-z][a-z0-9_-]{2,31}$/.test(username)) {
    res.status(400).json({ error: "Invalid username" });
    return;
  }
  if (username === req.user!.username.toLowerCase()) {
    res.status(400).json({ error: "You cannot delete the account currently being used" });
    return;
  }
  await deleteManagedCognitoUser(username);
  await pool.query(
    "DELETE FROM app.auth_sessions WHERE user_id IN (SELECT id FROM app.users WHERE username = $1)",
    [username],
  );
  res.status(204).end();
}));

router.get("/summary", asyncAdmin(async (req, res) => {
  const query = parseReportQuery(req);
  const result = await pool.query(
    `WITH usage AS (
       SELECT count(DISTINCT user_id)::int AS active_users,
              count(*) FILTER (WHERE event_type = 'session_created')::int AS sessions_created,
              count(*) FILTER (WHERE event_type = 'agent_request_started')::int AS agent_requests,
              count(*) FILTER (WHERE event_type = 'agent_request_completed')::int AS completed_requests,
              count(*) FILTER (WHERE event_type = 'agent_request_failed')::int AS failed_requests,
              count(*) FILTER (WHERE event_type IN ('agent_request_completed','agent_request_failed','agent_request_stopped'))::int AS terminal_requests
         FROM app.usage_events
        WHERE tenant_id = $1::uuid AND occurred_at >= $2 AND occurred_at < $3
          AND ($4::uuid IS NULL OR user_id = $4::uuid)
     ), tokens AS (
       SELECT COALESCE(sum(total_tokens), 0)::bigint AS total_tokens,
              count(DISTINCT agent_run_id) FILTER (WHERE agent_run_id IS NOT NULL AND status = 'completed')::int AS token_requests
         FROM app.token_usage_events
        WHERE tenant_id = $1::uuid AND occurred_at >= $2 AND occurred_at < $3
          AND ($4::uuid IS NULL OR user_id = $4::uuid)
     ), time_total AS (
       SELECT COALESCE(sum(GREATEST(0, extract(epoch FROM (
                LEAST(COALESCE(stopped_at, LEAST(now(), $3::timestamptz)), $3::timestamptz) - GREATEST(started_at, $2::timestamptz)
              )))), 0)::bigint AS recorded_seconds
         FROM app.time_entries
        WHERE tenant_id = $1::uuid AND started_at < $3
          AND COALESCE(stopped_at, now()) > $2
          AND ($4::uuid IS NULL OR user_id = $4::uuid)
     ), coverage AS (
       SELECT min(value) AS coverage_start FROM (
         SELECT min(occurred_at) AS value FROM app.usage_events WHERE tenant_id = $1::uuid
         UNION ALL SELECT min(occurred_at) FROM app.token_usage_events WHERE tenant_id = $1::uuid
         UNION ALL SELECT min(started_at) FROM app.time_entries WHERE tenant_id = $1::uuid
       ) dates
     )
     SELECT usage.*, tokens.total_tokens,
            CASE WHEN tokens.token_requests = 0 THEN 0 ELSE round(tokens.total_tokens::numeric / tokens.token_requests, 1) END AS average_tokens,
            time_total.recorded_seconds,
            CASE WHEN usage.active_users = 0 THEN 0 ELSE round(time_total.recorded_seconds::numeric / usage.active_users) END AS average_seconds,
            CASE WHEN usage.terminal_requests = 0 THEN 0 ELSE round(100.0 * usage.completed_requests / usage.terminal_requests, 1) END AS completion_rate,
            coverage.coverage_start
       FROM usage CROSS JOIN tokens CROSS JOIN time_total CROSS JOIN coverage`,
    [req.user!.tenantId, query.start, query.end, query.userId],
  );
  await audit(req, "summary", "view", reportFilters(query));
  res.json({ summary: result.rows[0], filters: reportFilters(query), lastRefreshed: new Date().toISOString() });
}));

router.get("/reports/usage", asyncAdmin(async (req, res) => {
  const query = parseReportQuery(req);
  const seriesParams = [req.user!.tenantId, query.start, query.end, query.timeZone, query.userId];
  const detailParams = [req.user!.tenantId, query.start, query.end, query.userId];
  const series = await pool.query(
    `SELECT (date_trunc('${query.bucket}', occurred_at AT TIME ZONE $4::text) AT TIME ZONE $4::text) AS bucket_start,
            to_char(date_trunc('${query.bucket}', occurred_at AT TIME ZONE $4::text), '${bucketFormats[query.bucket]}') AS bucket_label,
            count(*)::int AS events,
            count(DISTINCT user_id)::int AS active_users,
            count(*) FILTER (WHERE event_type = 'session_created')::int AS sessions_created,
            count(*) FILTER (WHERE event_type = 'agent_request_started')::int AS agent_requests,
            count(*) FILTER (WHERE event_type = 'agent_request_failed')::int AS failed_requests,
            count(*) FILTER (WHERE event_type = 'document_uploaded')::int AS documents_uploaded,
            count(*) FILTER (WHERE event_type = 'document_analysis_completed')::int AS document_analyses
       FROM app.usage_events
      WHERE tenant_id = $1::uuid AND occurred_at >= $2 AND occurred_at < $3
        AND ($5::uuid IS NULL OR user_id = $5::uuid)
      GROUP BY 1, 2 ORDER BY 1`, seriesParams,
  );
  const users = await pool.query(
    `SELECT u.id, u.username, u.role, count(*)::int AS events,
            count(*) FILTER (WHERE e.event_type = 'agent_request_started')::int AS agent_requests,
            count(*) FILTER (WHERE e.event_type = 'session_created')::int AS sessions_created,
            max(e.occurred_at) AS last_activity
       FROM app.usage_events e JOIN app.users u ON u.id = e.user_id
      WHERE e.tenant_id = $1::uuid AND e.occurred_at >= $2 AND e.occurred_at < $3
        AND ($4::uuid IS NULL OR e.user_id = $4::uuid)
      GROUP BY u.id, u.username, u.role ORDER BY events DESC, u.username
      LIMIT 100`, detailParams,
  );
  const eventTypes = await pool.query(
    `SELECT event_type, status, count(*)::int AS count
       FROM app.usage_events
      WHERE tenant_id = $1::uuid AND occurred_at >= $2 AND occurred_at < $3
        AND ($4::uuid IS NULL OR user_id = $4::uuid)
      GROUP BY event_type, status ORDER BY count DESC`, detailParams,
  );
  const matters = await pool.query(
    `SELECT client_no, matter_no, count(*)::int AS events,
            count(DISTINCT user_id)::int AS active_users,
            count(*) FILTER (WHERE event_type = 'agent_request_started')::int AS agent_requests,
            count(*) FILTER (WHERE event_type = 'document_analysis_completed')::int AS document_analyses,
            max(occurred_at) AS last_activity
       FROM app.usage_events
      WHERE tenant_id = $1::uuid AND occurred_at >= $2 AND occurred_at < $3
        AND ($4::uuid IS NULL OR user_id = $4::uuid)
        AND client_no IS NOT NULL AND matter_no IS NOT NULL
      GROUP BY client_no, matter_no ORDER BY events DESC, client_no, matter_no
      LIMIT 250`, detailParams,
  );
  await audit(req, "usage", "view", reportFilters(query));
  res.json({ series: series.rows, users: users.rows, matters: matters.rows, eventTypes: eventTypes.rows, filters: reportFilters(query) });
}));

router.get("/reports/tokens", asyncAdmin(async (req, res) => {
  const query = parseReportQuery(req);
  const seriesParams = [req.user!.tenantId, query.start, query.end, query.timeZone, query.userId];
  const detailParams = [req.user!.tenantId, query.start, query.end, query.userId];
  const series = await pool.query(
    `SELECT (date_trunc('${query.bucket}', occurred_at AT TIME ZONE $4::text) AT TIME ZONE $4::text) AS bucket_start,
            to_char(date_trunc('${query.bucket}', occurred_at AT TIME ZONE $4::text), '${bucketFormats[query.bucket]}') AS bucket_label,
            sum(input_tokens)::bigint AS input_tokens,
            sum(output_tokens)::bigint AS output_tokens,
            COALESCE(sum(total_tokens), 0)::bigint AS total_tokens,
            count(*)::int AS model_calls
       FROM app.token_usage_events
      WHERE tenant_id = $1::uuid AND occurred_at >= $2 AND occurred_at < $3
        AND ($5::uuid IS NULL OR user_id = $5::uuid)
      GROUP BY 1, 2 ORDER BY 1`, seriesParams,
  );
  const users = await pool.query(
    `SELECT u.id, u.username, u.role, COALESCE(sum(t.total_tokens), 0)::bigint AS total_tokens,
            count(*)::int AS model_calls, round(avg(t.total_tokens), 1) AS average_tokens,
            max(t.total_tokens)::int AS maximum_tokens
       FROM app.token_usage_events t JOIN app.users u ON u.id = t.user_id
      WHERE t.tenant_id = $1::uuid AND t.occurred_at >= $2 AND t.occurred_at < $3
        AND ($4::uuid IS NULL OR t.user_id = $4::uuid)
      GROUP BY u.id, u.username, u.role ORDER BY total_tokens DESC`, detailParams,
  );
  const models = await pool.query(
    `SELECT provider, model_name, measurement_source, COALESCE(sum(total_tokens), 0)::bigint AS total_tokens,
            count(*)::int AS model_calls,
            count(*) FILTER (WHERE input_tokens IS NULL OR output_tokens IS NULL)::int AS split_unavailable
       FROM app.token_usage_events
      WHERE tenant_id = $1::uuid AND occurred_at >= $2 AND occurred_at < $3
        AND ($4::uuid IS NULL OR user_id = $4::uuid)
      GROUP BY provider, model_name, measurement_source ORDER BY total_tokens DESC`, detailParams,
  );
  const matters = await pool.query(
    `SELECT client_no, matter_no,
            sum(input_tokens)::bigint AS input_tokens,
            sum(output_tokens)::bigint AS output_tokens,
            COALESCE(sum(total_tokens), 0)::bigint AS total_tokens,
            count(*)::int AS model_calls,
            round(avg(total_tokens), 1) AS average_tokens,
            max(total_tokens)::int AS maximum_tokens
       FROM app.token_usage_events
      WHERE tenant_id = $1::uuid AND occurred_at >= $2 AND occurred_at < $3
        AND ($4::uuid IS NULL OR user_id = $4::uuid)
        AND client_no IS NOT NULL AND matter_no IS NOT NULL
      GROUP BY client_no, matter_no ORDER BY total_tokens DESC, client_no, matter_no
      LIMIT 250`, detailParams,
  );
  await audit(req, "tokens", "view", reportFilters(query));
  res.json({ series: series.rows, users: users.rows, matters: matters.rows, models: models.rows, filters: reportFilters(query) });
}));

router.get("/reports/time", asyncAdmin(async (req, res) => {
  const query = parseReportQuery(req);
  const seriesParams = [req.user!.tenantId, query.start, query.end, query.timeZone, query.userId];
  const detailParams = [req.user!.tenantId, query.start, query.end, query.userId];
  const interval = bucketIntervals[query.bucket];
  const series = await pool.query(
    `WITH buckets AS (
       SELECT generate_series(
         date_trunc('${query.bucket}', $2::timestamptz AT TIME ZONE $4::text),
         date_trunc('${query.bucket}', ($3::timestamptz - interval '1 microsecond') AT TIME ZONE $4::text),
         interval '${interval}'
       ) AS local_start
     )
     SELECT (b.local_start AT TIME ZONE $4::text) AS bucket_start,
            to_char(b.local_start, '${bucketFormats[query.bucket]}') AS bucket_label,
            COALESCE(sum(GREATEST(0, extract(epoch FROM (
              LEAST(COALESCE(t.stopped_at, LEAST(now(), $3::timestamptz)), (b.local_start + interval '${interval}') AT TIME ZONE $4::text, $3::timestamptz)
              - GREATEST(t.started_at, b.local_start AT TIME ZONE $4::text, $2::timestamptz)
            )))), 0)::bigint AS recorded_seconds
       FROM buckets b LEFT JOIN app.time_entries t
         ON t.tenant_id = $1::uuid
        AND t.started_at < LEAST((b.local_start + interval '${interval}') AT TIME ZONE $4::text, $3::timestamptz)
        AND COALESCE(t.stopped_at, now()) > GREATEST(b.local_start AT TIME ZONE $4::text, $2::timestamptz)
        AND ($5::uuid IS NULL OR t.user_id = $5::uuid)
      GROUP BY b.local_start ORDER BY b.local_start`, seriesParams,
  );
  const users = await pool.query(
    `SELECT u.id, u.username, u.role,
            round(sum(GREATEST(0, extract(epoch FROM (
              LEAST(COALESCE(t.stopped_at, LEAST(now(), $3::timestamptz)), $3::timestamptz) - GREATEST(t.started_at, $2::timestamptz)
            ))))::numeric)::bigint AS recorded_seconds,
            count(*)::int AS timer_segments,
            count(*) FILTER (WHERE t.stopped_at IS NULL)::int AS open_segments
       FROM app.time_entries t JOIN app.users u ON u.id = t.user_id
      WHERE t.tenant_id = $1::uuid AND t.started_at < $3 AND COALESCE(t.stopped_at, now()) > $2
        AND ($4::uuid IS NULL OR t.user_id = $4::uuid)
      GROUP BY u.id, u.username, u.role ORDER BY recorded_seconds DESC`, detailParams,
  );
  const sessions = await pool.query(
    `SELECT t.session_id, u.username,
            round(sum(GREATEST(0, extract(epoch FROM (
              LEAST(COALESCE(t.stopped_at, LEAST(now(), $3::timestamptz)), $3::timestamptz) - GREATEST(t.started_at, $2::timestamptz)
            ))))::numeric)::bigint AS recorded_seconds,
            count(*)::int AS timer_segments,
            count(*) FILTER (WHERE t.stopped_at IS NULL)::int AS open_segments
       FROM app.time_entries t JOIN app.users u ON u.id = t.user_id
      WHERE t.tenant_id = $1::uuid AND t.started_at < $3 AND COALESCE(t.stopped_at, now()) > $2
        AND ($4::uuid IS NULL OR t.user_id = $4::uuid)
      GROUP BY t.session_id, u.username ORDER BY recorded_seconds DESC LIMIT 100`, detailParams,
  );
  await audit(req, "time", "view", reportFilters(query));
  res.json({ series: series.rows, users: users.rows, sessions: sessions.rows, filters: reportFilters(query) });
}));

router.get("/users", asyncAdmin(async (req, res) => {
  const users = await pool.query(
    `SELECT id, username, role, created_at
       FROM app.users WHERE tenant_id = $1::uuid ORDER BY lower(username)`,
    [req.user!.tenantId],
  );
  await audit(req, "users", "view", {});
  res.json({ users: users.rows });
}));

router.get("/users/:userId/summary", asyncAdmin(async (req, res) => {
  const query = parseReportQuery(req);
  const user = await pool.query(
    `SELECT u.id, u.username, u.role, u.created_at,
            (SELECT max(occurred_at) FROM app.usage_events WHERE user_id = u.id) AS last_activity,
            (SELECT count(*) FROM app.usage_events WHERE user_id = u.id AND event_type = 'agent_request_started' AND occurred_at >= $3 AND occurred_at < $4)::int AS agent_requests,
            (SELECT COALESCE(sum(total_tokens), 0) FROM app.token_usage_events WHERE user_id = u.id AND occurred_at >= $3 AND occurred_at < $4)::bigint AS total_tokens,
            (SELECT COALESCE(sum(GREATEST(0, extract(epoch FROM (
               LEAST(COALESCE(stopped_at, LEAST(now(), $4::timestamptz)), $4::timestamptz) - GREATEST(started_at, $3::timestamptz)
             )))), 0) FROM app.time_entries WHERE user_id = u.id AND started_at < $4 AND COALESCE(stopped_at, now()) > $3)::bigint AS recorded_seconds
       FROM app.users u WHERE u.id = $1::uuid AND u.tenant_id = $2::uuid`,
    [req.params.userId, req.user!.tenantId, query.start, query.end],
  );
  if (!user.rowCount) {
    res.status(404).json({ error: "User not found" });
    return;
  }
  await audit(req, "user_detail", "view", { ...reportFilters(query), userId: req.params.userId });
  res.json({ user: user.rows[0], filters: reportFilters(query) });
}));

router.get("/audit", asyncAdmin(async (req, res) => {
  const query = parseReportQuery(req);
  const result = await pool.query(
    `SELECT a.id, a.report_type, a.action, a.export_format, a.result_status, a.occurred_at, u.username
       FROM app.report_audit_log a JOIN app.users u ON u.id = a.administrator_id
      WHERE a.tenant_id = $1::uuid AND a.occurred_at >= $2 AND a.occurred_at < $3
      ORDER BY a.occurred_at DESC LIMIT $4 OFFSET $5`,
    [req.user!.tenantId, query.start, query.end, query.limit, (query.page - 1) * query.limit],
  );
  await audit(req, "audit", "view", reportFilters(query));
  res.json({ entries: result.rows, page: query.page, limit: query.limit });
}));

router.post("/reports/export", asyncAdmin(async (req, res) => {
  const reportType = ["usage", "tokens", "time"].includes(String(req.body?.reportType)) ? String(req.body.reportType) : "usage";
  const format = ["xlsx", "csv"].includes(String(req.body?.format)) ? String(req.body.format) : "csv";
  const filters = typeof req.body?.filters === "object" && req.body.filters ? req.body.filters : {};
  await audit(req, reportType, "export", filters, format);
  res.json({ authorized: true, auditedAt: new Date().toISOString() });
}));

export const adminRouter = router;
