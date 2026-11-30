import type { Request } from "express";

export type UserRole = "user" | "expert" | "admin";
export type SharePermission = "owner" | "viewer" | "collaborator";

export interface AuthUser {
  id: string;
  tenantId: string;
  username: string;
  publicUsername: string | null;
  role: UserRole;
}

export interface AuthenticatedRequest extends Request {
  user?: AuthUser;
}
