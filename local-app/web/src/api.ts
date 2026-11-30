const API = "/api";

export function getToken(): string | null {
  return localStorage.getItem("nltodtsearch-token") ?? sessionStorage.getItem("nltodtsearch-token");
}

export function setToken(token: string | null, persistent = false) {
  localStorage.removeItem("nltodtsearch-token");
  sessionStorage.removeItem("nltodtsearch-token");
  if (token && persistent) localStorage.setItem("nltodtsearch-token", token);
  else if (token) sessionStorage.setItem("nltodtsearch-token", token);
}

export async function request<T>(path: string, options: RequestInit = {}, authenticated = true): Promise<T> {
  const headers = new Headers(options.headers);
  if (options.body && !headers.has("content-type")) headers.set("content-type", "application/json");
  if (authenticated) {
    const token = getToken();
    if (token) headers.set("authorization", `Bearer ${token}`);
  }
  const response = await fetch(`${API}${path}`, { ...options, headers });
  if (response.status === 204) return undefined as T;
  const body = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(body.error ?? `Request failed (${response.status})`);
  return body as T;
}
