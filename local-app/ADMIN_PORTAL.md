# Administrative portal guide

The first account registered in a new local database receives the `admin` role. Sign in with that account and choose **Administration** in the top navigation. Every administrator uses an individual username and password; shared administrator credentials are not required or recommended.

## Reports

- **Overview** summarizes active users, sessions, agent requests, completion rate, tokens, recorded matter time, and failures.
- **Usage** groups application events by period, user, client/matter number, activity type, and status.
- **Tokens** groups model-token totals by period, user, client/matter number, provider, and model. Input/output columns remain unavailable when a provider supplies only a combined total. Deterministic local-mode token values are marked as estimates.
- **Time** reports immutable matter-timer segments. Resetting the visible timer or clearing a session does not erase the reporting history.
- **Audit** records successful report views and exports, as well as denied administrative access attempts.

Use the Period selector for hourly, daily, monthly, and yearly presets, or select Custom and enter a start and end time. Timestamps are stored in UTC. The default display zone is `America/New_York`; UTC is also available.

CSV and Excel exports reproduce the currently filtered report. Chrome or Microsoft Edge is required for the browser save dialog that lets the administrator choose the filename and location.

## Metric definitions

- **Active user:** a distinct user with a qualifying usage event in the selected period.
- **Agent request:** an agent run started in the selected period.
- **Completion rate:** completed requests divided by completed, failed, and stopped requests.
- **Total tokens:** reliably recorded combined model-token usage. Provider input/output splits are shown only when available.
- **Recorded matter time:** actual overlap between immutable timer segments and the selected report period, calculated in seconds before display rounding.

Recorded matter time is an application metric and must not automatically be treated as a measure of employee performance.

## Coverage and privacy

Authoritative token and time history begins when migration `006_admin_reporting.sql` is applied. Existing session-creation timestamps are backfilled because they are reliable. Historical mutable token and timer totals are not redistributed into artificial periods.

Reports are tenant-scoped and exclude prompts, PDF contents, generated queries, and credentials. Client and matter numbers appear only in the administrator-authorized Usage and Tokens breakdowns and their exports. Node.js enforces the `admin` role on every reporting endpoint; non-administrators receive HTTP 403 even when they call an endpoint directly.
