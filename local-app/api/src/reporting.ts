import { randomUUID } from "node:crypto";
import type { Pool, PoolClient } from "pg";
import { pool } from "./db.js";

type Queryable = Pick<Pool | PoolClient, "query">;

export interface UsageEventInput {
  tenantId: string;
  userId?: string | null;
  eventType: string;
  status?: string;
  sessionId?: string | null;
  agentRunId?: string | null;
  metadata?: Record<string, string | number | boolean | null>;
}

export async function recordUsageEvent(input: UsageEventInput, db: Queryable = pool): Promise<void> {
  await db.query(
    `INSERT INTO app.usage_events
       (id, tenant_id, user_id, event_type, status, session_id, agent_run_id, client_no, matter_no, metadata)
     VALUES ($1::uuid, $2::uuid, $3::uuid, $4, $5, $6::uuid, $7::uuid,
             (SELECT client_no FROM app.sessions WHERE id = $6::uuid),
             (SELECT matter_no FROM app.sessions WHERE id = $6::uuid), $8::jsonb)`,
    [
      randomUUID(), input.tenantId, input.userId ?? null, input.eventType, input.status ?? "completed",
      input.sessionId ?? null, input.agentRunId ?? null, JSON.stringify(input.metadata ?? {}),
    ],
  );
}

export interface TokenUsageInput {
  tenantId: string;
  userId: string;
  sessionId?: string | null;
  agentRunId?: string | null;
  requestKind: string;
  provider: string;
  modelName: string;
  inputTokens?: number | null;
  outputTokens?: number | null;
  cachedTokens?: number | null;
  totalTokens: number;
  measurementSource?: string;
  status?: string;
  idempotencyKey: string;
}

export async function recordTokenUsage(input: TokenUsageInput, db: Queryable = pool): Promise<void> {
  await db.query(
    `INSERT INTO app.token_usage_events
       (id, tenant_id, user_id, session_id, agent_run_id, client_no, matter_no, request_kind, provider, model_name,
        input_tokens, output_tokens, cached_tokens, total_tokens, measurement_source, status, idempotency_key)
     VALUES ($1::uuid, $2::uuid, $3::uuid, $4::uuid, $5::uuid,
             (SELECT client_no FROM app.sessions WHERE id = $4::uuid),
             (SELECT matter_no FROM app.sessions WHERE id = $4::uuid),
             $6, $7, $8, $9, $10, $11, $12, $13, $14, $15)
     ON CONFLICT (idempotency_key) DO NOTHING`,
    [
      randomUUID(), input.tenantId, input.userId, input.sessionId ?? null, input.agentRunId ?? null,
      input.requestKind, input.provider, input.modelName, input.inputTokens ?? null, input.outputTokens ?? null,
      input.cachedTokens ?? null, Math.max(0, Math.trunc(input.totalTokens)), input.measurementSource ?? "provider_reported",
      input.status ?? "completed", input.idempotencyKey,
    ],
  );
}

export async function closeTimerEntry(
  sessionId: string,
  reason: "stop" | "reset" | "logout" | "timeout" | "administrative_recovery",
  db: Queryable = pool,
): Promise<void> {
  await db.query(
    `UPDATE app.time_entries
        SET stopped_at = now(),
            duration_seconds = GREATEST(0, floor(extract(epoch FROM (now() - started_at)))::integer),
            stop_reason = $2
      WHERE session_id = $1::uuid AND stopped_at IS NULL`,
    [sessionId, reason],
  );
}
