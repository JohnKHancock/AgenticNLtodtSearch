# NL-to-dtSearch local application

This folder contains the local hybrid application specified by the PRD:

- React/Vite web client, served by nginx on `http://localhost:3000`
- Node.js/Express public API for authentication, sessions, sharing, and publishing
- private Python/FastAPI agent service for orchestration, dtSearch generation, validation, and model integration
- PostgreSQL with separate API and agent database roles

Only the web container exposes a host port. The browser reaches the API through nginx, and the Node API reaches FastAPI with a generated internal credential.

## Start

Docker Desktop must be running. From this directory:

```powershell
pwsh -File scripts/start.ps1
```

The first registered account becomes the local administrator. Later accounts are standard users. The default deterministic model mode works offline and does not consume model credits.

The landing page supports sign-in by username or email, account creation, and optional 30-day persistent sessions. Username and password recovery remain disabled for local testing. In the default `MAIL_DELIVERY_MODE=outbox`, welcome messages are written to the `app.mail_outbox` table rather than sent externally. Set `MAIL_DELIVERY_MODE=smtp`, `SMTP_URL`, and `MAIL_FROM` in `.env.local` to use an SMTP provider.

Administrators see an **Administration** button after signing in. The portal provides Overview, Usage, Tokens, Time, and Audit reports with hourly, daily, monthly, yearly, or custom ranges. Usage and Tokens include client/matter-number breakdowns. The portal also supports user and time-zone filtering, sortable and paginated tables, user summaries, and CSV/Excel exports. See [ADMIN_PORTAL.md](ADMIN_PORTAL.md) for metric definitions and coverage limits.

PDF files can be uploaded and stored privately within a session without triggering analysis. The local limit is 25 MB per PDF. Use **Manage Files** on a session card to review storage, request a specific analysis, delete selected files, or delete all session files. Stored PDFs are held in the local PostgreSQL volume and are removed automatically when their session is deleted.

The deterministic translator treats conversational wording as instructions rather than search terms. It preserves explicit dtSearch relationships such as unordered proximity (`W/N`), ordered proximity (`PRE/N`), Boolean inclusion/exclusion, quoted phrases, and recognized email-domain searches. For example, both “apple within 25 words of banana” and the same request wrapped in conversational language produce `apple W/25 banana`.

To exercise the principal workflow:

```powershell
pwsh -File scripts/smoke-test.ps1
```

The smoke test creates disposable accounts. Register your own account first if you want it to receive the bootstrap administrator role, or reset the local volume after testing as described below.

To stop the stack while retaining PostgreSQL data:

```powershell
pwsh -File scripts/stop.ps1
```

To reset all local application data, explicitly run `docker compose --env-file .env.local down --volumes` from this directory.

## Optional live model mode

The repository-root `.env` supplies `ANTHROPIC_API_KEY` and `OPENAI_API_KEY` to the private agent container. Set `MODEL_MODE=live` in the ignored `.env.local` file and restart the stack. Deterministic mode remains the repeatable testing default.

## Current local-release boundaries

Implemented: local authentication, owner/viewer authorization, private sessions, agent runs, dtSearch syntax validation, ambiguity/alternatives, immutable public snapshots, public profiles/search, reporting, unpublish revocation, tenant-aware sharing records, health checks, and least-privilege database roles.

Reserved by the schema but not yet exposed in this local slice: expert assignment/review workflows, account recovery/email verification, enterprise SSO, and production moderation operations. Public web indexing is intentionally not enabled for a local-only environment.
