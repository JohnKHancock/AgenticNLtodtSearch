# Product Requirements Document: Administrative Portal 01

**Status:** Planning proposal  
**Scope:** Administrative reporting for usage, tokens, and user time  
**Implementation status:** No application code is included in this document  
**Architecture baseline:** React frontend, Node.js public API, private Python/FastAPI agent service, and shared PostgreSQL database

## 1. Purpose

Add a secure administrative portal that allows authorized administrators to review application usage, model-token consumption, and time spent by users. Reports must support hourly, daily, monthly, yearly, and custom date ranges.

The portal must provide operational and cost visibility without giving administrators routine access to private prompts, documents, generated queries, or other matter content.

## 2. Goals

- Provide an administrator-only dashboard and reporting area.
- Report usage, tokens, and time using clearly defined, auditable metrics.
- Support hourly, daily, monthly, yearly, and custom reporting periods.
- Allow filtering, grouping, drill-down, and export of report data.
- Preserve accurate history when a user resets a timer, clears a session, or deletes content under an approved retention workflow.
- Maintain tenant isolation, least-privilege access, and the existing Node.js/FastAPI trust boundary.
- Store timestamps in UTC and display reports in the administrator's selected time zone.

## 3. Non-goals for the First Release

- Billing, invoicing, payroll, or employee-performance scoring.
- Routine administrator access to user prompts, PDF contents, search terms, or generated dtSearch queries.
- Editing user activity or token records through the portal.
- Predicting future usage or model costs.
- Replacing external accounting, observability, or security-monitoring systems.
- Real-time monitoring at sub-hour intervals.

## 4. Users and Authorization

### 4.1 Administrator

An administrator may open the portal, run reports, view permitted user-level summaries, and export results for the tenant or organizational scope assigned to that administrator.

### 4.2 Ordinary User and Expert Reviewer

Users and expert reviewers must not be able to open administrative pages or call administrative reporting endpoints unless they are separately granted an administrative reporting permission.

### 4.3 Authorization Requirements

- Node.js must enforce authorization on every administrative API request.
- Hiding the navigation item in React is not an authorization control.
- Direct requests by a non-administrator must return `403 Forbidden` without revealing report data.
- Tenant-scoped administrators must never retrieve another tenant's users or activity.
- A future `reporting_admin` permission may separate reporting access from full system administration. The initial release may use the existing `admin` role.
- Viewing and exporting reports must create audit records.

## 5. Reporting Definitions

### 5.1 Usage

Usage means measurable interactions with the application, including:

- Unique active users
- Sign-ins
- Sessions created
- Agent requests started, completed, stopped, and failed
- PDF files submitted for permitted analysis
- Document analyses completed and failed
- Queries or response variants generated
- Table-copy and Excel-export actions, if product analytics for those actions is enabled

Usage reports must use event records rather than infer all activity from the current state of a session.

### 5.2 Tokens

Token reporting means the model tokens attributable to an agent request or model call. Where the provider supplies the values, the system should record:

- Input tokens
- Output tokens
- Total tokens
- Model provider
- Model name and version or approved deployment identifier
- Associated agent run, session, user, and tenant
- Completion status and timestamp

If a provider supplies only a combined total, the report must show that value as total tokens and leave the input/output split unavailable. Estimated values must be labeled as estimates and must not be mixed silently with provider-reported values.

### 5.3 Time Spent

“Time spent” can refer to two different measurements. The portal should keep them separate:

1. **Recorded matter time:** time accumulated by the application's Start, Stop, and Reset timer controls.
2. **Application activity time:** time during which an authenticated user is actively interacting with the application.

The first release should make recorded matter time the primary report because the application already exposes an explicit timer. Application activity time may be added after an inactivity and heartbeat policy is approved. It must not be represented as recorded matter time.

Time calculations must use raw seconds. Rounding occurs only for display or export and not before aggregation.

### 5.4 Reporting Periods

The administrator must be able to choose:

- Hourly
- Daily
- Monthly
- Yearly
- Custom start and end date/time

The selected period defines both the filter range and the default aggregation bucket. A custom range must allow the administrator to choose an appropriate bucket, subject to performance limits.

Ranges should use an inclusive start and exclusive end internally to prevent double-counting adjacent periods.

## 6. Administrative Portal Experience

### 6.1 Navigation

- Add an **Administration** navigation item visible only to authorized administrators.
- Use a dedicated `/admin` route protected by both frontend route handling and server-side authorization.
- Preserve the application's established visual design, responsive behavior, and accessibility standards.

### 6.2 Overview Page

The overview should present, for the selected period:

- Active users
- Sessions created
- Agent requests and completion rate
- Total tokens
- Average tokens per completed request
- Recorded matter time
- Average recorded time per active user
- Failed requests

Each summary value should link to its detailed report when practical. The page must show the active filters, time zone, data coverage date, and last refresh time.

### 6.3 Usage Report

The usage report should provide:

- Activity totals by time bucket
- Unique active users by time bucket
- Request counts by status
- Session and document-analysis counts
- Per-user totals and averages
- Optional comparison with the immediately preceding equivalent period

### 6.4 Token Report

The token report should provide:

- Input, output, and total tokens where available
- Tokens by time bucket
- Tokens by user
- Tokens by provider and model
- Average and maximum tokens per request
- Completed, failed, and stopped request counts
- Requests for which token information was unavailable

Failed requests must include only tokens actually reported before failure. They must not be assigned zero tokens merely because the request failed.

### 6.5 Time Report

The time report should provide:

- Recorded matter time by time bucket
- Recorded matter time by user
- Recorded matter time by session
- Average time per active user and per session
- Started, stopped, reset, and automatically finalized timer segments
- Incomplete or anomalous timer segments requiring review

Client and matter numbers should be hidden by default and shown only when the administrator has a defined business need and the applicable permission. Reports should favor non-sensitive session identifiers or titles that have been approved for administrative display.

### 6.6 User Detail

An administrator may drill down to a user-level summary containing account identifier, role, account creation date, last activity time, request counts, token totals, and recorded matter time. The page must not expose private session content.

### 6.7 Filters and Table Behavior

Reports should support applicable filters for:

- Date/time range and aggregation interval
- User
- User role and account status
- Request status
- Provider and model
- Activity type
- Tenant, for administrators explicitly authorized across tenants

Tables must support sorting, pagination, clear empty states, loading indicators, and actionable error messages. A **Reset Filters** action should restore the report defaults.

### 6.8 Export

- Allow export of the currently filtered report to Excel and CSV.
- The export must match the displayed filter range, time zone, grouping, and permitted columns.
- The administrator should be able to choose a filename and save location through the browser's supported file-save behavior.
- Each export should include a report title, generation timestamp, selected time zone, active filters, data coverage notes, and metric definitions.
- Export creation must be audited.
- Large exports should run asynchronously with a bounded expiration period for download.

## 7. Data Foundation

The current `app.sessions.elapsed_seconds`, `app.sessions.timer_started_at`, and `app.sessions.total_tokens_used` fields are useful for the live interface but are mutable. They are not sufficient as the authoritative historical source for administrative reporting. Resetting a timer or clearing a session must not erase previously recorded administrative metrics.

### 7.1 Usage Event Ledger

Add an append-only usage-event record with at least:

- Event ID
- Tenant ID and user ID
- Event type
- UTC occurrence timestamp
- Session ID and agent-run ID when applicable
- Success, failure, or stopped status when applicable
- Limited non-sensitive metadata
- Event schema version

Event metadata must not contain prompt text, document text, generated queries, credentials, or other matter content.

### 7.2 Token Usage Ledger

Add an append-only token record for each model call or reliably measured agent request with at least:

- Token record ID
- Tenant, user, session, and agent-run identifiers
- Provider and model identifier
- Input, output, cached, and total token fields when available
- Measurement source, such as provider-reported or estimated
- Request status
- UTC timestamp
- Idempotency key to prevent duplicate accounting during retries

The design must decide whether the public report displays model-call rows or agent-request aggregates. The recommended default is agent-request aggregation with model-call detail retained for reconciliation.

### 7.3 Time Entry Ledger

Add immutable timer segments containing:

- Time-entry ID
- Tenant, user, and session identifiers
- Started-at and stopped-at UTC timestamps
- Duration in seconds
- Stop reason, such as user stop, reset, logout, timeout, or administrative recovery
- Source and creation timestamp
- Correction relationship if an approved correction workflow is added later

Starting an already-running timer, stopping an already-stopped timer, concurrent tabs, expired authentication, and network interruption must have deterministic behavior. A reset should close the active segment if necessary and reset the live display, but it must not delete historical time entries.

### 7.4 Report Audit Log

Record administrative report activity with:

- Administrator ID and tenant scope
- Report type
- UTC execution timestamp
- Filter and grouping summary
- View or export action
- Export format and result status
- Request correlation ID

The audit record should avoid unnecessary user or matter content.

### 7.5 Indexes and Aggregates

Indexes should support timestamp, tenant, user, event type, run, provider, and model filters. The first release may aggregate from event ledgers directly. Daily or monthly summary tables or materialized views may be added when measured data volume requires them.

### 7.6 Historical Data and Coverage

Exact hourly history cannot be reconstructed from mutable cumulative totals. At deployment:

- Establish and display an authoritative reporting coverage start date.
- Backfill only records that can be reconstructed reliably from existing timestamps and agent runs.
- Label any imported cumulative snapshot as legacy or partial data.
- Do not distribute old totals across artificial hourly or daily buckets.

## 8. Service Responsibilities

### 8.1 React Frontend

- Render administrative dashboards, filters, tables, charts, drill-downs, and exports.
- Never determine authorization independently of the Node.js API.
- Avoid placing report data in browser storage beyond what is necessary for the active session.

### 8.2 Node.js API

- Own the public administrative routes and enforce authentication, role, tenant scope, range limits, and audit logging.
- Query the approved reporting records in PostgreSQL.
- Generate or coordinate filtered exports.
- Continue to be the only browser-accessible backend.

Suggested endpoint groups are:

- `GET /api/admin/summary`
- `GET /api/admin/reports/usage`
- `GET /api/admin/reports/tokens`
- `GET /api/admin/reports/time`
- `GET /api/admin/users/:userId/summary`
- `POST /api/admin/reports/export`

The final API contract should use shared validation for time ranges, time zones, pagination, sorting, and tenant scope.

### 8.3 Python/FastAPI Agent Service

- Capture provider-reported token details and associate them with the correct agent run.
- Return approved accounting data to Node.js or write to agent-owned records through its least-privilege database role.
- Remain private and inaccessible from the browser.
- Avoid duplicating administrative authorization logic that belongs in Node.js.

### 8.4 PostgreSQL

- Remain the shared system of record.
- Preserve schema ownership and least-privilege database roles.
- Use versioned, non-destructive migrations.
- Enforce referential integrity and duplicate-prevention constraints where appropriate.

## 9. Metric Rules

| Metric | Definition |
|---|---|
| Active users | Distinct authorized users with at least one qualifying usage event during the period |
| Sessions created | Count of sessions whose creation timestamp falls within the period |
| Agent requests | Count of unique agent runs started during the period, grouped by final status |
| Completion rate | Completed agent requests divided by terminal agent requests; in-progress requests are excluded |
| Total tokens | Sum of reliably recorded total tokens for model calls in the period |
| Average tokens per request | Total recorded tokens divided by requests with recorded token data |
| Recorded matter time | Sum of finalized timer-segment seconds overlapping the period |
| Average time per active user | Recorded matter-time seconds divided by active users with recorded time |

Timer segments crossing a report boundary must be apportioned by actual overlap with each bucket. Token usage should be attributed to the timestamp of the model call, not redistributed across the duration of an agent run.

## 10. Time Zones and Calendar Rules

- Store all event times in UTC.
- Default display to the administrator's configured time zone; for the current local environment, use `America/New_York` unless changed.
- Display the selected time zone on screen and in exports.
- Respect daylight-saving transitions, including 23-hour and 25-hour local days.
- Define weeks, months, and years using the selected local time zone.
- Use calendar months and calendar years, not fixed 30-day or 365-day approximations.

## 11. Security, Privacy, and Governance

- Apply least privilege at the route, query, and database levels.
- Exclude raw prompts, document contents, generated query text, passwords, access tokens, and API keys from reporting records.
- Minimize personally identifiable information in screens, logs, and exports.
- Rate-limit report and export requests.
- Use parameterized queries and allow-listed sorting/grouping fields.
- Audit report views, exports, authorization failures, and changes to reporting permissions.
- Apply configurable retention to detailed events and longer-lived aggregate records only when approved.
- Protect downloaded reports according to organizational policy; reports may contain user identifiers and operational data.
- State in the interface that recorded time is an application metric and must not be treated automatically as a measure of employee performance.

## 12. Performance and Reliability

- Target a two-second response for common 30-day reports and five seconds for standard yearly summaries under expected pilot load.
- Paginate user-level and event-level results.
- Limit combinations such as hourly buckets over multi-year ranges.
- Use background jobs for exports above a defined row threshold.
- Make event and token writes idempotent so retries do not double-count usage.
- Finalize timer segments transactionally and flag incomplete segments.
- Add reconciliation checks between model-call token events, agent runs, and live session totals.
- Report partial-data conditions explicitly rather than silently returning incomplete totals.

## 13. Implementation Plan

### Phase 0: Confirm Reporting Policy

- Approve metric definitions, tenant scope, time-zone defaults, retention periods, and export formats.
- Confirm that recorded matter time is the primary first-release time metric.
- Decide whether client and matter identifiers may appear in administrative reports.
- Establish the authoritative reporting coverage start date.

### Phase 1: Build the Data Foundation

- Design versioned migrations for usage events, token records, time entries, and report audit records.
- Add indexes, constraints, idempotency keys, and retention fields.
- Instrument sign-in, session, timer, document-analysis, and agent-run events.
- Preserve the current cumulative session fields for the user interface while making event ledgers authoritative for historical reports.

### Phase 2: Add Administrative APIs

- Implement authorization and tenant-scope middleware in Node.js.
- Add summary and detailed reporting queries.
- Add pagination, filtering, grouping, time-zone conversion, and range validation.
- Add audit logging and correlation IDs.
- Define the token-accounting contract between Node.js and FastAPI.

### Phase 3: Build the Portal Interface

- Add protected administration navigation and routes.
- Build Overview, Usage, Tokens, Time, and User Detail views.
- Add filters, tables, appropriate charts, loading and empty states, and accessible interactions.
- Clearly display units, time zones, coverage dates, unavailable values, and partial-data warnings.

### Phase 4: Add Exports and Operational Controls

- Add Excel and CSV exports that reproduce filtered results.
- Add asynchronous export processing for large reports.
- Add report/export auditing, retention, and download expiration.
- Add optional alerts for token or usage thresholds after alert policy is approved.

### Phase 5: Validate and Release

- Complete security, privacy, accessibility, performance, and data-reconciliation testing.
- Run the new records in parallel with existing totals and investigate differences.
- Enable the portal behind an administrative feature flag.
- Publish metric definitions and an administrator guide.
- Review results after the pilot before enabling broader administrative access.

## 14. Testing Plan

Testing must cover:

- Administrator access and non-administrator `403` responses
- Cross-tenant isolation
- Hourly, daily, monthly, yearly, and custom date ranges
- Start/end boundary behavior and adjacent periods
- Daylight-saving transitions and leap years
- Timer start, stop, reset, logout, timeout, concurrent tabs, and interrupted connections
- Session clearing without loss of historical metrics
- Provider token data, missing token data, failures, stops, and retries
- Duplicate event prevention
- Aggregation and export reconciliation
- Pagination, sorting, filters, and zero-activity periods
- Large ranges and asynchronous exports
- Audit records for views, exports, and denied access
- Accessibility, keyboard navigation, responsive layout, and screen-reader labels
- Verification that reports and logs contain no prompt or document content

## 15. Acceptance Criteria

The feature is ready when:

1. An authorized administrator can open the portal and run usage, token, and time reports for hourly, daily, monthly, yearly, and custom periods.
2. A non-administrator cannot retrieve report data through the interface or direct API calls.
3. Report results remain tenant-scoped and contain no private prompt, document, or generated-query content.
4. Timer resets and session clearing do not remove previously recorded reporting history.
5. Token totals reconcile to the append-only token records, with missing or estimated values clearly identified.
6. Timer segments crossing period boundaries are allocated accurately.
7. Time-zone and daylight-saving behavior is correct and visible to the administrator.
8. Filtered Excel and CSV exports match the on-screen report and are audited.
9. Report views and exports meet the approved performance targets under expected load.
10. The administrator guide defines every metric, known limitation, retention rule, and coverage start date.

## 16. Risks and Mitigations

| Risk | Mitigation |
|---|---|
| Mutable session totals erase history | Use append-only token and time ledgers as the reporting source |
| Token retries are double-counted | Use model-call/run idempotency keys and reconciliation checks |
| “Time spent” is misunderstood | Label recorded matter time and application activity time separately |
| Reports expose matter content | Store identifiers and metrics only; explicitly exclude content fields |
| Cross-tenant data is exposed | Enforce tenant scope in Node.js and PostgreSQL and test denied access |
| Long ranges perform poorly | Apply range/bucket limits, indexes, rollups, pagination, and background exports |
| Historical reports imply false precision | Display a coverage start date and label partial or legacy data |
| DST causes incorrect hourly/daily totals | Store UTC and use a tested time-zone-aware aggregation policy |

## 17. Recommended First-Release Decisions

These recommendations allow planning to proceed without blocking questions:

- Use the existing `admin` role initially; design permissions so `reporting_admin` can be added later.
- Make recorded matter time the primary time metric. Defer active-application time until an inactivity policy is approved.
- Default to `America/New_York`, while storing all timestamps in UTC.
- Include Usage, Tokens, Time, and User Detail reports.
- Support both Excel and CSV exports.
- Hide client and matter numbers by default.
- Begin authoritative historical reporting when the append-only ledgers are deployed; label earlier data as partial if backfilled.
- Retain raw detailed reporting events for a configurable period and retain approved aggregates longer, subject to the main retention policy.
- Treat model cost reporting and budget alerts as a later enhancement after provider pricing and token measurements are validated.

## 18. Future Enhancements

- A separate reporting-administrator role
- Configurable cost calculations and budget alerts
- Scheduled reports delivered to approved destinations
- Saved report configurations
- Application activity-time reporting with an approved inactivity policy
- Anomaly detection for unusual token or usage patterns
- Organization-wide rollups for explicitly authorized multi-tenant administrators
- Integration with approved business-intelligence or security-monitoring systems

## 19. Definition of Done

The administrative portal is complete only after its metric definitions, security model, database records, service contracts, user interface, exports, audit trail, retention behavior, documentation, and test evidence have been reviewed and approved. Delivery of the portal must not weaken the application's prohibition against routine administrative access to private matter content.
