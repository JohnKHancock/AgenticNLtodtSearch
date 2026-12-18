import { useEffect, useMemo, useState } from "react";
import { request } from "./api";

type AdminTab = "overview" | "users" | "usage" | "tokens" | "time" | "audit";
type Period = "hourly" | "daily" | "monthly" | "yearly" | "custom";
type Row = Record<string, unknown>;
type AdminUser = { id: string; username: string; role: string; created_at: string };
type ManagedAccount = { username: string; email: string; enabled: boolean; status: string; role: "user" | "expert" | "admin"; createdAt: string | null };

type ReportResponse = {
  summary?: Row;
  series?: Row[];
  users?: Row[];
  matters?: Row[];
  eventTypes?: Row[];
  models?: Row[];
  sessions?: Row[];
  entries?: Row[];
  filters?: Row;
  lastRefreshed?: string;
};

const number = (value: unknown) => Number(value ?? 0);
const formatNumber = (value: unknown) => number(value).toLocaleString();
const formatDuration = (value: unknown) => {
  const seconds = Math.max(0, Math.round(number(value)));
  const hours = Math.floor(seconds / 3600);
  const minutes = Math.floor((seconds % 3600) / 60);
  return `${hours.toLocaleString()}h ${String(minutes).padStart(2, "0")}m`;
};
const label = (value: string) => value.replaceAll("_", " ").replace(/\b\w/g, (letter) => letter.toUpperCase());

function periodRange(period: Period) {
  const end = new Date();
  const start = new Date(end);
  let bucket = "day";
  if (period === "hourly") { start.setHours(start.getHours() - 24); bucket = "hour"; }
  if (period === "daily") start.setDate(start.getDate() - 30);
  if (period === "monthly") { start.setMonth(start.getMonth() - 12); bucket = "month"; }
  if (period === "yearly") { start.setFullYear(start.getFullYear() - 5); bucket = "year"; }
  return { start, end, bucket };
}

function localInputValue(date: Date) {
  const offset = date.getTimezoneOffset() * 60_000;
  return new Date(date.getTime() - offset).toISOString().slice(0, 16);
}

function reportRows(tab: AdminTab, data: ReportResponse): { title: string; rows: Row[] }[] {
  if (tab === "usage") return [
    { title: "Usage by period", rows: data.series ?? [] },
    { title: "Usage by user", rows: data.users ?? [] },
    { title: "Usage by client and matter", rows: data.matters ?? [] },
    { title: "Activity types", rows: data.eventTypes ?? [] },
  ];
  if (tab === "tokens") return [
    { title: "Tokens by period", rows: data.series ?? [] },
    { title: "Tokens by user", rows: data.users ?? [] },
    { title: "Tokens by client and matter", rows: data.matters ?? [] },
    { title: "Providers and models", rows: data.models ?? [] },
  ];
  if (tab === "time") return [
    { title: "Recorded time by period", rows: data.series ?? [] },
    { title: "Recorded time by user", rows: data.users ?? [] },
    { title: "Recorded time by session", rows: data.sessions ?? [] },
  ];
  if (tab === "audit") return [{ title: "Report audit log", rows: data.entries ?? [] }];
  return [];
}

async function saveBlob(blob: Blob, format: "xlsx" | "csv") {
  const picker = (window as typeof window & {
    showSaveFilePicker?: (options: { suggestedName?: string; types: { description: string; accept: Record<string, string[]> }[]; excludeAcceptAllOption: boolean }) => Promise<{ createWritable: () => Promise<{ write: (data: Blob) => Promise<void>; close: () => Promise<void> }> }>;
  }).showSaveFilePicker;
  if (!picker) throw new Error("Choose a current version of Chrome or Microsoft Edge to select a save location.");
  const isExcel = format === "xlsx";
  const handle = await picker({
    types: [{
      description: isExcel ? "Excel workbook" : "CSV report",
      accept: isExcel
        ? { "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet": [".xlsx"] }
        : { "text/csv": [".csv"] },
    }],
    excludeAcceptAllOption: true,
  });
  const writable = await handle.createWritable();
  await writable.write(blob);
  await writable.close();
}

function DataTable({ rows, onUser }: { rows: Row[]; onUser?: (id: string) => void }) {
  const [sortKey, setSortKey] = useState("");
  const [descending, setDescending] = useState(false);
  const [page, setPage] = useState(1);
  if (!rows.length) return <p className="admin-empty">No activity was recorded for this period.</p>;
  const columns = Object.keys(rows[0]).filter((key) => !["id", "bucket_start"].includes(key));
  const render = (key: string, value: unknown) => {
    if (key.includes("seconds")) return formatDuration(value);
    if (key.endsWith("_at") || key === "last_activity" || key === "coverage_start") return value ? new Date(String(value)).toLocaleString() : "—";
    if (typeof value === "number" || /^\d+(\.\d+)?$/.test(String(value ?? ""))) return formatNumber(value);
    return String(value ?? "—");
  };
  const sorted = [...rows].sort((left, right) => {
    if (!sortKey) return 0;
    const a = left[sortKey];
    const b = right[sortKey];
    const result = typeof a === "number" || /^\d+(\.\d+)?$/.test(String(a ?? ""))
      ? number(a) - number(b)
      : String(a ?? "").localeCompare(String(b ?? ""));
    return descending ? -result : result;
  });
  const pageSize = 25;
  const pages = Math.max(1, Math.ceil(sorted.length / pageSize));
  const visible = sorted.slice((Math.min(page, pages) - 1) * pageSize, Math.min(page, pages) * pageSize);
  const sort = (key: string) => { setPage(1); if (sortKey === key) setDescending(!descending); else { setSortKey(key); setDescending(false); } };
  return <div className="admin-table-wrap"><table className="admin-table"><thead><tr>{columns.map((key) => <th key={key}><button onClick={() => sort(key)}>{label(key)}{sortKey === key ? (descending ? " ↓" : " ↑") : ""}</button></th>)}</tr></thead><tbody>{visible.map((row, index) => <tr key={String(row.id ?? row.bucket_start ?? index)}>{columns.map((key) => <td key={key}>{key === "username" && row.id && onUser ? <button className="link" onClick={() => onUser(String(row.id))}>{render(key, row[key])}</button> : render(key, row[key])}</td>)}</tr>)}</tbody></table>{pages > 1 && <div className="admin-pagination"><button className="ghost" disabled={page <= 1} onClick={() => setPage(page - 1)}>Previous</button><span>Page {Math.min(page, pages)} of {pages}</span><button className="ghost" disabled={page >= pages} onClick={() => setPage(page + 1)}>Next</button></div>}</div>;
}

function MiniBars({ rows, valueKey }: { rows: Row[]; valueKey: string }) {
  const max = Math.max(1, ...rows.map((row) => number(row[valueKey])));
  if (!rows.length) return null;
  return <div className="admin-bars" aria-label={`${label(valueKey)} chart`}>{rows.slice(-16).map((row, index) => <div className="admin-bar-row" key={String(row.bucket_start ?? index)}><span>{String(row.bucket_label ?? "")}</span><div><i style={{ width: `${Math.max(1, number(row[valueKey]) / max * 100)}%` }} /></div><strong>{valueKey.includes("seconds") ? formatDuration(row[valueKey]) : formatNumber(row[valueKey])}</strong></div>)}</div>;
}

export function AdminPortal({ username, onBack, onSignOut }: { username: string; onBack: () => void; onSignOut: () => void }) {
  const initial = periodRange("daily");
  const [tab, setTab] = useState<AdminTab>("overview");
  const [period, setPeriod] = useState<Period>("daily");
  const [bucket, setBucket] = useState(initial.bucket);
  const [start, setStart] = useState(localInputValue(initial.start));
  const [end, setEnd] = useState(localInputValue(initial.end));
  const [timeZone, setTimeZone] = useState("America/New_York");
  const [userId, setUserId] = useState("");
  const [users, setUsers] = useState<AdminUser[]>([]);
  const [data, setData] = useState<ReportResponse>({});
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [exporting, setExporting] = useState(false);
  const [selectedUser, setSelectedUser] = useState<Row | null>(null);
  const [accounts, setAccounts] = useState<ManagedAccount[]>([]);
  const [createUserOpen, setCreateUserOpen] = useState(false);
  const [accountNotice, setAccountNotice] = useState("");
  const [deletingUsername, setDeletingUsername] = useState("");

  const queryString = useMemo(() => {
    const startDate = new Date(start);
    const endDate = new Date(end);
    if (!Number.isFinite(startDate.getTime()) || !Number.isFinite(endDate.getTime())) return "";
    const params = new URLSearchParams({
      start: startDate.toISOString(), end: endDate.toISOString(), bucket,
      timeZone,
    });
    if (userId) params.set("userId", userId);
    return params.toString();
  }, [start, end, bucket, timeZone, userId]);

  const load = async () => {
    if (tab === "users") {
      setLoading(true);
      setError("");
      try {
        const result = await request<{ users: ManagedAccount[] }>("/admin/accounts");
        setAccounts(result.users);
      } catch (reason) {
        setError((reason as Error).message);
      } finally {
        setLoading(false);
      }
      return;
    }
    if (!queryString) return;
    setLoading(true);
    setError("");
    try {
      const path = tab === "overview" ? "/admin/summary" : tab === "audit" ? "/admin/audit" : `/admin/reports/${tab}`;
      setData(await request<ReportResponse>(`${path}?${queryString}`));
    } catch (reason) {
      setError((reason as Error).message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    request<{ users: AdminUser[] }>("/admin/users").then((result) => setUsers(result.users)).catch((reason) => setError((reason as Error).message));
  }, []);
  useEffect(() => { void load(); }, [tab, queryString]);

  const choosePeriod = (next: Period) => {
    setPeriod(next);
    if (next === "custom") return;
    const range = periodRange(next);
    setStart(localInputValue(range.start));
    setEnd(localInputValue(range.end));
    setBucket(range.bucket);
  };

  const openUser = async (id: string) => {
    try {
      const result = await request<{ user: Row }>(`/admin/users/${id}/summary?${queryString}`);
      setSelectedUser(result.user);
    } catch (reason) { setError((reason as Error).message); }
  };

  const createAccount = async (input: { username: string; email: string; temporaryPassword: string; role: ManagedAccount["role"] }) => {
    setError("");
    setAccountNotice("");
    await request("/admin/accounts", { method: "POST", body: JSON.stringify(input) });
    setCreateUserOpen(false);
    setAccountNotice(`${input.username} was created. Send the temporary password through a separate secure channel.`);
    const result = await request<{ users: ManagedAccount[] }>("/admin/accounts");
    setAccounts(result.users);
  };

  const deleteAccount = async (account: ManagedAccount) => {
    if (!window.confirm(`Delete the login account “${account.username}”? The user will be signed out and will no longer be able to access the application.`)) return;
    setDeletingUsername(account.username);
    setError("");
    setAccountNotice("");
    try {
      await request(`/admin/accounts/${encodeURIComponent(account.username)}`, { method: "DELETE" });
      setAccounts((current) => current.filter((item) => item.username !== account.username));
      setAccountNotice(`${account.username} was deleted.`);
    } catch (reason) {
      setError((reason as Error).message);
    } finally {
      setDeletingUsername("");
    }
  };

  const exportReport = async (format: "xlsx" | "csv") => {
    if (!["usage", "tokens", "time"].includes(tab)) return;
    setExporting(true);
    setError("");
    try {
      await request("/admin/reports/export", { method: "POST", body: JSON.stringify({ reportType: tab, format, filters: { start, end, bucket, timeZone, userId: userId || null } }) });
      const groups = reportRows(tab, data);
      if (format === "csv") {
        const lines: string[] = [`${label(tab)} report`, `Generated,${new Date().toISOString()}`, `Time zone,${timeZone}`, ""];
        for (const group of groups) {
          lines.push(group.title);
          const columns = group.rows.length ? Object.keys(group.rows[0]).filter((key) => !["id", "bucket_start"].includes(key)) : [];
          lines.push(columns.map(label).join(","));
          group.rows.forEach((row) => lines.push(columns.map((key) => `"${String(row[key] ?? "").replaceAll('"', '""')}"`).join(",")));
          lines.push("");
        }
        await saveBlob(new Blob([lines.join("\r\n")], { type: "text/csv;charset=utf-8" }), "csv");
      } else {
        const { Workbook } = await import("exceljs");
        const workbook = new Workbook();
        workbook.creator = "NLtodtSearch";
        for (const group of groups) {
          const sheet = workbook.addWorksheet(group.title.slice(0, 31));
          sheet.addRow([group.title]);
          sheet.addRow(["Generated", new Date().toISOString()]);
          sheet.addRow(["Time zone", timeZone]);
          sheet.addRow(["Coverage", "Authoritative reporting begins with the event-ledger deployment; earlier data may be partial."]);
          sheet.addRow([]);
          const columns = group.rows.length ? Object.keys(group.rows[0]).filter((key) => !["id", "bucket_start"].includes(key)) : [];
          sheet.addRow(columns.map(label));
          group.rows.forEach((row) => sheet.addRow(columns.map((key) => row[key] ?? "")));
          sheet.getRow(6).font = { bold: true, color: { argb: "FFF6F1E6" } };
          sheet.getRow(6).fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF17362A" } };
          sheet.columns = columns.map(() => ({ width: 24 }));
          sheet.views = [{ state: "frozen", ySplit: 6 }];
        }
        const buffer = await workbook.xlsx.writeBuffer();
        await saveBlob(new Blob([new Uint8Array(buffer)], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }), "xlsx");
      }
    } catch (reason) {
      if ((reason as { name?: string }).name !== "AbortError") setError((reason as Error).message);
    } finally { setExporting(false); }
  };

  const resetFilters = () => { setUserId(""); setTimeZone("America/New_York"); choosePeriod("daily"); };
  const summary = data.summary ?? {};
  const groups = reportRows(tab, data);

  return <div className="admin-shell">
    <header className="topbar"><div><span className="brand-mark">NL</span><strong>NLtodtSearch</strong><span className="pilot">ADMINISTRATION</span></div><div className="top-actions"><span className="identity">{username} · admin</span><button className="ghost" onClick={onBack}>Workspace</button><button className="ghost" onClick={onSignOut}>Sign out</button></div></header>
    <div className="admin-layout">
      <aside className="admin-nav"><h2>Administration</h2>{(["overview", "users", "usage", "tokens", "time", "audit"] as AdminTab[]).map((item) => <button key={item} className={tab === item ? "active" : ""} onClick={() => setTab(item)}>{label(item)}</button>)}<p>Reports contain operational metrics only. Private prompts, documents, and generated queries are excluded.</p></aside>
      <main className="admin-main">
        <div className="admin-title"><div><span className="eyebrow">{tab === "users" ? "USER ADMINISTRATION" : "ADMINISTRATIVE REPORTING"}</span><h1>{label(tab)}</h1><p>{tab === "users" ? "Create and remove managed pilot accounts." : "Usage, model-token consumption, and recorded matter time."}</p></div>{tab === "users" ? <button className="primary" onClick={() => setCreateUserOpen(true)}>Create User</button> : ["usage", "tokens", "time"].includes(tab) && <div className="admin-export"><button className="ghost" disabled={exporting || loading} onClick={() => void exportReport("csv")}>Export CSV</button><button className="primary" disabled={exporting || loading} onClick={() => void exportReport("xlsx")}>{exporting ? "Exporting…" : "Export Excel"}</button></div>}</div>
        {tab !== "users" && <section className="admin-filters" aria-label="Report filters">
          <label>Period<select value={period} onChange={(event) => choosePeriod(event.target.value as Period)}><option value="hourly">Hourly</option><option value="daily">Daily</option><option value="monthly">Monthly</option><option value="yearly">Yearly</option><option value="custom">Custom</option></select></label>
          <label>Start<input type="datetime-local" value={start} onChange={(event) => { setPeriod("custom"); setStart(event.target.value); }} /></label>
          <label>End<input type="datetime-local" value={end} onChange={(event) => { setPeriod("custom"); setEnd(event.target.value); }} /></label>
          <label>Group by<select value={bucket} onChange={(event) => setBucket(event.target.value)}><option value="hour">Hour</option><option value="day">Day</option><option value="month">Month</option><option value="year">Year</option></select></label>
          <label>User<select value={userId} onChange={(event) => setUserId(event.target.value)}><option value="">All users</option>{users.map((item) => <option key={item.id} value={item.id}>{item.username} · {item.role}</option>)}</select></label>
          <label>Time zone<select value={timeZone} onChange={(event) => setTimeZone(event.target.value)}><option value="America/New_York">Eastern Time</option><option value="UTC">UTC</option></select></label>
          <button className="ghost" onClick={resetFilters}>Reset Filters</button>
        </section>}
        {tab !== "users" && <div className="admin-coverage">Times are displayed in <strong>{timeZone}</strong>. Reporting history begins when the immutable event ledger was deployed; earlier session-creation data may be partial.</div>}
        {accountNotice && <div className="notice" role="status">{accountNotice}</div>}
        {error && <div className="error" role="alert">{error}</div>}
        {loading ? <div className="admin-loading">Loading {tab === "users" ? "users" : "report"}…</div> : tab === "users" ? <section className="admin-report-card"><div className="account-guidance"><strong>Temporary-password workflow</strong><span>New users must replace their temporary password the first time they sign in. Communicate temporary passwords through a separate secure channel.</span></div><div className="admin-table-wrap"><table className="admin-table"><thead><tr><th>Username</th><th>Email</th><th>Role</th><th>Status</th><th>Created</th><th>Action</th></tr></thead><tbody>{accounts.map((account) => <tr key={account.username}><td>{account.username}</td><td>{account.email}</td><td>{label(account.role)}</td><td>{account.enabled ? (account.status === "FORCE_CHANGE_PASSWORD" ? "Temporary password" : label(account.status.toLowerCase())) : "Disabled"}</td><td>{account.createdAt ? new Date(account.createdAt).toLocaleString() : "—"}</td><td><button className="danger-button" disabled={account.username === username || deletingUsername === account.username} title={account.username === username ? "The signed-in account cannot delete itself" : "Delete user"} onClick={() => void deleteAccount(account)}>{deletingUsername === account.username ? "Deleting…" : "Delete"}</button></td></tr>)}</tbody></table>{!accounts.length && <p className="admin-empty">No managed users were found.</p>}</div></section> : tab === "overview" ? <>
          <section className="metric-grid">
            <article><span>Active users</span><strong>{formatNumber(summary.active_users)}</strong></article>
            <article><span>Sessions created</span><strong>{formatNumber(summary.sessions_created)}</strong></article>
            <article><span>Agent requests</span><strong>{formatNumber(summary.agent_requests)}</strong></article>
            <article><span>Completion rate</span><strong>{number(summary.completion_rate).toFixed(1)}%</strong></article>
            <article><span>Total tokens</span><strong>{formatNumber(summary.total_tokens)}</strong></article>
            <article><span>Average tokens</span><strong>{formatNumber(summary.average_tokens)}</strong></article>
            <article><span>Recorded matter time</span><strong>{formatDuration(summary.recorded_seconds)}</strong></article>
            <article><span>Failed requests</span><strong>{formatNumber(summary.failed_requests)}</strong></article>
          </section>
          <section className="admin-note"><h2>Metric boundaries</h2><p>Recorded matter time comes from Start, Stop, Reset, and logout timer segments. It is an application metric and must not be treated automatically as a measure of employee performance.</p><p>Token totals use provider-reported values when available; deterministic local-mode values are marked as estimates in the token report.</p><small>Last refreshed {data.lastRefreshed ? new Date(data.lastRefreshed).toLocaleString() : "—"}</small></section>
        </> : <div className="admin-reports">{groups.map((group, index) => <section className="admin-report-card" key={group.title}><h2>{group.title}</h2>{index === 0 && tab !== "audit" && <MiniBars rows={group.rows} valueKey={tab === "usage" ? "events" : tab === "tokens" ? "total_tokens" : "recorded_seconds"} />}<DataTable rows={group.rows} onUser={group.title.endsWith("by user") ? openUser : undefined} /></section>)}</div>}
      </main>
    </div>
    {selectedUser && <div className="dialog-backdrop"><section className="dialog" role="dialog" aria-modal="true" aria-labelledby="admin-user-title"><h2 id="admin-user-title">User summary</h2><DataTable rows={[selectedUser]} /><div className="dialog-actions"><button className="primary" onClick={() => setSelectedUser(null)}>Close</button></div></section></div>}
    {createUserOpen && <CreateManagedUserDialog onCancel={() => setCreateUserOpen(false)} onCreate={createAccount} />}
  </div>;
}

function CreateManagedUserDialog({ onCancel, onCreate }: { onCancel: () => void; onCreate: (input: { username: string; email: string; temporaryPassword: string; role: ManagedAccount["role"] }) => Promise<void> }) {
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  return <div className="dialog-backdrop"><section className="dialog" role="dialog" aria-modal="true" aria-labelledby="create-managed-user-title"><h2 id="create-managed-user-title">Create User</h2><p>The user will be required to choose a permanent password at first sign-in.</p><form onSubmit={(event) => { event.preventDefault(); setSaving(true); setError(""); const data = new FormData(event.currentTarget); const temporaryPassword = String(data.get("temporaryPassword") ?? ""); const confirmation = String(data.get("confirmation") ?? ""); if (temporaryPassword !== confirmation) { setError("The temporary passwords do not match."); setSaving(false); return; } void onCreate({ username: String(data.get("username") ?? ""), email: String(data.get("email") ?? ""), temporaryPassword, role: String(data.get("role") ?? "user") as ManagedAccount["role"] }).catch((reason) => setError((reason as Error).message)).finally(() => setSaving(false)); }}><label>Email<input name="email" type="email" autoComplete="off" required autoFocus /></label><label>Username<input name="username" pattern="[a-z][a-z0-9_-]{2,31}" autoComplete="off" required /></label><label>Role<select name="role" defaultValue="user"><option value="user">User</option><option value="expert">Expert reviewer</option><option value="admin">Administrator</option></select></label><label>Temporary Password<input name="temporaryPassword" type="password" autoComplete="new-password" minLength={12} required /></label><label>Confirm Temporary Password<input name="confirmation" type="password" autoComplete="new-password" minLength={12} required /></label><p className="password-rules">Use at least 12 characters, including uppercase, lowercase, number, and symbol.</p>{error && <div className="error" role="alert">{error}</div>}<div className="dialog-actions"><button type="button" className="ghost" onClick={onCancel} disabled={saving}>Cancel</button><button className="primary" disabled={saving}>{saving ? "Creating…" : "Create User"}</button></div></form></section></div>;
}
