import { FormEvent, useEffect, useMemo, useState } from "react";
import { getToken, request, setToken } from "./api";
import { AdminPortal } from "./AdminPortal";

type User = { id: string; username: string; role: string; publicUsername: string | null };
type SessionSummary = { id: string; client_no: string; matter_no: string; title: string; permission: string; public_id?: string; updated_at?: string; elapsed_seconds: number; timer_started_at: string | null; total_tokens_used: number; document_count: number; document_bytes: number | string };
type StoredDocument = { id: string; filename: string; content_type: string; size_bytes: number; created_at: string };
type DocumentAnalysis = { filename: string; context: string; terms: { term: string; suggested_syntax: string; explanation: string }[]; token_usage: number; model_provider: string; model_name: string; limitations: string[] };
type Message = { id: string; role: string; content: string; result?: AgentResult; document_analysis?: DocumentAnalysis; created_at: string };
type AgentResult = {
  status: string;
  interpreted_objective: string;
  required_concepts?: string[];
  relationships?: string[];
  exclusions?: string[];
  missing_information?: string[];
  strategy: string;
  query?: string;
  explanation: string;
  clarification_question?: string;
  confidence?: string;
  alternatives: { query: string; strategy: string }[];
  diagnostics: { severity: string; rule: string }[];
  critic: { approved: boolean; issues: string[]; notes: string };
  limitations: string[];
  syntax_contract: string;
  model_provider?: string;
  model_name?: string;
  token_usage?: number;
};
type SessionDetail = { session: SessionSummary & { version: number }; messages: Message[]; shares: { username: string; permission: string }[]; documents: StoredDocument[] };
type TimeEntry = { id: string; client_no: string; matter_no: string; title: string; elapsed_seconds: number };

function formatElapsed(value: number) {
  const total = Math.max(0, Number(value) || 0);
  return [Math.floor(total / 3600), Math.floor((total % 3600) / 60), total % 60]
    .map((part) => String(part).padStart(2, "0"))
    .join(":");
}

export function App() {
  const [user, setUser] = useState<User | null>(null);
  const [sessions, setSessions] = useState<SessionSummary[]>([]);
  const [active, setActive] = useState<SessionDetail | null>(null);
  const [notice, setNotice] = useState("");
  const [uploadNotice, setUploadNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const [progressStage, setProgressStage] = useState("");
  const [newSessionOpen, setNewSessionOpen] = useState(false);
  const [shareTarget, setShareTarget] = useState<SessionSummary | null>(null);
  const [documentUploadOpen, setDocumentUploadOpen] = useState(false);
  const [manageFilesTarget, setManageFilesTarget] = useState<SessionSummary | null>(null);
  const [preferredDocumentId, setPreferredDocumentId] = useState("");
  const [adminOpen, setAdminOpen] = useState(window.location.pathname.startsWith("/admin"));

  const loadSessions = async () => {
    const data = await request<{ sessions: SessionSummary[] }>("/sessions");
    setSessions(data.sessions);
  };

  const loadSession = async (id: string) => {
    const data = await request<SessionDetail>(`/sessions/${id}`);
    setActive(data);
  };

  useEffect(() => {
    if (!getToken()) return;
    request<{ user: User }>("/me")
      .then(({ user: current }) => {
        setUser(current);
        return loadSessions();
      })
      .catch(() => setToken(null));
  }, []);

  const latestResult = useMemo(() => {
    return [...(active?.messages ?? [])].reverse().find((item) => item.result)?.result;
  }, [active]);

  if (!user) {
    return <Welcome onAuthenticated={(next, token, persistent) => { setToken(token, persistent); setUser(next); void loadSessions(); }} />;
  }

  const createSession = async (clientNo: string, matterNo: string, title: string) => {
    const data = await request<{ session: SessionSummary }>("/sessions", { method: "POST", body: JSON.stringify({ clientNo, matterNo, title }) });
    setNewSessionOpen(false);
    await loadSessions();
    await loadSession(data.session.id);
  };

  const runAgent = async (objective: string, strategy: string, documentId?: string) => {
    if (!active) return;
    setBusy(true);
    setNotice("");
    const stages = documentId
      ? ["Opening the selected PDF…", "Reading the document…", "Applying your instructions…", "Developing proposed search terms…", "Reviewing the results…"]
      : ["Reading your request…", "Interpreting search intent…", "Designing dtSearch syntax…", "Validating the proposed query…", "Reviewing intent alignment…"];
    let stageIndex = 0;
    setProgressStage(stages[stageIndex]);
    const progressTimer = window.setInterval(() => {
      stageIndex = Math.min(stageIndex + 1, stages.length - 1);
      setProgressStage(stages[stageIndex]);
    }, 1400);
    try {
      await request(`/sessions/${active.session.id}/run`, { method: "POST", body: JSON.stringify({ objective, strategy, documentId }) });
      await Promise.all([loadSession(active.session.id), loadSessions()]);
    } catch (error) {
      setNotice((error as Error).message);
    } finally {
      window.clearInterval(progressTimer);
      setProgressStage("");
      setBusy(false);
    }
  };

  const signOut = async () => {
    try {
      const data = await request<{ timeEntries: TimeEntry[] }>("/logout", {
        method: "POST",
        body: JSON.stringify({ sessionId: active?.session.id }),
      });
      if (data.timeEntries.length) {
        const lines = data.timeEntries.map((entry) => `${entry.client_no} · ${entry.matter_no}: ${formatElapsed(entry.elapsed_seconds)}`);
        window.alert(`Time logged\n\n${lines.join("\n")}`);
      }
    } finally {
      setToken(null);
      setUser(null);
      setActive(null);
      setSessions([]);
    }
  };

  const deleteSession = async (session: SessionSummary) => {
    if (!window.confirm(`Delete session "${session.title}"? This cannot be undone.`)) return;
    await request(`/sessions/${session.id}`, { method: "DELETE" });
    if (active?.session.id === session.id) setActive(null);
    await loadSessions();
  };

  const clearSession = async () => {
    if (!active || !window.confirm("Clear this session's conversation and proposal review? Uploaded PDFs, the timer, and the session itself will be preserved.")) return;
    setNotice("");
    setUploadNotice("");
    try {
      await request(`/sessions/${active.session.id}/clear`, { method: "POST" });
      await Promise.all([loadSession(active.session.id), loadSessions()]);
    } catch (error) {
      setNotice((error as Error).message);
    }
  };

  const togglePublic = async (session: SessionSummary) => {
    await request(`/sessions/${session.id}/publish`, { method: session.public_id ? "DELETE" : "POST" });
    await Promise.all([loadSessions(), active?.session.id === session.id ? loadSession(session.id) : Promise.resolve()]);
  };

  const formatBytes = (value: number | string) => {
    const bytes = Number(value ?? 0);
    if (bytes < 1024) return `${bytes} B`;
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
    return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  };

  const showAdministration = () => {
    window.history.pushState({}, "", "/admin");
    setAdminOpen(true);
  };
  const showWorkspace = () => {
    window.history.pushState({}, "", "/");
    setAdminOpen(false);
  };

  if (adminOpen && user.role === "admin") {
    return <AdminPortal username={user.username} onBack={showWorkspace} onSignOut={() => void signOut()} />;
  }

  return (
    <div className="shell">
      <header className="topbar">
        <div><span className="brand-mark">NL</span><strong>NLtodtSearch</strong><span className="pilot">LOCAL PILOT</span></div>
        <div className="top-actions">
          <span className="identity">{user.username} · {user.role}</span>
          {user.role === "admin" && <button className="ghost" onClick={showAdministration}>Administration</button>}
          <button className="ghost" onClick={() => void signOut()}>Sign out</button>
        </div>
      </header>
      <div className="workspace">
        <aside className="sessions-panel">
          <button className="primary full" title="Click the button to start a new session." onClick={() => setNewSessionOpen(true)}>New session</button>
          <h2>Query sessions</h2>
          <div className="session-list">
            {sessions.map((session) => (
              <article key={session.id} className={`session-card ${active?.session.id === session.id ? "active" : ""}`}>
                <span className="matter-caption">{session.client_no} · {session.matter_no}</span>
                <strong>{session.title}</strong>
                <span>{session.permission}{session.public_id ? " · public" : ""}</span>
                <div className="session-card-actions">
                  <button title="Load a previous session" onClick={() => void loadSession(session.id)}>Load</button>
                  {session.permission === "owner" && <button title="Make session public to all users" onClick={() => void togglePublic(session)}>{session.public_id ? "Unpublish" : "Make Public"}</button>}
                  {session.permission === "owner" && <button title="Make session available to a selected user(s)" onClick={() => setShareTarget(session)}>Share Session</button>}
                  {session.permission === "owner" && <button title="Delete session" onClick={() => void deleteSession(session)}>Delete Session</button>}
                  {session.permission === "owner" && <button title="View, analyze, or delete uploaded files" onClick={() => setManageFilesTarget(session)}>Manage Files</button>}
                </div>
                <span className="session-file-count">Documents: {session.document_count ?? 0} · {formatBytes(session.document_bytes)}</span>
                <span className="session-token-count">Total Tokens Used: {(session.total_tokens_used ?? 0).toLocaleString()}</span>
              </article>
            ))}
            {!sessions.length && <p className="muted">Create a session to begin.</p>}
          </div>
        </aside>

        <main className="conversation">
          {active ? (
            <>
              <div className="conversation-heading">
                <div><span className="eyebrow">CLIENT {active.session.client_no} · MATTER {active.session.matter_no}</span><h1>{active.session.title}</h1></div>
                <BillingTimer session={active.session} onUpdated={() => Promise.all([loadSession(active.session.id), loadSessions()]).then(() => undefined)} />
              </div>
              <div className="not-executed">Advisory only — this application never connects to or executes against a dtSearch index.</div>
              <div className="messages" aria-live="polite">
                {active.messages.map((message) => (
                  <article key={message.id} className={`message ${message.role}`}>
                    <span className="message-label">{message.role === "user" ? "You" : "Agent"}</span>
                    <p>{message.content}</p>
                    {message.result?.query && <code className="inline-query">{message.result.query}</code>}
                    {message.document_analysis && <DocumentTermResults analysis={message.document_analysis} />}
                  </article>
                ))}
                {progressStage && <article className="message assistant progress-message"><span className="message-label">Agent progress</span><p><span className="activity-dot"/> {progressStage}</p></article>}
                {!active.messages.length && <div className="empty-state"><h2>Describe the material you want to find</h2><p>The bounded agent will interpret, plan, generate, lint, and review a proposed dtSearch 2026.01 query.</p></div>}
              </div>
              {notice && <div className="error" role="alert">{notice}</div>}
              {uploadNotice && <div className="notice upload-confirmation" role="status">{uploadNotice}</div>}
              <Composer documents={active.documents ?? []} preferredDocumentId={preferredDocumentId} disabled={busy || active.session.permission === "viewer"} busy={busy} onSubmit={runAgent} onUpload={() => { setUploadNotice(""); setDocumentUploadOpen(true); }} onClearSession={clearSession} />
            </>
          ) : (
            <div className="empty-state centered"><span className="brand-mark large">NL</span><h1>Select or create a session</h1><p>Private by default. Share or publish only after reviewing the exact content.</p></div>
          )}
        </main>

        <aside className="review-panel">
          <span className="eyebrow">PROPOSAL REVIEW</span>
          {latestResult ? <Review result={latestResult} /> : <p className="muted">A structured proposal and its automated findings will appear here.</p>}
        </aside>
      </div>
      {newSessionOpen && <NewSessionDialog username={user.username} onCancel={() => setNewSessionOpen(false)} onSave={createSession} />}
      {shareTarget && <ShareSessionDialog session={shareTarget} onCancel={() => setShareTarget(null)} onShared={async () => { setShareTarget(null); if (active?.session.id === shareTarget.id) await loadSession(shareTarget.id); }} />}
      {documentUploadOpen && active && <DocumentUploadDialog session={active.session} onCancel={() => setDocumentUploadOpen(false)} onComplete={async (document) => { setDocumentUploadOpen(false); setPreferredDocumentId(document.id); setUploadNotice(`“${document.filename}” uploaded successfully and is selected for analysis. Enter your instructions below.`); await Promise.all([loadSession(active.session.id), loadSessions()]); }} />}
      {manageFilesTarget && <ManageFilesDialog session={manageFilesTarget} onCancel={() => setManageFilesTarget(null)} onChanged={async () => { await loadSessions(); if (active?.session.id === manageFilesTarget.id) await loadSession(manageFilesTarget.id); }} />}
    </div>
  );
}

type AuthMode = "login" | "register" | "forgot-username" | "forgot-password" | "reset-password" | "new-password" | "help";

function isManagedPasswordValid(password: string) {
  return password.length >= 12
    && /[A-Z]/.test(password)
    && /[a-z]/.test(password)
    && /[0-9]/.test(password)
    && /[^A-Za-z0-9]/.test(password);
}

function Welcome({ onAuthenticated }: { onAuthenticated: (user: User, token: string, persistent: boolean) => void }) {
  const accountRecoveryEnabled = false;
  const managedAccounts = import.meta.env.VITE_AUTH_MODE === "cognito";
  const resetToken = new URLSearchParams(window.location.search).get("resetToken");
  const [mode, setMode] = useState<AuthMode>(accountRecoveryEnabled && resetToken ? "reset-password" : "login");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [challenge, setChallenge] = useState({ username: "", session: "", persistent: false });
  const changeMode = (next: AuthMode) => { setError(""); setNotice(""); setMode(next); };

  const submitLogin = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setError("");
    const data = new FormData(event.currentTarget);
    const persistent = data.get("keepLoggedIn") === "on";
    try {
      const result = await request<{ user?: User; token?: string; challenge?: string; challengeSession?: string; username?: string }>("/auth/login", {
        method: "POST",
        body: JSON.stringify({ identifier: data.get("identifier"), password: data.get("password"), keepLoggedIn: persistent }),
      }, false);
      if (result.challenge === "NEW_PASSWORD_REQUIRED") {
        setChallenge({ username: result.username ?? String(data.get("identifier")), session: result.challengeSession ?? "", persistent });
        changeMode("new-password");
      } else if (result.user && result.token) {
        onAuthenticated(result.user, result.token, persistent);
      } else {
        throw new Error("Sign-in did not return a usable session");
      }
    } catch (reason) { setError((reason as Error).message); }
  };

  const submitNewPassword = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setError("");
    const data = new FormData(event.currentTarget);
    const password = String(data.get("password") ?? "");
    const confirmation = String(data.get("confirmPassword") ?? "");
    if (!isManagedPasswordValid(password) || password !== confirmation) {
      setError("Use at least 12 characters with an uppercase letter, lowercase letter, number, and symbol. Both entries must match.");
      return;
    }
    try {
      const result = await request<{ user: User; token: string }>("/auth/new-password", {
        method: "POST",
        body: JSON.stringify({
          username: challenge.username,
          challengeSession: challenge.session,
          newPassword: password,
          confirmPassword: confirmation,
          keepLoggedIn: challenge.persistent,
        }),
      }, false);
      onAuthenticated(result.user, result.token, challenge.persistent);
    } catch (reason) { setError((reason as Error).message); }
  };

  const submitRegistration = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setError("");
    const data = new FormData(event.currentTarget);
    try {
      const result = await request<{ user: User; token: string }>("/auth/register", {
        method: "POST",
        body: JSON.stringify({ email: data.get("email"), username: data.get("username"), password: data.get("password"), confirmPassword: data.get("confirmPassword") }),
      }, false);
      onAuthenticated(result.user, result.token, false);
    } catch (reason) { setError((reason as Error).message); }
  };

  const submitForgotUsername = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setError("");
    const email = new FormData(event.currentTarget).get("email");
    try {
      const result = await request<{ found: boolean; username?: string }>("/auth/forgot-username", { method: "POST", body: JSON.stringify({ email }) }, false);
      setNotice(result.found ? `Your username is ${result.username}.` : "That email address is not in the system.");
    } catch (reason) { setError((reason as Error).message); }
  };

  const submitForgotPassword = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setError("");
    const email = new FormData(event.currentTarget).get("email");
    try {
      const result = await request<{ found: boolean; emailDelivery?: { mode: string; status: string } }>("/auth/forgot-password", { method: "POST", body: JSON.stringify({ email }) }, false);
      setNotice(result.found ? (result.emailDelivery?.mode === "outbox" ? "A reset message was queued in the local mail outbox." : "A password-reset email was sent.") : "That email address is not in the system.");
    } catch (reason) { setError((reason as Error).message); }
  };

  const submitResetPassword = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setError("");
    const data = new FormData(event.currentTarget);
    try {
      await request("/auth/reset-password", { method: "POST", body: JSON.stringify({ token: resetToken, password: data.get("password"), confirmPassword: data.get("confirmPassword") }) }, false);
      window.history.replaceState({}, "", window.location.pathname);
      changeMode("login");
      setNotice("Your password has been reset. Please sign in.");
    } catch (reason) { setError((reason as Error).message); }
  };

  return (
    <div className="welcome">
      <section className="hero">
        <div className="hero-content"><span className="eyebrow">AGENTIC AI NLtodtSearch</span><h1>Create dtSearch Queries using Natural Language</h1><h2>Safe Secure Effective Agentic AI</h2><p>Translate natural-language objectives into proposed dtSearch 2026.01 syntax with bounded revisions, visible findings, and expert review.</p><div className="boundary-grid"><div><strong>No index access</strong><span>No queries are executed against an index.</span></div><div><strong>Synthetic data only</strong><span>No real legal documents.</span></div><div><strong>Private by default</strong><span>You decide what to share.</span></div></div></div>
        <footer className="landing-footer"><a href="https://jkhancockai.net">jkhancockai.net</a><span>Contact:</span><a href="mailto:hancockjohnk@hancockai.net">hancockjohnk@hancockai.net</a><span>or</span><a href="mailto:jkhancock@gmail.com">jkhancock@gmail.com</a></footer>
      </section>
      <section className="auth-panel"><div className="auth-card"><div className="auth-logo">NLtodtSearch</div>
        {mode === "login" && <><h2>Please sign in</h2><p className="auth-intro">{managedAccounts ? "Pilot accounts are created by the administrator." : <>New to NLtodtSearch? <button className="text-link" onClick={() => changeMode("register")}>Create an Account</button></>}</p><form onSubmit={submitLogin}><label>Username or Email<input name="identifier" autoComplete="username" required autoFocus /></label><label>Password<span className="password-field"><input name="password" type={showPassword ? "text" : "password"} autoComplete="current-password" minLength={12} required/><button type="button" className="show-password" onClick={() => setShowPassword(!showPassword)}>{showPassword ? "Hide" : "Show"}</button></span></label><label className="check-row"><input name="keepLoggedIn" type="checkbox"/>Keep me logged in</label>{notice && <div className="notice">{notice}</div>}{error && <div className="error">{error}</div>}<button className="primary auth-submit" type="submit">Sign in</button></form>{accountRecoveryEnabled && <nav className="auth-links"><button onClick={() => changeMode("forgot-username")}>Forgot username</button><button onClick={() => changeMode("forgot-password")}>Forgot password</button><button onClick={() => changeMode("help")}>Can&apos;t log in</button></nav>}</>}
        {mode === "register" && !managedAccounts && <><h2>Create an Account</h2><p className="auth-intro">Already have an account? <button className="text-link" onClick={() => changeMode("login")}>Sign in</button></p><form onSubmit={submitRegistration}><label>Email<input name="email" type="email" autoComplete="email" required autoFocus/></label><label>Username<input name="username" autoComplete="username" pattern="[a-z][a-z0-9_-]{2,31}" required/></label><label>Password<input name="password" type="password" autoComplete="new-password" minLength={12} required/></label><label>Confirm Password<input name="confirmPassword" type="password" autoComplete="new-password" minLength={12} required/></label><p className="password-rules">Use at least 12 characters. Usernames begin with a lowercase letter and may contain numbers, underscores, and hyphens.</p>{error && <div className="error">{error}</div>}<button className="primary auth-submit" type="submit">Create account</button></form></>}
        {mode === "new-password" && <><h2>Choose a permanent password</h2><p className="auth-intro">Your temporary password was accepted. Set a new password to complete sign-in.</p><form onSubmit={submitNewPassword}><label>New Password<input name="password" type="password" autoComplete="new-password" minLength={12} required autoFocus/></label><label>Confirm Password<input name="confirmPassword" type="password" autoComplete="new-password" minLength={12} required/></label><p className="password-rules">Use at least 12 characters, including an uppercase letter, lowercase letter, number, and symbol.</p>{error && <div className="error">{error}</div>}<button className="primary auth-submit">Set password and sign in</button></form></>}
        {mode === "forgot-username" && <><h2>Forgot username?</h2><p className="auth-intro">Enter the email address associated with your account.</p><form onSubmit={submitForgotUsername}><label>Email<input name="email" type="email" autoComplete="email" required autoFocus/></label>{notice && <div className="notice">{notice}{notice.includes("not in") && <> <button type="button" className="text-link" onClick={() => changeMode("register")}>Create an Account</button></>}</div>}{error && <div className="error">{error}</div>}<button className="primary auth-submit">Find username</button></form><button className="text-link back-link" onClick={() => changeMode("login")}>Back to sign in</button></>}
        {mode === "forgot-password" && <><h2>Forgot password?</h2><p className="auth-intro">Enter your account email to request a secure reset link.</p><form onSubmit={submitForgotPassword}><label>Email<input name="email" type="email" autoComplete="email" required autoFocus/></label>{notice && <div className="notice">{notice}</div>}{error && <div className="error">{error}</div>}<button className="primary auth-submit">Send reset email</button></form><button className="text-link back-link" onClick={() => changeMode("login")}>Back to sign in</button></>}
        {mode === "reset-password" && <><h2>Reset password</h2><p className="auth-intro">Choose a new password of at least 12 characters.</p><form onSubmit={submitResetPassword}><label>New Password<input name="password" type="password" autoComplete="new-password" minLength={12} required autoFocus/></label><label>Confirm Password<input name="confirmPassword" type="password" autoComplete="new-password" minLength={12} required/></label>{error && <div className="error">{error}</div>}<button className="primary auth-submit">Reset password</button></form></>}
        {mode === "help" && <><h2>Can&apos;t log in?</h2><p className="auth-intro">Recover your username or reset your password using the email address on your account.</p><div className="help-actions"><button className="ghost" onClick={() => changeMode("forgot-username")}>Recover username</button><button className="ghost" onClick={() => changeMode("forgot-password")}>Reset password</button></div><p className="support-copy">Still need help? Email <a href="mailto:hancockjohnk@hancockai.net">hancockjohnk@hancockai.net</a>.</p><button className="text-link back-link" onClick={() => changeMode("login")}>Back to sign in</button></>}
      </div></section>
    </div>
  );
}

function NewSessionDialog({ username, onCancel, onSave }: { username: string; onCancel: () => void; onSave: (clientNo: string, matterNo: string, title: string) => Promise<void> }) {
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  return <div className="dialog-backdrop" role="presentation"><section className="dialog" role="dialog" aria-modal="true" aria-labelledby="new-session-title"><h2 id="new-session-title">Start a new session</h2><p>Associate this search session with a client and matter.</p><form onSubmit={(event) => { event.preventDefault(); setSaving(true); setError(""); const data = new FormData(event.currentTarget); void onSave(String(data.get("clientNo")), String(data.get("matterNo")), String(data.get("title"))).catch((reason) => setError((reason as Error).message)).finally(() => setSaving(false)); }}><label>Client No.<input name="clientNo" maxLength={40} required autoFocus/></label><label>Matter No.<input name="matterNo" maxLength={40} required/></label><label>Session Title<input name="title" maxLength={120} required/></label><label>Username<input value={username} readOnly aria-readonly="true"/></label>{error && <div className="error">{error}</div>}<div className="dialog-actions"><button type="button" className="ghost" onClick={onCancel}>Cancel</button><button className="primary" disabled={saving}>{saving ? "Saving…" : "Save"}</button></div></form></section></div>;
}

function BillingTimer({ session, onUpdated }: { session: SessionSummary; onUpdated: () => Promise<void> }) {
  const [now, setNow] = useState(Date.now());
  const [working, setWorking] = useState(false);
  useEffect(() => {
    if (!session.timer_started_at) return;
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [session.timer_started_at]);
  const runningSeconds = session.timer_started_at ? Math.max(0, Math.floor((now - new Date(session.timer_started_at).getTime()) / 1000)) : 0;
  const total = (session.elapsed_seconds ?? 0) + runningSeconds;
  const update = async (action: "start" | "stop" | "reset") => { setWorking(true); try { await request(`/sessions/${session.id}/timer/${action}`, { method: "POST" }); await onUpdated(); } finally { setWorking(false); } };
  const formatted = [Math.floor(total / 3600), Math.floor((total % 3600) / 60), total % 60].map((part) => String(part).padStart(2, "0")).join(":");
  return <div className="session-metrics"><span className="token-count">Tokens <strong>{(session.total_tokens_used ?? 0).toLocaleString()}</strong></span><div className="billing-timer" aria-label="Matter billing timer"><span>Time <strong>{formatted}</strong></span>{session.permission === "owner" && <><button className="ghost" disabled={working || Boolean(session.timer_started_at)} onClick={() => void update("start")}>Start</button><button className="ghost" disabled={working || !session.timer_started_at} onClick={() => void update("stop")}>Stop</button><button className="ghost" title="Reset session timer to 00:00:00" disabled={working || (!session.timer_started_at && total === 0)} onClick={() => void update("reset")}>Reset</button></>}</div></div>;
}

function ShareSessionDialog({ session, onCancel, onShared }: { session: SessionSummary; onCancel: () => void; onShared: () => Promise<void> }) {
  const [lookup, setLookup] = useState("");
  const [matches, setMatches] = useState<{ username: string; email: string }[]>([]);
  const [email, setEmail] = useState("");
  const [firstName, setFirstName] = useState("");
  const [lastName, setLastName] = useState("");
  const [error, setError] = useState("");
  const findUsers = async () => { setError(""); try { const data = await request<{ users: typeof matches }>(`/users/lookup?q=${encodeURIComponent(lookup)}`); setMatches(data.users); } catch (reason) { setError((reason as Error).message); } };
  return <div className="dialog-backdrop" role="presentation"><section className="dialog" role="dialog" aria-modal="true" aria-labelledby="share-session-title"><h2 id="share-session-title">Share session</h2><p>{session.client_no} · {session.matter_no} · {session.title}</p><div className="user-lookup"><label>Find a registered user<input value={lookup} onChange={(event) => setLookup(event.target.value)} placeholder="Username or email"/></label><button type="button" className="ghost" disabled={lookup.trim().length < 2} onClick={() => void findUsers()}>Look up</button></div>{matches.length > 0 && <div className="lookup-results">{matches.map((match) => <button key={match.username} type="button" onClick={() => { setEmail(match.email); setMatches([]); }}>{match.username} · {match.email}</button>)}</div>}<form onSubmit={(event) => { event.preventDefault(); setError(""); void request(`/sessions/${session.id}/shares`, { method: "POST", body: JSON.stringify({ email, firstName, lastName, permission: "viewer" }) }).then(onShared).catch((reason) => setError((reason as Error).message)); }}><label>Email address<input type="email" value={email} onChange={(event) => setEmail(event.target.value)} required/></label><label>First name<input value={firstName} onChange={(event) => setFirstName(event.target.value)} required/></label><label>Last name<input value={lastName} onChange={(event) => setLastName(event.target.value)} required/></label>{error && <div className="error">{error}</div>}<div className="dialog-actions"><button type="button" className="ghost" onClick={onCancel}>Cancel</button><button className="primary">Share</button></div></form></section></div>;
}

function DocumentUploadDialog({ session, onCancel, onComplete }: { session: SessionSummary; onCancel: () => void; onComplete: (document: StoredDocument) => Promise<void> }) {
  const [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!file) return;
    setBusy(true);
    setError("");
    try {
      const body = new FormData();
      body.append("file", file);
      const token = getToken();
      const response = await fetch(`/api/sessions/${session.id}/documents`, { method: "POST", headers: token ? { authorization: `Bearer ${token}` } : {}, body });
      const result = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(result.error ?? `Upload failed (${response.status})`);
      await onComplete(result.document as StoredDocument);
    } catch (reason) {
      setError((reason as Error).message);
    } finally {
      setBusy(false);
    }
  };
  return <div className="dialog-backdrop" role="presentation"><section className="dialog document-dialog" role="dialog" aria-modal="true" aria-labelledby="document-upload-title"><h2 id="document-upload-title">Upload a PDF</h2><p>Store a PDF in this private session. After upload, select it under PDF context in the main conversation and tell the agent how to use it.</p><form onSubmit={submit}><label>PDF document<input type="file" accept="application/pdf,.pdf" required onChange={(event) => setFile(event.target.files?.[0] ?? null)}/></label>{file && <p className="upload-selection">Selected: <strong>{file.name}</strong> ({(file.size / (1024 * 1024)).toFixed(1)} MB)</p>}<p className="upload-note">PDF only · maximum 25 MB</p>{error && <div className="error">{error}</div>}<div className="dialog-actions"><button type="button" className="ghost" disabled={busy} onClick={onCancel}>Cancel</button><button className="primary" disabled={busy || !file}>{busy ? "Uploading…" : "Upload PDF"}</button></div></form></section></div>;
}

function ManageFilesDialog({ session, onCancel, onChanged }: { session: SessionSummary; onCancel: () => void; onChanged: () => Promise<void> }) {
  const [documents, setDocuments] = useState<StoredDocument[]>([]);
  const [selected, setSelected] = useState<string[]>([]);
  const [analysisDocument, setAnalysisDocument] = useState("");
  const [context, setContext] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const loadDocuments = async () => {
    const data = await request<{ documents: StoredDocument[] }>(`/sessions/${session.id}/documents`);
    setDocuments(data.documents);
    setSelected((current) => current.filter((id) => data.documents.some((item) => item.id === id)));
  };
  useEffect(() => { void loadDocuments().catch((reason) => setError((reason as Error).message)); }, [session.id]);
  const formatBytes = (bytes: number) => bytes < 1024 * 1024 ? `${(bytes / 1024).toFixed(1)} KB` : `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  const deleteSelected = async () => {
    if (!selected.length || !window.confirm(`Delete ${selected.length} selected file(s)? This cannot be undone.`)) return;
    setBusy(true); setError("");
    try { await Promise.all(selected.map((id) => request(`/sessions/${session.id}/documents/${id}`, { method: "DELETE" }))); await loadDocuments(); await onChanged(); }
    catch (reason) { setError((reason as Error).message); }
    finally { setBusy(false); }
  };
  const deleteAll = async () => {
    if (!documents.length || !window.confirm(`Delete all ${documents.length} files from this session? This cannot be undone.`)) return;
    setBusy(true); setError("");
    try { await request(`/sessions/${session.id}/documents`, { method: "DELETE" }); setDocuments([]); setSelected([]); await onChanged(); }
    catch (reason) { setError((reason as Error).message); }
    finally { setBusy(false); }
  };
  const analyze = async () => {
    if (!analysisDocument || !context.trim()) return;
    setBusy(true); setError("");
    try { await request(`/sessions/${session.id}/documents/${analysisDocument}/analyze`, { method: "POST", body: JSON.stringify({ context }) }); setContext(""); await onChanged(); }
    catch (reason) { setError((reason as Error).message); }
    finally { setBusy(false); }
  };
  return <div className="dialog-backdrop" role="presentation"><section className="dialog manage-files-dialog" role="dialog" aria-modal="true" aria-labelledby="manage-files-title"><h2 id="manage-files-title">Manage Files</h2><p>{session.client_no} · {session.matter_no} · {session.title}</p>{documents.length ? <div className="file-list">{documents.map((document) => <label key={document.id}><input type="checkbox" checked={selected.includes(document.id)} onChange={(event) => setSelected(event.target.checked ? [...selected, document.id] : selected.filter((id) => id !== document.id))}/><span><strong>{document.filename}</strong><small>{formatBytes(document.size_bytes)} · {new Date(document.created_at).toLocaleString()}</small></span></label>)}</div> : <p className="muted">No PDF files have been uploaded.</p>}<div className="file-delete-actions"><button className="ghost danger" disabled={busy || !selected.length} onClick={() => void deleteSelected()}>Delete Selected</button><button className="ghost danger" disabled={busy || !documents.length} onClick={() => void deleteAll()}>Delete All Files</button></div>{documents.length > 0 && <section className="analysis-request"><h3>Request document analysis</h3><label>Document<select value={analysisDocument} onChange={(event) => setAnalysisDocument(event.target.value)}><option value="">Select a PDF</option>{documents.map((document) => <option key={document.id} value={document.id}>{document.filename}</option>)}</select></label><label>Instructions for the agent<textarea value={context} onChange={(event) => setContext(event.target.value)} maxLength={10000} placeholder="Tell the agent exactly what analysis to perform."/></label><button className="primary" disabled={busy || !analysisDocument || !context.trim()} onClick={() => void analyze()}>{busy ? "Working…" : "Analyze Selected PDF"}</button></section>}{error && <div className="error">{error}</div>}<div className="dialog-actions"><button className="ghost" disabled={busy} onClick={onCancel}>Close</button></div></section></div>;
}

function DocumentTermResults({ analysis }: { analysis: DocumentAnalysis }) {
  const [copied, setCopied] = useState(false);
  const [exporting, setExporting] = useState(false);
  const copyTable = async () => {
    const plainText = ["Proposed dtSearch Term\tExplanation", ...analysis.terms.map((item) => `${item.suggested_syntax}\t${item.explanation.replaceAll("\t", " ").replaceAll("\n", " ")}`)].join("\n");
    const escapeHtml = (value: string) => value.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;");
    const html = `<table><thead><tr><th>Proposed dtSearch Term</th><th>Explanation</th></tr></thead><tbody>${analysis.terms.map((item) => `<tr><td>${escapeHtml(item.suggested_syntax)}</td><td>${escapeHtml(item.explanation)}</td></tr>`).join("")}</tbody></table>`;
    try {
      if (navigator.clipboard.write && typeof ClipboardItem !== "undefined") {
        await navigator.clipboard.write([new ClipboardItem({ "text/plain": new Blob([plainText], { type: "text/plain" }), "text/html": new Blob([html], { type: "text/html" }) })]);
      } else {
        await navigator.clipboard.writeText(plainText);
      }
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2200);
    } catch {
      const textarea = document.createElement("textarea");
      textarea.value = plainText;
      textarea.style.position = "fixed";
      textarea.style.opacity = "0";
      document.body.appendChild(textarea);
      textarea.select();
      document.execCommand("copy");
      textarea.remove();
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2200);
    }
  };
  const exportToExcel = async () => {
    const savePicker = (window as typeof window & { showSaveFilePicker?: (options: { types: { description: string; accept: Record<string, string[]> }[]; excludeAcceptAllOption: boolean }) => Promise<{ createWritable: () => Promise<{ write: (data: Blob) => Promise<void>; close: () => Promise<void> }> }> }).showSaveFilePicker;
    if (!savePicker) {
      window.alert("Your browser does not support choosing an Excel save location. Use the current version of Chrome or Microsoft Edge.");
      return;
    }
    try {
      const handle = await savePicker({
        types: [{ description: "Excel workbook", accept: { "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet": [".xlsx"] } }],
        excludeAcceptAllOption: true,
      });
      setExporting(true);
      const { Workbook } = await import("exceljs");
      const workbook = new Workbook();
      workbook.creator = "NLtodtSearch";
      const worksheet = workbook.addWorksheet("dtSearch Terms", { views: [{ state: "frozen", ySplit: 1 }] });
      worksheet.columns = [
        { header: "Proposed dtSearch Term", key: "term", width: 42 },
        { header: "Explanation", key: "explanation", width: 100 },
      ];
      analysis.terms.forEach((item) => worksheet.addRow({ term: item.suggested_syntax, explanation: item.explanation }));
      const header = worksheet.getRow(1);
      header.font = { bold: true, color: { argb: "FFF6F1E6" } };
      header.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF17362A" } };
      header.alignment = { vertical: "middle", horizontal: "left" };
      header.height = 24;
      worksheet.autoFilter = { from: "A1", to: `B${analysis.terms.length + 1}` };
      worksheet.eachRow((row, rowNumber) => {
        row.alignment = { vertical: "top", wrapText: true };
        if (rowNumber > 1) row.height = 36;
      });
      const buffer = await workbook.xlsx.writeBuffer();
      const bytes = new Uint8Array(buffer);
      const writable = await handle.createWritable();
      await writable.write(new Blob([bytes], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }));
      await writable.close();
    } catch (error) {
      if ((error as { name?: string }).name !== "AbortError") window.alert(`Excel export failed: ${(error as Error).message}`);
    } finally {
      setExporting(false);
    }
  };
  return <section className="document-results"><div className="document-results-heading"><h3>{analysis.terms.length} proposed dtSearch terms from {analysis.filename}</h3><div className="document-export-actions"><button type="button" className="ghost" onClick={() => void copyTable()}>{copied ? "Copied" : "Copy Table"}</button><button type="button" className="ghost" disabled={exporting} onClick={() => void exportToExcel()}>{exporting ? "Exporting…" : "Export to Excel"}</button></div></div><div className="term-table-wrap"><table className="term-table"><thead><tr><th scope="col">Proposed dtSearch Term</th><th scope="col">Explanation</th></tr></thead><tbody>{analysis.terms.map((item) => <tr key={`${item.term}-${item.suggested_syntax}`}><td><code>{item.suggested_syntax}</code>{item.term !== item.suggested_syntax && <small>{item.term}</small>}</td><td>{item.explanation}</td></tr>)}</tbody></table></div><small>{analysis.model_provider} · {analysis.model_name} · {analysis.token_usage.toLocaleString()} tokens</small></section>;
}

function Composer({ documents, preferredDocumentId, disabled, busy, onSubmit, onUpload, onClearSession }: { documents: StoredDocument[]; preferredDocumentId: string; disabled: boolean; busy: boolean; onSubmit: (objective: string, strategy: string, documentId?: string) => void; onUpload: () => void; onClearSession: () => Promise<void> }) {
  const [objective, setObjective] = useState("");
  const [strategy, setStrategy] = useState("balanced");
  const [documentId, setDocumentId] = useState("");
  const [helpOpen, setHelpOpen] = useState(false);
  useEffect(() => { if (documentId && !documents.some((document) => document.id === documentId)) setDocumentId(""); }, [documents, documentId]);
  useEffect(() => { if (preferredDocumentId && documents.some((document) => document.id === preferredDocumentId)) setDocumentId(preferredDocumentId); }, [documents, preferredDocumentId]);
  return <form className="composer" onSubmit={(event) => { event.preventDefault(); if (objective.trim()) { onSubmit(objective, strategy, documentId || undefined); setObjective(""); } }}><textarea value={objective} onChange={(event) => setObjective(event.target.value)} placeholder={documentId ? "Tell the agent how to use the selected PDF to develop dtSearch terms" : "Example: Find invoices and wire payments involving Acme"} disabled={disabled} maxLength={10000}/><div className="pdf-context"><label>PDF context<select aria-label="PDF context" value={documentId} onChange={(event) => setDocumentId(event.target.value)} disabled={disabled}><option value="">No PDF selected</option>{documents.map((document) => <option key={document.id} value={document.id}>{document.filename}</option>)}</select></label>{documentId && <span>The agent will read this PDF and apply your instructions.</span>}</div><div className="composer-actions"><div className="composer-left-actions"><button type="button" className="ghost" title="Clear the input box" disabled={!objective || busy} onClick={() => setObjective("")}>Clear</button><button type="button" className="ghost" title="Upload and store a PDF" disabled={disabled} onClick={onUpload}>Upload PDF</button><button type="button" className="ghost danger" title="Clear the conversation and proposal review" disabled={disabled} onClick={() => void onClearSession()}>Clear Session</button></div><div className="composer-controls"><select aria-label="Search strategy" value={strategy} onChange={(event) => setStrategy(event.target.value)} disabled={disabled || Boolean(documentId)}><option value="balanced">Balanced</option><option value="precise">Precise</option><option value="broad">Broad</option><option value="compare">Compare</option></select><button type="button" className="info-button" aria-label="Explain search strategies" aria-expanded={helpOpen} onClick={() => setHelpOpen(!helpOpen)}>i</button>{helpOpen && <div className="strategy-help" role="dialog"><strong>Search strategies</strong><p><b>Balanced:</b> balances precision and recall.</p><p><b>Precise:</b> favors narrower terms and tighter relationships.</p><p><b>Broad:</b> includes more variations and looser relationships.</p><p><b>Compare:</b> produces contrasting approaches for review.</p><p>Selecting a PDF switches the request to document analysis, so this setting does not apply.</p></div>}<button className="primary" title="Submit" disabled={disabled || !objective.trim()}>{busy ? "Working…" : "Submit"}</button></div></div></form>;
}

function Review({ result }: { result: AgentResult }) {
  const relationships = result.relationships ?? [];
  const concepts = result.required_concepts ?? [];
  const missing = result.missing_information ?? [];
  return <div className="review"><div className={`status ${result.status}`}>{result.status.replaceAll("_", " ")}</div><h3>Interpreted objective</h3><p>{result.interpreted_objective}</p>{concepts.length > 0 && <><h3>Search concepts</h3><p>{concepts.join(" · ")}</p></>}{relationships.length > 0 && <><h3>Relationships</h3><ul>{relationships.map((item) => <li key={item}>{item}</li>)}</ul></>}{result.clarification_question && <><h3>Clarification needed</h3><p>{result.clarification_question}</p></>}{missing.length > 0 && <><h3>Missing information</h3><ul>{missing.map((item) => <li key={item}>{item}</li>)}</ul></>}{result.query && <><h3>Proposed query</h3><code className="query-block">{result.query}</code><button className="ghost full" onClick={() => void navigator.clipboard.writeText(result.query!)}>Copy query</button></>}<h3>Automated review</h3><p>{result.critic.approved ? "Independent intent-alignment check passed." : result.critic.issues.join(" ") || result.critic.notes}</p>{result.diagnostics.map((item, index) => <div className={`finding ${item.severity}`} key={index}>{item.rule}</div>)}{result.alternatives.length > 0 && <><h3>Alternatives</h3>{result.alternatives.map((alt) => <div className="alternative" key={alt.query}><span>{alt.strategy}</span><code>{alt.query}</code><button className="ghost full" onClick={() => void navigator.clipboard.writeText(alt.query)}>Copy query</button></div>)}</>}<h3>Generation</h3><p>{result.model_provider ?? "unknown"}{result.model_name ? ` · ${result.model_name}` : ""}{result.confidence ? ` · ${result.confidence} confidence` : ""}</p><h3>Limitations</h3><ul>{result.limitations.map((item) => <li key={item}>{item}</li>)}</ul></div>;
}
