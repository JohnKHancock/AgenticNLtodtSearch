import bcrypt from "bcryptjs";
import express, { type NextFunction, type Request, type Response } from "express";
import multer from "multer";
import { createHash, randomBytes, randomUUID } from "node:crypto";
import { authenticate, hashToken } from "./auth.js";
import { dbReady, pool } from "./db.js";
import { deliverMail } from "./mail.js";
import { canManageSession, canRead, canRunAgent } from "./permissions.js";
import { adminRouter } from "./admin.js";
import { closeTimerEntry, recordTokenUsage, recordUsageEvent } from "./reporting.js";
import type { AuthenticatedRequest, SharePermission } from "./types.js";
import { cognitoEnabled, cognitoSetNewPassword, cognitoSignIn, deletePdf, getPdf, putPdf, s3UploadsEnabled } from "./aws.js";

const app = express();
const port = Number(process.env.PORT ?? 3001);
const agentUrl = process.env.AGENT_SERVICE_URL ?? "http://agent:8000";
const collaboratorEnabled = process.env.ENABLE_COLLABORATOR === "true";
const sessionHours = Number(process.env.SESSION_TTL_HOURS ?? 8);
const persistentSessionDays = Number(process.env.PERSISTENT_SESSION_TTL_DAYS ?? 30);
const publicAppUrl = process.env.PUBLIC_APP_URL ?? "http://localhost:3000";
const internalServiceToken = process.env.INTERNAL_SERVICE_TOKEN ?? "";
const accountRecoveryEnabled = process.env.ENABLE_ACCOUNT_RECOVERY === "true";
const maxDailyRuns = Number(process.env.MAX_AGENT_RUNS_PER_USER_PER_DAY ?? 50);
const maxDailyTokens = Number(process.env.MAX_TOKENS_PER_USER_PER_DAY ?? 200_000);
const maxPdfBytes = 25 * 1024 * 1024;
const pdfUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: maxPdfBytes, files: 1, fields: 2, fieldSize: 10_000 },
  fileFilter: (_req, file, callback) => callback(null, file.mimetype === "application/pdf" && file.originalname.toLowerCase().endsWith(".pdf")),
});

if (!internalServiceToken) {
  throw new Error("INTERNAL_SERVICE_TOKEN is required");
}

app.disable("x-powered-by");
app.use(express.json({ limit: "256kb" }));
app.use((req, _res, next) => {
  if (req.url === "/api") req.url = "/";
  else if (req.url.startsWith("/api/")) req.url = req.url.slice(4);
  next();
});
app.use("/admin", adminRouter);

function asyncRoute(
  handler: (req: AuthenticatedRequest, res: Response, next: NextFunction) => Promise<void>,
) {
  return (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    void handler(req, res, next).catch(next);
  };
}

function text(value: unknown, max = 500): string {
  return typeof value === "string" ? value.trim().slice(0, max) : "";
}

function validUsername(value: string): boolean {
  return /^[a-z][a-z0-9_-]{2,31}$/.test(value);
}

function validEmail(value: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value) && value.length <= 254;
}

function safeFilename(value: string): string {
  return value.replace(/[\x00-\x1f\x7f]/g, "").replace(/[\\/]/g, "_").trim().slice(0, 240) || "document.pdf";
}

async function createAuthSession(userId: string, keepLoggedIn = false): Promise<string> {
  const token = randomBytes(32).toString("base64url");
  const ttlMs = keepLoggedIn
    ? persistentSessionDays * 24 * 60 * 60 * 1000
    : sessionHours * 60 * 60 * 1000;
  await pool.query(
    "INSERT INTO app.auth_sessions (token_hash, user_id, expires_at) VALUES ($1, $2::uuid, $3)",
    [hashToken(token), userId, new Date(Date.now() + ttlMs)],
  );
  return token;
}

async function permissionFor(sessionId: string, userId: string): Promise<SharePermission | null> {
  const result = await pool.query(
    `SELECT CASE WHEN s.owner_id = $2::uuid THEN 'owner' ELSE sh.permission END AS permission
       FROM app.sessions s
       LEFT JOIN app.shares sh ON sh.session_id = s.id AND sh.grantee_user_id = $2::uuid
      WHERE s.id = $1::uuid AND (s.owner_id = $2::uuid OR sh.grantee_user_id IS NOT NULL)`,
    [sessionId, userId],
  );
  return (result.rows[0]?.permission as SharePermission | undefined) ?? null;
}

async function analyzeStoredPdf(filename: string, content: Buffer, context: string) {
  const form = new FormData();
  form.append("context", context);
  form.append("file", new Blob([content], { type: "application/pdf" }), filename);
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 300_000);
  try {
    const response = await fetch(`${agentUrl}/agent/document-terms`, {
      method: "POST",
      headers: { "x-internal-service": internalServiceToken },
      body: form,
      signal: controller.signal,
    });
    return { response, body: await response.json().catch(() => ({})) as Record<string, unknown> };
  } finally {
    clearTimeout(timer);
  }
}

type CognitoIdentity = { subject: string; username: string; email: string; groups: string[] };

async function syncCognitoUser(identity: CognitoIdentity) {
  const role = identity.groups.includes("admins") ? "admin" : identity.groups.includes("experts") ? "expert" : "user";
  const username = identity.username.toLowerCase();
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    let result = await client.query(
      "SELECT id, tenant_id, username, public_username, role FROM app.users WHERE cognito_sub = $1 OR username = $2",
      [identity.subject, username],
    );
    if (!result.rowCount) {
      const tenantId = randomUUID();
      const userId = randomUUID();
      await client.query("INSERT INTO app.tenants (id, name) VALUES ($1::uuid, $2)", [tenantId, `${username}'s workspace`]);
      await client.query(
        `INSERT INTO app.users (id, tenant_id, email, username, password_hash, role, cognito_sub)
         VALUES ($1::uuid, $2::uuid, $3, $4, $5, $6, $7)`,
        [userId, tenantId, identity.email || null, username, await bcrypt.hash(randomBytes(32).toString("hex"), 12), role, identity.subject],
      );
      result = await client.query("SELECT id, tenant_id, username, public_username, role FROM app.users WHERE id = $1::uuid", [userId]);
    } else {
      await client.query(
        "UPDATE app.users SET cognito_sub = $1, email = COALESCE(NULLIF($2, ''), email), role = $3 WHERE id = $4::uuid",
        [identity.subject, identity.email, role, result.rows[0].id],
      );
      result.rows[0].role = role;
    }
    await client.query("COMMIT");
    return result.rows[0];
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}

async function documentBytes(row: { content?: Buffer | null; object_key?: string | null }): Promise<Buffer> {
  if (row.object_key) return getPdf(row.object_key);
  if (row.content) return row.content;
  throw new Error("Document content is unavailable");
}

async function usageQuotaExceeded(userId: string): Promise<string | null> {
  const result = await pool.query(
    `SELECT
       (SELECT count(*)::int FROM app.usage_events
         WHERE user_id = $1::uuid AND event_type IN ('agent_request_started', 'document_analysis_started')
           AND occurred_at >= date_trunc('day', now() AT TIME ZONE 'UTC')) AS runs,
       (SELECT COALESCE(sum(total_tokens), 0)::bigint FROM app.token_usage_events
         WHERE user_id = $1::uuid AND occurred_at >= date_trunc('day', now() AT TIME ZONE 'UTC')) AS tokens`,
    [userId],
  );
  if (Number(result.rows[0].runs) >= maxDailyRuns) return "Daily agent-run limit reached";
  if (Number(result.rows[0].tokens) >= maxDailyTokens) return "Daily model-token limit reached";
  return null;
}

app.get("/health", (_req, res) => res.json({ status: "ok" }));
app.get("/config", (_req, res) => res.json({ authentication: cognitoEnabled ? "cognito" : "local", registrationEnabled: !cognitoEnabled }));
app.get("/ready", async (_req, res) => {
  const ready = await dbReady();
  res.status(ready ? 200 : 503).json({ status: ready ? "ready" : "not_ready" });
});

app.post("/auth/register", asyncRoute(async (req, res) => {
  if (cognitoEnabled) {
    res.status(404).json({ error: "Accounts are created by the pilot administrator" });
    return;
  }
  const email = text(req.body?.email, 254).toLowerCase();
  const username = text(req.body?.username, 32).toLowerCase();
  const password = text(req.body?.password, 200);
  const confirmPassword = text(req.body?.confirmPassword, 200);
  const tenantName = `${username}'s workspace`;
  if (!validEmail(email) || !validUsername(username) || password.length < 12 || password !== confirmPassword) {
    res.status(400).json({ error: "Enter a valid email and username, matching passwords, and a password of at least 12 characters" });
    return;
  }
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const count = await client.query("SELECT count(*)::int AS count FROM app.users");
    const role = count.rows[0].count === 0 ? "admin" : "user";
    const tenantId = randomUUID();
    const userId = randomUUID();
    await client.query("INSERT INTO app.tenants (id, name) VALUES ($1::uuid, $2)", [tenantId, tenantName]);
    await client.query(
      "INSERT INTO app.users (id, tenant_id, email, username, password_hash, role) VALUES ($1::uuid, $2::uuid, $3, $4, $5, $6)",
      [userId, tenantId, email, username, await bcrypt.hash(password, 12), role],
    );
    await client.query("COMMIT");
    const token = await createAuthSession(userId);
    await recordUsageEvent({ tenantId, userId, eventType: "account_registered" });
    const delivery = await deliverMail(email, "welcome", "Welcome to NLtodtSearch",
      "Welcome to the NLtodtSearch Application! Brought to you by hancockai.net!",
    ).catch(() => ({ mode: "outbox" as const, status: "failed" as const }));
    res.status(201).json({ token, user: { id: userId, username, role, publicUsername: null }, emailDelivery: delivery });
  } catch (error) {
    await client.query("ROLLBACK");
    if ((error as { code?: string }).code === "23505") {
      res.status(409).json({ error: "Username or email is already registered" });
      return;
    }
    throw error;
  } finally {
    client.release();
  }
}));

app.post("/auth/login", asyncRoute(async (req, res) => {
  const identifier = text(req.body?.identifier ?? req.body?.username, 254).toLowerCase();
  const password = text(req.body?.password, 200);
  const keepLoggedIn = req.body?.keepLoggedIn === true;
  if (cognitoEnabled) {
    try {
      const signIn = await cognitoSignIn(identifier, password);
      if (signIn.challenge) {
        res.json({ challenge: "NEW_PASSWORD_REQUIRED", challengeSession: signIn.session, username: signIn.username });
        return;
      }
      const user = await syncCognitoUser(signIn.identity);
      const token = await createAuthSession(user.id, keepLoggedIn);
      await recordUsageEvent({ tenantId: user.tenant_id, userId: user.id, eventType: "sign_in" });
      res.json({ token, user: { id: user.id, username: user.username, role: user.role, publicUsername: user.public_username } });
    } catch (error) {
      const failure = error as { name?: string; message?: string };
      if (failure.name === "NotAuthorizedException" || failure.name === "UserNotFoundException") {
        res.status(401).json({ error: "Invalid username or password" });
      } else {
        console.error("Post-Cognito sign-in failure", { name: failure.name, message: failure.message });
        res.status(503).json({ error: "Your credentials were accepted, but the application could not start a session. Please try again shortly." });
      }
    }
    return;
  }
  const result = await pool.query(
    "SELECT id, tenant_id, username, public_username, role, password_hash FROM app.users WHERE username = $1 OR lower(email) = $1",
    [identifier],
  );
  const user = result.rows[0];
  if (!user || !(await bcrypt.compare(password, user.password_hash))) {
    res.status(401).json({ error: "Invalid username or password" });
    return;
  }
  const token = await createAuthSession(user.id, keepLoggedIn);
  await recordUsageEvent({ tenantId: user.tenant_id, userId: user.id, eventType: "sign_in" });
  res.json({ token, user: { id: user.id, username: user.username, role: user.role, publicUsername: user.public_username } });
}));

app.post("/auth/new-password", asyncRoute(async (req, res) => {
  if (!cognitoEnabled) {
    res.status(404).json({ error: "Temporary-password authentication is not enabled" });
    return;
  }
  const username = text(req.body?.username, 254);
  const challengeSession = text(req.body?.challengeSession, 4096);
  const newPassword = text(req.body?.newPassword, 200);
  const confirmPassword = text(req.body?.confirmPassword, 200);
  const keepLoggedIn = req.body?.keepLoggedIn === true;
  if (!username || !challengeSession || newPassword.length < 12 || newPassword !== confirmPassword) {
    res.status(400).json({ error: "Enter matching new passwords of at least 12 characters" });
    return;
  }
  try {
    const identity = await cognitoSetNewPassword(username, newPassword, challengeSession);
    const user = await syncCognitoUser(identity);
    const token = await createAuthSession(user.id, keepLoggedIn);
    await recordUsageEvent({ tenantId: user.tenant_id, userId: user.id, eventType: "first_password_changed" });
    res.json({ token, user: { id: user.id, username: user.username, role: user.role, publicUsername: user.public_username } });
  } catch {
    res.status(400).json({ error: "The temporary-password session expired or the new password does not meet policy" });
  }
}));

app.post("/auth/forgot-username", asyncRoute(async (req, res) => {
  if (!accountRecoveryEnabled) {
    res.status(404).json({ error: "Account recovery is not available in this local testing release" });
    return;
  }
  const email = text(req.body?.email, 254).toLowerCase();
  if (!validEmail(email)) {
    res.status(400).json({ error: "Enter a valid email address" });
    return;
  }
  const result = await pool.query("SELECT username FROM app.users WHERE lower(email) = $1", [email]);
  if (!result.rowCount) {
    res.json({ found: false });
    return;
  }
  res.json({ found: true, username: result.rows[0].username });
}));

app.post("/auth/forgot-password", asyncRoute(async (req, res) => {
  if (!accountRecoveryEnabled) {
    res.status(404).json({ error: "Account recovery is not available in this local testing release" });
    return;
  }
  const email = text(req.body?.email, 254).toLowerCase();
  if (!validEmail(email)) {
    res.status(400).json({ error: "Enter a valid email address" });
    return;
  }
  const result = await pool.query("SELECT id FROM app.users WHERE lower(email) = $1", [email]);
  if (!result.rowCount) {
    res.json({ found: false });
    return;
  }
  const rawToken = randomBytes(32).toString("base64url");
  await pool.query("DELETE FROM app.password_reset_tokens WHERE user_id = $1::uuid OR expires_at <= now()", [result.rows[0].id]);
  await pool.query(
    `INSERT INTO app.password_reset_tokens (token_hash, user_id, expires_at)
     VALUES ($1, $2::uuid, now() + interval '30 minutes')`,
    [hashToken(rawToken), result.rows[0].id],
  );
  const resetUrl = `${publicAppUrl}/?resetToken=${encodeURIComponent(rawToken)}`;
  const delivery = await deliverMail(
    email,
    "password_reset",
    "Reset your NLtodtSearch password",
    `Use this link within 30 minutes to reset your password:\n${resetUrl}`,
  );
  res.json({ found: true, emailDelivery: delivery });
}));

app.post("/auth/reset-password", asyncRoute(async (req, res) => {
  if (!accountRecoveryEnabled) {
    res.status(404).json({ error: "Account recovery is not available in this local testing release" });
    return;
  }
  const token = text(req.body?.token, 200);
  const password = text(req.body?.password, 200);
  const confirmPassword = text(req.body?.confirmPassword, 200);
  if (!token || password.length < 12 || password !== confirmPassword) {
    res.status(400).json({ error: "Enter matching passwords of at least 12 characters" });
    return;
  }
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const reset = await client.query(
      `SELECT user_id FROM app.password_reset_tokens
        WHERE token_hash = $1 AND used_at IS NULL AND expires_at > now() FOR UPDATE`,
      [hashToken(token)],
    );
    if (!reset.rowCount) {
      await client.query("ROLLBACK");
      res.status(400).json({ error: "This password-reset link is invalid or expired" });
      return;
    }
    await client.query("UPDATE app.users SET password_hash = $1 WHERE id = $2::uuid", [await bcrypt.hash(password, 12), reset.rows[0].user_id]);
    await client.query("UPDATE app.password_reset_tokens SET used_at = now() WHERE token_hash = $1", [hashToken(token)]);
    await client.query("DELETE FROM app.auth_sessions WHERE user_id = $1::uuid", [reset.rows[0].user_id]);
    await client.query("COMMIT");
    res.status(204).end();
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}));

app.get("/me", authenticate, asyncRoute(async (req, res) => {
  res.json({ user: req.user });
}));

app.post("/logout", authenticate, asyncRoute(async (req, res) => {
  const raw = (req.header("authorization") ?? "").slice(7);
  const activeSessionId = text(req.body?.sessionId, 50);
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    await client.query(
      `UPDATE app.time_entries
          SET stopped_at = now(),
              duration_seconds = GREATEST(0, floor(extract(epoch FROM (now() - started_at)))::integer),
              stop_reason = 'logout'
        WHERE user_id = $1::uuid AND stopped_at IS NULL`,
      [req.user!.id],
    );
    const stopped = await client.query(
      `UPDATE app.sessions
          SET elapsed_seconds = elapsed_seconds + GREATEST(0, floor(extract(epoch FROM (now() - timer_started_at)))::integer),
              timer_started_at = NULL
        WHERE owner_id = $1::uuid AND timer_started_at IS NOT NULL
        RETURNING id, client_no, matter_no, title, elapsed_seconds`,
      [req.user!.id],
    );
    let timeEntries = stopped.rows;
    if (activeSessionId && !timeEntries.some((entry) => entry.id === activeSessionId)) {
      const activeEntry = await client.query(
        "SELECT id, client_no, matter_no, title, elapsed_seconds FROM app.sessions WHERE id = $1::uuid AND owner_id = $2::uuid",
        [activeSessionId, req.user!.id],
      );
      timeEntries = [...timeEntries, ...activeEntry.rows];
    }
    await client.query("DELETE FROM app.auth_sessions WHERE token_hash = $1", [hashToken(raw)]);
    await recordUsageEvent({ tenantId: req.user!.tenantId, userId: req.user!.id, eventType: "sign_out" }, client);
    await client.query("COMMIT");
    res.json({ timeEntries });
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}));

app.get("/sessions", authenticate, asyncRoute(async (req, res) => {
  const result = await pool.query(
    `SELECT s.id, s.client_no, s.matter_no, s.title, s.owner_id, s.updated_at, s.version,
            s.elapsed_seconds, s.timer_started_at, s.total_tokens_used,
            docs.document_count, docs.document_bytes,
            CASE WHEN s.owner_id = $1::uuid THEN 'owner' ELSE sh.permission END AS permission,
            p.public_id
       FROM app.sessions s
       LEFT JOIN app.shares sh ON sh.session_id = s.id AND sh.grantee_user_id = $1::uuid
       LEFT JOIN app.publications p ON p.session_id = s.id
       LEFT JOIN LATERAL (
         SELECT count(*)::int AS document_count, COALESCE(sum(size_bytes), 0)::bigint AS document_bytes
           FROM app.documents WHERE session_id = s.id
       ) docs ON true
      WHERE s.owner_id = $1::uuid OR sh.grantee_user_id = $1::uuid
      ORDER BY lower(s.client_no), lower(s.matter_no), lower(s.title)`,
    [req.user!.id],
  );
  res.json({ sessions: result.rows });
}));

app.post("/sessions", authenticate, asyncRoute(async (req, res) => {
  const clientNo = text(req.body?.clientNo, 40);
  const matterNo = text(req.body?.matterNo, 40);
  const title = text(req.body?.title, 120);
  if (!clientNo || !matterNo || !title) {
    res.status(400).json({ error: "Client number, matter number, and session title are required" });
    return;
  }
  const id = randomUUID();
  await pool.query(
    "INSERT INTO app.sessions (id, tenant_id, owner_id, client_no, matter_no, title) VALUES ($1::uuid, $2::uuid, $3::uuid, $4, $5, $6)",
    [id, req.user!.tenantId, req.user!.id, clientNo, matterNo, title],
  );
  await recordUsageEvent({ tenantId: req.user!.tenantId, userId: req.user!.id, eventType: "session_created", sessionId: id });
  res.status(201).json({ session: { id, client_no: clientNo, matter_no: matterNo, title, permission: "owner", version: 1, elapsed_seconds: 0, timer_started_at: null, total_tokens_used: 0, document_count: 0, document_bytes: 0 } });
}));

app.get("/sessions/:id", authenticate, asyncRoute(async (req, res) => {
  const permission = await permissionFor(req.params.id, req.user!.id);
  if (!canRead(permission)) {
    res.status(404).json({ error: "Session not found" });
    return;
  }
  const session = await pool.query(
    `SELECT s.id, s.client_no, s.matter_no, s.title, s.owner_id, s.version,
            s.elapsed_seconds, s.timer_started_at, s.total_tokens_used, s.created_at, s.updated_at, p.public_id,
            docs.document_count, docs.document_bytes
       FROM app.sessions s
       LEFT JOIN app.publications p ON p.session_id = s.id
       LEFT JOIN LATERAL (
         SELECT count(*)::int AS document_count, COALESCE(sum(size_bytes), 0)::bigint AS document_bytes
           FROM app.documents WHERE session_id = s.id
       ) docs ON true
       WHERE s.id = $1::uuid`,
    [req.params.id],
  );
  const messages = await pool.query(
    "SELECT id, role, content, result, document_analysis, author_id, created_at FROM app.messages WHERE session_id = $1::uuid ORDER BY created_at",
    [req.params.id],
  );
  const shares = permission === "owner" ? await pool.query(
    `SELECT u.username, u.public_username, sh.permission, sh.created_at
       FROM app.shares sh JOIN app.users u ON u.id = sh.grantee_user_id WHERE sh.session_id = $1::uuid`,
    [req.params.id],
  ) : { rows: [] };
  const documents = await pool.query(
    "SELECT id, filename, content_type, size_bytes, created_at FROM app.documents WHERE session_id = $1::uuid ORDER BY created_at DESC",
    [req.params.id],
  );
  res.json({ session: { ...session.rows[0], permission }, messages: messages.rows, shares: shares.rows, documents: documents.rows });
}));

app.delete("/sessions/:id", authenticate, asyncRoute(async (req, res) => {
  const permission = await permissionFor(req.params.id, req.user!.id);
  if (!canManageSession(permission)) {
    res.status(403).json({ error: "Only the owner can delete a session" });
    return;
  }
  await closeTimerEntry(req.params.id, "administrative_recovery");
  await recordUsageEvent({ tenantId: req.user!.tenantId, userId: req.user!.id, eventType: "session_deleted", sessionId: req.params.id });
  const objects = await pool.query("SELECT object_key FROM app.documents WHERE session_id = $1::uuid AND object_key IS NOT NULL", [req.params.id]);
  await pool.query("DELETE FROM app.sessions WHERE id = $1::uuid", [req.params.id]);
  await Promise.all(objects.rows.map((row) => deletePdf(row.object_key)));
  res.status(204).end();
}));

app.post("/sessions/:id/clear", authenticate, asyncRoute(async (req, res) => {
  const permission = await permissionFor(req.params.id, req.user!.id);
  if (!canManageSession(permission)) {
    res.status(403).json({ error: "Only the owner can clear a session" });
    return;
  }
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    await client.query("DELETE FROM app.messages WHERE session_id = $1::uuid", [req.params.id]);
    await client.query(
      "UPDATE app.sessions SET total_tokens_used = 0, updated_at = now(), version = version + 1 WHERE id = $1::uuid",
      [req.params.id],
    );
    await recordUsageEvent({ tenantId: req.user!.tenantId, userId: req.user!.id, eventType: "session_cleared", sessionId: req.params.id }, client);
    await client.query("COMMIT");
    res.status(204).end();
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}));

app.post("/sessions/:id/timer/:action", authenticate, asyncRoute(async (req, res) => {
  const permission = await permissionFor(req.params.id, req.user!.id);
  if (!canManageSession(permission)) {
    res.status(403).json({ error: "Only the owner can manage the billing timer" });
    return;
  }
  const action = req.params.action;
  if (!['start', 'stop', 'reset'].includes(action)) {
    res.status(400).json({ error: "Timer action must be start, stop, or reset" });
    return;
  }
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    if (action === "start") {
    await client.query(
      "UPDATE app.sessions SET timer_started_at = COALESCE(timer_started_at, now()) WHERE id = $1::uuid",
      [req.params.id],
    );
    await client.query(
      `INSERT INTO app.time_entries (id, tenant_id, user_id, session_id, started_at)
       VALUES ($1::uuid, $2::uuid, $3::uuid, $4::uuid, now())
       ON CONFLICT (session_id) WHERE stopped_at IS NULL DO NOTHING`,
      [randomUUID(), req.user!.tenantId, req.user!.id, req.params.id],
    );
    } else if (action === "stop") {
    await closeTimerEntry(req.params.id, "stop", client);
    await client.query(
      `UPDATE app.sessions
          SET elapsed_seconds = elapsed_seconds + CASE WHEN timer_started_at IS NULL THEN 0
              ELSE GREATEST(0, floor(extract(epoch FROM (now() - timer_started_at)))::integer) END,
              timer_started_at = NULL
        WHERE id = $1::uuid`,
      [req.params.id],
    );
    } else {
    await closeTimerEntry(req.params.id, "reset", client);
    await client.query(
      "UPDATE app.sessions SET elapsed_seconds = 0, timer_started_at = NULL WHERE id = $1::uuid",
      [req.params.id],
    );
    }
    await recordUsageEvent({ tenantId: req.user!.tenantId, userId: req.user!.id, eventType: `timer_${action}`, sessionId: req.params.id }, client);
    const result = await client.query(
      "SELECT elapsed_seconds, timer_started_at FROM app.sessions WHERE id = $1::uuid",
      [req.params.id],
    );
    await client.query("COMMIT");
    res.json({ timer: result.rows[0] });
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}));

app.post("/sessions/:id/run", authenticate, asyncRoute(async (req, res) => {
  const permission = await permissionFor(req.params.id, req.user!.id);
  if (!canRunAgent(permission, collaboratorEnabled)) {
    res.status(403).json({ error: "This permission cannot invoke the agent" });
    return;
  }
  const quotaError = await usageQuotaExceeded(req.user!.id);
  if (quotaError) {
    res.status(429).json({ error: quotaError });
    return;
  }
  const objective = text(req.body?.objective, 10_000);
  const documentId = text(req.body?.documentId, 50);
  const strategy = ["precise", "balanced", "broad", "compare"].includes(req.body?.strategy) ? req.body.strategy : "balanced";
  if (!objective) {
    res.status(400).json({ error: "Objective is required" });
    return;
  }
  let storedDocument: { filename: string; content: Buffer } | null = null;
  if (documentId) {
    const stored = await pool.query(
      "SELECT filename, content, object_key FROM app.documents WHERE id = $1::uuid AND session_id = $2::uuid",
      [documentId, req.params.id],
    );
    if (!stored.rowCount) {
      res.status(404).json({ error: "The selected PDF was not found in this session" });
      return;
    }
    storedDocument = { filename: stored.rows[0].filename, content: await documentBytes(stored.rows[0]) };
  }
  const runId = randomUUID();
  await recordUsageEvent({
    tenantId: req.user!.tenantId,
    userId: req.user!.id,
    eventType: storedDocument ? "document_analysis_started" : "agent_request_started",
    status: "started",
    sessionId: req.params.id,
    agentRunId: runId,
  });
  await pool.query(
    "INSERT INTO app.messages (id, session_id, author_id, role, content) VALUES ($1::uuid, $2::uuid, $3::uuid, 'user', $4)",
    [randomUUID(), req.params.id, req.user!.id, objective],
  );
  if (storedDocument) {
    const { response, body } = await analyzeStoredPdf(storedDocument.filename, storedDocument.content, objective);
    if (!response.ok) {
      await recordUsageEvent({ tenantId: req.user!.tenantId, userId: req.user!.id, eventType: "document_analysis_failed", status: "failed", sessionId: req.params.id, agentRunId: runId });
      res.status(response.status >= 400 && response.status < 500 ? response.status : 502).json({
        error: body.detail ?? "The private agent service could not analyze the PDF",
      });
      return;
    }
    await pool.query(
      `INSERT INTO app.messages (id, session_id, author_id, role, content, document_analysis)
       VALUES ($1::uuid, $2::uuid, NULL, 'assistant', $3, $4::jsonb)`,
      [randomUUID(), req.params.id, `Document analysis: ${storedDocument.filename}`, JSON.stringify(body)],
    );
    await pool.query(
      "UPDATE app.sessions SET updated_at = now(), version = version + 1, total_tokens_used = total_tokens_used + $2 WHERE id = $1::uuid",
      [req.params.id, Number(body.token_usage ?? 0)],
    );
    await recordTokenUsage({
      tenantId: req.user!.tenantId, userId: req.user!.id, sessionId: req.params.id, agentRunId: runId,
      requestKind: "document_analysis", provider: String(body.model_provider ?? "unknown"),
      modelName: String(body.model_name ?? "unknown"), totalTokens: Number(body.token_usage ?? 0),
      measurementSource: body.model_provider === "deterministic" ? "estimated" : "provider_reported",
      idempotencyKey: `document-analysis:${runId}`,
    });
    await recordUsageEvent({ tenantId: req.user!.tenantId, userId: req.user!.id, eventType: "document_analysis_completed", sessionId: req.params.id, agentRunId: runId });
    res.json({ analysis: body });
    return;
  }
  const historyResult = await pool.query(
    "SELECT role, content FROM app.messages WHERE session_id = $1::uuid ORDER BY created_at DESC LIMIT 20",
    [req.params.id],
  );
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 60_000);
  let agentResponse: globalThis.Response;
  try {
    agentResponse = await fetch(`${agentUrl}/agent/run`, {
      method: "POST",
      headers: { "content-type": "application/json", "x-internal-service": internalServiceToken },
      body: JSON.stringify({
        run_id: runId,
        session_id: req.params.id,
        user_id: req.user!.id,
        objective,
        strategy,
        history: historyResult.rows.reverse(),
      }),
      signal: controller.signal,
    });
  } catch (error) {
    await recordUsageEvent({ tenantId: req.user!.tenantId, userId: req.user!.id, eventType: "agent_request_failed", status: "failed", sessionId: req.params.id, agentRunId: runId });
    throw error;
  } finally {
    clearTimeout(timer);
  }
  if (!agentResponse.ok) {
    await recordUsageEvent({ tenantId: req.user!.tenantId, userId: req.user!.id, eventType: "agent_request_failed", status: "failed", sessionId: req.params.id, agentRunId: runId });
    res.status(502).json({ error: "The private agent service could not complete the request" });
    return;
  }
  const result = await agentResponse.json();
  await pool.query(
    `INSERT INTO app.messages (id, session_id, author_id, role, content, result)
     VALUES ($1::uuid, $2::uuid, NULL, 'assistant', $3, $4::jsonb)`,
    [randomUUID(), req.params.id, result.explanation, JSON.stringify(result)],
  );
  await pool.query(
    "UPDATE app.sessions SET updated_at = now(), version = version + 1, total_tokens_used = total_tokens_used + $2 WHERE id = $1::uuid",
    [req.params.id, Number(result.token_usage ?? 0)],
  );
  await recordTokenUsage({
    tenantId: req.user!.tenantId, userId: req.user!.id, sessionId: req.params.id, agentRunId: runId,
    requestKind: "agent_request", provider: String(result.model_provider ?? "unknown"),
    modelName: String(result.model_name ?? "unknown"), totalTokens: Number(result.token_usage ?? 0),
    measurementSource: result.model_provider === "deterministic" ? "estimated" : "provider_reported",
    idempotencyKey: `agent-request:${runId}`,
  });
  await recordUsageEvent({ tenantId: req.user!.tenantId, userId: req.user!.id, eventType: "agent_request_completed", sessionId: req.params.id, agentRunId: runId });
  res.json({ result });
}));

app.get("/sessions/:id/documents", authenticate, asyncRoute(async (req, res) => {
  const permission = await permissionFor(req.params.id, req.user!.id);
  if (!canRead(permission)) {
    res.status(404).json({ error: "Session not found" });
    return;
  }
  const result = await pool.query(
    `SELECT id, filename, content_type, size_bytes, created_at
       FROM app.documents WHERE session_id = $1::uuid ORDER BY created_at DESC`,
    [req.params.id],
  );
  res.json({ documents: result.rows });
}));

app.post(
  "/sessions/:id/documents",
  authenticate,
  pdfUpload.single("file"),
  asyncRoute(async (req, res) => {
    const permission = await permissionFor(req.params.id, req.user!.id);
    if (!canRunAgent(permission, collaboratorEnabled)) {
      res.status(403).json({ error: "This permission cannot upload documents" });
      return;
    }
    const uploaded = req.file;
    if (!uploaded || uploaded.buffer.subarray(0, 5).toString("ascii") !== "%PDF-") {
      res.status(400).json({ error: "Select a valid PDF file" });
      return;
    }
    const id = randomUUID();
    const filename = safeFilename(uploaded.originalname);
    const objectKey = s3UploadsEnabled ? `${req.user!.tenantId}/${req.params.id}/${id}.pdf` : null;
    if (objectKey) await putPdf(objectKey, uploaded.buffer);
    try {
      await pool.query(
        `INSERT INTO app.documents (id, session_id, uploaded_by, filename, content_type, size_bytes, content, object_key)
         VALUES ($1::uuid, $2::uuid, $3::uuid, $4, 'application/pdf', $5, $6, $7)`,
        [id, req.params.id, req.user!.id, filename, uploaded.size, objectKey ? null : uploaded.buffer, objectKey],
      );
    } catch (error) {
      if (objectKey) await deletePdf(objectKey).catch(() => undefined);
      throw error;
    }
    await recordUsageEvent({
      tenantId: req.user!.tenantId, userId: req.user!.id, eventType: "document_uploaded",
      sessionId: req.params.id, metadata: { sizeBytes: uploaded.size },
    });
    res.status(201).json({ document: { id, filename, content_type: "application/pdf", size_bytes: uploaded.size } });
  }),
);

app.delete("/sessions/:id/documents/:documentId", authenticate, asyncRoute(async (req, res) => {
  const permission = await permissionFor(req.params.id, req.user!.id);
  if (!canManageSession(permission)) {
    res.status(403).json({ error: "Only the owner can delete documents" });
    return;
  }
  const result = await pool.query(
    "DELETE FROM app.documents WHERE id = $1::uuid AND session_id = $2::uuid RETURNING id, object_key",
    [req.params.documentId, req.params.id],
  );
  if (!result.rowCount) {
    res.status(404).json({ error: "Document not found" });
    return;
  }
  if (result.rows[0].object_key) await deletePdf(result.rows[0].object_key);
  res.status(204).end();
}));

app.delete("/sessions/:id/documents", authenticate, asyncRoute(async (req, res) => {
  const permission = await permissionFor(req.params.id, req.user!.id);
  if (!canManageSession(permission)) {
    res.status(403).json({ error: "Only the owner can delete documents" });
    return;
  }
  const result = await pool.query("DELETE FROM app.documents WHERE session_id = $1::uuid RETURNING object_key", [req.params.id]);
  await Promise.all(result.rows.filter((row) => row.object_key).map((row) => deletePdf(row.object_key)));
  res.json({ deleted: result.rowCount ?? 0 });
}));

app.post("/sessions/:id/documents/:documentId/analyze", authenticate, asyncRoute(async (req, res) => {
  const permission = await permissionFor(req.params.id, req.user!.id);
  if (!canRunAgent(permission, collaboratorEnabled)) {
    res.status(403).json({ error: "This permission cannot analyze documents" });
    return;
  }
  const quotaError = await usageQuotaExceeded(req.user!.id);
  if (quotaError) {
    res.status(429).json({ error: quotaError });
    return;
  }
  const context = text(req.body?.context, 10_000);
  if (!context) {
    res.status(400).json({ error: "Describe the analysis to perform" });
    return;
  }
  const stored = await pool.query(
    "SELECT filename, content, object_key FROM app.documents WHERE id = $1::uuid AND session_id = $2::uuid",
    [req.params.documentId, req.params.id],
  );
  if (!stored.rowCount) {
    res.status(404).json({ error: "Document not found" });
    return;
  }
  const analysisId = randomUUID();
  await recordUsageEvent({ tenantId: req.user!.tenantId, userId: req.user!.id, eventType: "document_analysis_started", status: "started", sessionId: req.params.id, agentRunId: analysisId });
  const { response: agentResponse, body: responseBody } = await analyzeStoredPdf(
    stored.rows[0].filename,
    await documentBytes(stored.rows[0]),
    context,
  );
  if (!agentResponse.ok) {
    await recordUsageEvent({ tenantId: req.user!.tenantId, userId: req.user!.id, eventType: "document_analysis_failed", status: "failed", sessionId: req.params.id, agentRunId: analysisId });
    res.status(agentResponse.status >= 400 && agentResponse.status < 500 ? agentResponse.status : 502).json({
      error: responseBody.detail ?? "The private agent service could not analyze the PDF",
    });
    return;
  }
  await pool.query(
    `INSERT INTO app.messages (id, session_id, author_id, role, content, document_analysis)
     VALUES ($1::uuid, $2::uuid, NULL, 'assistant', $3, $4::jsonb)`,
    [randomUUID(), req.params.id, `Document analysis: ${stored.rows[0].filename}`, JSON.stringify(responseBody)],
  );
  await pool.query(
    "UPDATE app.sessions SET updated_at = now(), version = version + 1, total_tokens_used = total_tokens_used + $2 WHERE id = $1::uuid",
    [req.params.id, Number(responseBody.token_usage ?? 0)],
  );
  await recordTokenUsage({
    tenantId: req.user!.tenantId, userId: req.user!.id, sessionId: req.params.id, agentRunId: analysisId,
    requestKind: "document_analysis", provider: String(responseBody.model_provider ?? "unknown"),
    modelName: String(responseBody.model_name ?? "unknown"), totalTokens: Number(responseBody.token_usage ?? 0),
    measurementSource: responseBody.model_provider === "deterministic" ? "estimated" : "provider_reported",
    idempotencyKey: `document-analysis:${analysisId}`,
  });
  await recordUsageEvent({ tenantId: req.user!.tenantId, userId: req.user!.id, eventType: "document_analysis_completed", sessionId: req.params.id, agentRunId: analysisId });
  res.json({ analysis: responseBody });
}));

app.post("/sessions/:id/shares", authenticate, asyncRoute(async (req, res) => {
  const permission = await permissionFor(req.params.id, req.user!.id);
  if (!canManageSession(permission)) {
    res.status(403).json({ error: "Only the owner can manage sharing" });
    return;
  }
  const identifier = text(req.body?.email ?? req.body?.username, 254).toLowerCase();
  const requested = req.body?.permission === "collaborator" ? "collaborator" : "viewer";
  if (requested === "collaborator" && !collaboratorEnabled) {
    res.status(400).json({ error: "Collaborator access is not enabled for this release" });
    return;
  }
  const target = await pool.query(
    "SELECT id, tenant_id, username FROM app.users WHERE username = $1 OR lower(email) = $1",
    [identifier],
  );
  if (!target.rowCount || target.rows[0].id === req.user!.id) {
    res.status(404).json({ error: "Eligible recipient not found" });
    return;
  }
  await pool.query(
    `INSERT INTO app.shares (session_id, grantee_user_id, permission, granted_by)
     VALUES ($1::uuid, $2::uuid, $3, $4::uuid)
     ON CONFLICT (session_id, grantee_user_id) DO UPDATE SET permission = EXCLUDED.permission, granted_by = EXCLUDED.granted_by`,
    [req.params.id, target.rows[0].id, requested, req.user!.id],
  );
  res.status(201).json({ share: { username: target.rows[0].username, permission: requested, crossTenant: target.rows[0].tenant_id !== req.user!.tenantId } });
}));

app.get("/users/lookup", authenticate, asyncRoute(async (req, res) => {
  const query = text(req.query.q, 254).toLowerCase();
  if (query.length < 2) {
    res.json({ users: [] });
    return;
  }
  const result = await pool.query(
    `SELECT username, email
       FROM app.users
      WHERE id <> $1::uuid AND email IS NOT NULL
        AND (username LIKE $2 || '%' OR lower(email) LIKE $2 || '%')
      ORDER BY username LIMIT 8`,
    [req.user!.id, query],
  );
  res.json({ users: result.rows });
}));

app.delete("/sessions/:id/shares/:username", authenticate, asyncRoute(async (req, res) => {
  const permission = await permissionFor(req.params.id, req.user!.id);
  if (!canManageSession(permission)) {
    res.status(403).json({ error: "Only the owner can manage sharing" });
    return;
  }
  await pool.query(
    `DELETE FROM app.shares USING app.users
      WHERE app.shares.grantee_user_id = app.users.id AND app.shares.session_id = $1::uuid AND app.users.username = $2`,
    [req.params.id, req.params.username.toLowerCase()],
  );
  res.status(204).end();
}));

app.put("/me/public-username", authenticate, asyncRoute(async (req, res) => {
  const publicUsername = text(req.body?.publicUsername, 32).toLowerCase();
  if (!validUsername(publicUsername)) {
    res.status(400).json({ error: "Public username must be 3-32 lowercase letters, numbers, underscores, or hyphens" });
    return;
  }
  try {
    await pool.query("UPDATE app.users SET public_username = $1 WHERE id = $2::uuid", [publicUsername, req.user!.id]);
    res.json({ publicUsername });
  } catch (error) {
    if ((error as { code?: string }).code === "23505") {
      res.status(409).json({ error: "Public username is already taken" });
      return;
    }
    throw error;
  }
}));

app.post("/sessions/:id/publish", authenticate, asyncRoute(async (req, res) => {
  const permission = await permissionFor(req.params.id, req.user!.id);
  if (!canManageSession(permission)) {
    res.status(403).json({ error: "Only the owner can publish" });
    return;
  }
  const user = await pool.query("SELECT COALESCE(public_username, username) AS public_username FROM app.users WHERE id = $1::uuid", [req.user!.id]);
  const session = await pool.query("SELECT id, client_no, matter_no, title, updated_at FROM app.sessions WHERE id = $1::uuid", [req.params.id]);
  const messages = await pool.query(
    "SELECT role, content, result, created_at FROM app.messages WHERE session_id = $1::uuid ORDER BY created_at",
    [req.params.id],
  );
  const publicId = randomUUID();
  const snapshot = { clientNo: session.rows[0].client_no, matterNo: session.rows[0].matter_no, title: session.rows[0].title, messages: messages.rows, owner: user.rows[0].public_username, publishedAt: new Date().toISOString() };
  const publication = await pool.query(
    `INSERT INTO app.publications (session_id, public_id, snapshot)
     VALUES ($1::uuid, $2::uuid, $3::jsonb)
     ON CONFLICT (session_id) DO UPDATE SET snapshot = EXCLUDED.snapshot, published_at = now()
     RETURNING public_id`,
    [req.params.id, publicId, JSON.stringify(snapshot)],
  );
  res.json({ publicId: publication.rows[0].public_id, publicUsername: user.rows[0].public_username });
}));

app.delete("/sessions/:id/publish", authenticate, asyncRoute(async (req, res) => {
  const permission = await permissionFor(req.params.id, req.user!.id);
  if (!canManageSession(permission)) {
    res.status(403).json({ error: "Only the owner can unpublish" });
    return;
  }
  await pool.query("DELETE FROM app.publications WHERE session_id = $1::uuid", [req.params.id]);
  res.status(204).end();
}));

app.get("/public/users", asyncRoute(async (req, res) => {
  const query = text(req.query.q, 32).toLowerCase();
  const result = await pool.query(
    `SELECT COALESCE(u.public_username, u.username) AS public_username, count(p.session_id)::int AS publication_count
       FROM app.users u JOIN app.sessions s ON s.owner_id = u.id JOIN app.publications p ON p.session_id = s.id
      WHERE $1 = '' OR COALESCE(u.public_username, u.username) LIKE $1 || '%' OR lower(s.client_no) LIKE '%' || $1 || '%'
      GROUP BY COALESCE(u.public_username, u.username) ORDER BY public_username LIMIT 25`,
    [query],
  );
  res.json({ users: result.rows });
}));

app.get("/public/users/:username", asyncRoute(async (req, res) => {
  const result = await pool.query(
    `SELECT u.public_username, p.public_id, p.snapshot->>'title' AS title, p.published_at
       FROM app.users u JOIN app.sessions s ON s.owner_id = u.id JOIN app.publications p ON p.session_id = s.id
      WHERE COALESCE(u.public_username, u.username) = $1 ORDER BY p.published_at DESC`,
    [req.params.username.toLowerCase()],
  );
  if (!result.rowCount) {
    res.status(404).json({ error: "Public profile not found" });
    return;
  }
  res.json({ publicUsername: result.rows[0].public_username, sessions: result.rows.map(({ public_username: _ignored, ...row }) => row) });
}));

app.get("/public/sessions/:publicId", asyncRoute(async (req, res) => {
  const result = await pool.query("SELECT snapshot, published_at FROM app.publications WHERE public_id = $1::uuid", [req.params.publicId]);
  if (!result.rowCount) {
    res.status(404).json({ error: "Published session not found" });
    return;
  }
  res.set("Cache-Control", "public, max-age=30").json({ publication: result.rows[0] });
}));

app.post("/public/sessions/:publicId/report", asyncRoute(async (req, res) => {
  const allowed = ["confidential", "real_legal_material", "copyright", "harmful", "impersonation", "other"];
  const category = allowed.includes(req.body?.category) ? req.body.category : "other";
  const details = text(req.body?.details, 1000);
  const publication = await pool.query("SELECT 1 FROM app.publications WHERE public_id = $1::uuid", [req.params.publicId]);
  if (!publication.rowCount) {
    res.status(404).json({ error: "Published session not found" });
    return;
  }
  const id = randomUUID();
  await pool.query(
    "INSERT INTO app.public_reports (id, public_id, category, details) VALUES ($1::uuid, $2::uuid, $3, $4)",
    [id, req.params.publicId, category, details],
  );
  res.status(201).json({ reportId: id, status: "received" });
}));

app.post("/admin/users/:username/role", authenticate, asyncRoute(async (req, res) => {
  if (req.user!.role !== "admin") {
    res.status(403).json({ error: "Administrator role required" });
    return;
  }
  const role = req.body?.role === "expert" ? "expert" : "user";
  const result = await pool.query("UPDATE app.users SET role = $1 WHERE username = $2 RETURNING id, username, role", [role, req.params.username.toLowerCase()]);
  if (!result.rowCount) {
    res.status(404).json({ error: "User not found" });
    return;
  }
  res.json({ user: result.rows[0] });
}));

app.use((error: unknown, _req: Request, res: Response, _next: NextFunction) => {
  if (error instanceof multer.MulterError && error.code === "LIMIT_FILE_SIZE") {
    res.status(413).json({ error: "PDF files are limited to 25 MB" });
    return;
  }
  const message = error instanceof Error ? error.message : "Unknown error";
  console.error("Request failed", message);
  res.status(500).json({ error: "Internal server error" });
});

app.listen(port, "0.0.0.0", () => {
  console.log(`Node API listening on ${port}`);
});
