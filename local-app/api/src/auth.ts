import { createHash } from "node:crypto";
import type { NextFunction, Response } from "express";
import { pool } from "./db.js";
import type { AuthenticatedRequest, AuthUser } from "./types.js";
import { cognitoEnabled, cognitoUserEnabled } from "./aws.js";

export function hashToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

export async function authenticate(req: AuthenticatedRequest, res: Response, next: NextFunction) {
  const header = req.header("authorization") ?? "";
  if (!header.startsWith("Bearer ")) {
    res.status(401).json({ error: "Authentication required" });
    return;
  }
  const token = header.slice(7);
  const result = await pool.query(
    `SELECT u.id, u.tenant_id, u.username, u.public_username, u.role
       FROM app.auth_sessions s
       JOIN app.users u ON u.id = s.user_id
      WHERE s.token_hash = $1 AND s.expires_at > now()`,
    [hashToken(token)],
  );
  if (!result.rowCount) {
    res.status(401).json({ error: "Session expired or invalid" });
    return;
  }
  const row = result.rows[0];
  if (cognitoEnabled && !(await cognitoUserEnabled(row.username))) {
    await pool.query("DELETE FROM app.auth_sessions WHERE token_hash = $1", [hashToken(token)]);
    res.status(401).json({ error: "Account is disabled" });
    return;
  }
  req.user = {
    id: row.id,
    tenantId: row.tenant_id,
    username: row.username,
    publicUsername: row.public_username,
    role: row.role,
  } satisfies AuthUser;
  next();
}
