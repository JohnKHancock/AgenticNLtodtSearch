import type { SharePermission, UserRole } from "./types.js";

export function isAdministrator(role: UserRole | undefined): boolean {
  return role === "admin";
}

export function canRead(permission: SharePermission | null): boolean {
  return permission === "owner" || permission === "viewer" || permission === "collaborator";
}

export function canRunAgent(permission: SharePermission | null, collaboratorEnabled: boolean): boolean {
  return permission === "owner" || (permission === "collaborator" && collaboratorEnabled);
}

export function canManageSession(permission: SharePermission | null): boolean {
  return permission === "owner";
}
