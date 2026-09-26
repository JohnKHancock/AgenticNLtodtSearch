# Product Requirements Document: NLtodtSearch

**Document status:** Draft for stakeholder review  
**Product stage:** Production-oriented pilot  
**Last updated:** September 25, 2026  
**Deployment target:** Amazon Web Services (AWS)  
**Source plan:** `Planning/Agentic Plan.md`

## 1. Product Overview

NLtodtSearch is a bounded agentic query-design assistant for legal and eDiscovery professionals. It converts a user's natural-language search objective into a proposed query under the dtSearch 2026.01 syntax contract, explains the strategy, checks the query with deterministic rules, obtains an independent intent-alignment review, and revises the query when a correction is justified by the user's instructions.

The application is advisory. Permanent separation from all dtSearch indexes, document repositories, and legal-proceeding data sources is a product boundary, not a limitation planned for removal. It must never claim that a proposed query has achieved a particular hit count, recall, precision, responsiveness rate, or real-world retrieval outcome. A successful application run produces a defensible proposal that is ready for review by a qualified dtSearch or eDiscovery professional; it does not produce an approved or empirically validated production search.

The product will be delivered as a hybrid web application on AWS and will replace the current Hugging Face deployment approach. The required stack is a React frontend; a Node.js backend/API for authentication, sessions, sharing, and public links; a private Python/FastAPI service for agent orchestration, dtSearch analysis, OCR, and model integration; and PostgreSQL as the shared database. TypeScript contracts and generated OpenAPI clients should keep the frontend, Node.js API, and FastAPI service interfaces aligned where practical.

## 2. Problem Statement

Legal and eDiscovery professionals often know the facts and concepts they need to find but may not know, or may inconsistently apply, dtSearch syntax. Translating an objective into a query requires choices about Boolean relationships, phrases, proximity, exclusions, stemming, wildcards, dates, and the tradeoff between broader recall and narrower precision. Errors can change the meaning of a query or make it invalid.

Users need a secure, understandable assistant that helps formulate and review queries without gaining access to a matter's search index or silently making consequential legal-workflow decisions.

## 3. Product Goal and Principles

### 3.1 Product goal

> Produce and explain a defensible proposed dtSearch query that represents the user's stated intent and is ready for expert review.

### 3.2 Product principles

1. **Human authority:** The user controls consequential choices, and a qualified professional remains responsible for approving and testing the query.
2. **Bounded agency:** The application may interpret, plan, generate, inspect, and repair within explicit limits; it must not enter an open-ended loop.
3. **No false validation:** Passing automated checks means only that no documented syntax or intent-alignment issue was found.
4. **Visible decisions:** The application shows the interpreted objective, strategy, assumptions, findings, revisions, and limitations without exposing hidden model reasoning.
5. **Data minimization:** The application collects and retains only what the approved workflow needs.
6. **Secure by default:** Identity, ownership, session isolation, encryption, rate limits, and auditability are production requirements rather than post-pilot enhancements.
7. **Provider and region control:** Model provider, model version, inference region, retention mode, prompts, parser rules, and evaluation results are versioned and approved.
8. **Private by default:** A session belongs to its owner unless that owner explicitly grants access to named users or deliberately publishes a sanitized, read-only public view.
9. **Permanent data-source isolation:** The product must not connect to legal document data, search indexes, document repositories, or review platforms in any environment.

## 4. Target Users and Roles

### 4.1 Primary users

- Attorneys who formulate or supervise legal searches
- eDiscovery practitioners and litigation-support professionals
- Paralegals, legal assistants, and investigators working under appropriate supervision
- Search experts who review proposed dtSearch syntax and strategy

### 4.2 Administrative roles

- **User:** Creates, revises, saves, exports, shares, publishes, and provides feedback on proposed queries that the user owns or is authorized to access.
- **Expert reviewer:** An administrator-assigned role that can access only sessions placed in its review queue, score application responses using the approved rubric, record acceptance/edit/rejection outcomes, and add review notes. The role cannot manage users, publish sessions, change sharing grants, or access unrelated sessions.
- **Administrator:** Manages access, approved configurations, retention settings, usage limits, and operational reporting. Administrators must not receive routine access to matter content merely by holding the role.

Role permissions must follow least privilege. The initial release uses Cognito-native identities only.

## 5. Core User Stories

1. As a legal professional, I want to describe what I need to find in plain language so that I can receive a proposed dtSearch query and explanation.
2. As a user, I want the assistant to ask a focused question when my request is materially ambiguous so that it does not silently change my intended scope.
3. As a user, I want to choose a precise, balanced, broad, or compare-strategies mode so that the proposal reflects my objective.
4. As a user, I want to lock required terms and constraints so that automatic revision cannot remove them.
5. As a user, I want every proposed query and alternative to undergo the same syntax checks so that unreviewed alternatives are not presented as copy-ready.
6. As a user, I want to compare revisions and understand why they changed so that I can assess the agent's work.
7. As an expert reviewer, I want a complete, user-visible audit trail so that I can accept, edit, reject, or request another strategy.
8. As a privacy-conscious organization, I want the application isolated from document repositories and search indexes so that it cannot retrieve or alter matter data.
9. As an administrator, I want region, provider, retention, access, cost, and rate-limit controls so that the service can operate within organizational policy.
10. As a session owner, I want to share a session with specific authenticated users and revoke their access so that I can collaborate without making the session public.
11. As a session owner, I want to publish an intentionally sanitized, read-only session and later unpublish it so that I can make selected work publicly available without exposing files or private metadata.
12. As a visitor in the United States, I want to browse a user's public profile and that user's published sessions by public username.

## 6. Scope

### 6.1 In scope for the production-oriented pilot

- Authenticated, browser-based access from approved geographic locations
- Natural-language interpretation and structured capture of the user's objective
- Supported dtSearch 2026.01 strategies, including approved Boolean, grouping, phrase, proximity, stemming, wildcard, fuzzy, phonic, and auto-recognition constructs
- Focused clarification for material ambiguity
- Primary query generation and purposeful alternatives
- Deterministic tokenization, parsing, linting, and semantic checks for the documented supported syntax subset
- Independent model-based review of intent alignment
- Bounded automatic repair and rechecking
- User-visible working state, query version comparison, final status, and audit trail
- Optional synthetic PDF, DOCX, TXT, PNG, JPG, or WEBP context, subject to security, policy, size, page, and retention limits; documents derived from a real legal proceeding are prohibited even when de-identified
- Session history, archive download/upload, categorized feedback, and expert disposition
- Owner-controlled session sharing with named users and explicit public publication
- Containerized local execution of the complete application stack for development, integration testing, and release-candidate validation before AWS deployment
- AWS-hosted application, managed identity, durable database, encrypted temporary object storage, monitoring, alerting, backup, and infrastructure as code
- Synthetic and manually authored hypothetical evaluation suite followed by a supervised expert pilot

### 6.2 Out of scope

- Connecting to or executing a query against a dtSearch index
- Connecting directly to a document repository or review platform
- Processing real legal documents or data from a legal proceeding
- Reporting or predicting hit counts, recall, precision, responsiveness, or legal sufficiency
- Autonomous submission of a query into a legal workflow
- Making final legal, discovery, privilege, or proportionality decisions
- Learning new syntax rules automatically from individual conversations or feedback
- Unlimited planning, clarification, review, or revision loops
- Non-U.S. user access, cross-region replication, or cross-region model inference
- General-purpose document review, summarization, or legal advice
- Anonymous editing, anonymous comments, or public access to uploaded source files

## 7. Agent Workflow and Contract

### 7.1 Required workflow

```text
User goal
   |
   v
Interpret intent
   |-- Material ambiguity --> Ask one focused question
   v
Select strategy
   v
Generate candidate
   v
Deterministic syntax analysis + independent intent review
   |-- Mechanical/supported repair --> Revise automatically --> Recheck
   |-- Meaning or scope unresolved --> Ask the user --> Revise --> Recheck
   |-- Checks pass --> Ready for expert review
   `-- Limits or reliability threshold reached --> Stop with limitation
```

### 7.2 Permitted automatic actions

The application may automatically fix a mechanical error or restore an explicitly required constraint when the change does not alter the user's intended meaning. Examples include balancing parentheses, correcting invalid operator structure, or restoring a required term accidentally omitted during generation.

### 7.3 Actions requiring user input

The application must ask the user before resolving an unstated choice that could change meaning or scope, including whether concepts are conjunctive or disjunctive, whether proximity is narrow or broad, whether a date restriction applies, whether matching is exact or stemmed, or whether the user prefers a narrower or broader strategy.

### 7.4 Initial operating limits

- One focused clarification question at a time
- No more than two automatic revision cycles per candidate
- One independent review per candidate version
- Configurable per-request token, elapsed-time, and provider-cost ceilings
- A hard stop when a limit is reached or a reliable proposal cannot be formulated

### 7.5 Final statuses

Every run must end in exactly one of the following user-visible states:

1. **Ready for expert review**
2. **User decision required**
3. **More information required**
4. **Unable to formulate reliably**

“Ready for expert review” means that the proposal passed the application's documented automated checks. It does not mean approved, production-ready, or proven effective.

## 8. Functional Requirements

### FR-1: Authentication and access control

- All application routes require authentication except health endpoints, static frontend assets, and the minimum read-only API surface needed to display an explicitly published public session.
- The initial production service must use Cognito-native users. Enterprise federation is not part of the initial release; demo credentials and default passwords are prohibited.
- Multi-factor authentication is not required for the initial release. Cognito password policy, compromised-credential protections where available, throttling, session expiry, account recovery, and administrator monitoring must provide compensating controls. MFA must remain a documented future hardening option.
- Authorization must be enforced server-side for every session, share grant, publication, message, feedback, file, export, and review operation. Client-side visibility is not an authorization control.
- Sessions must expire and support revocation and secure logout.
- The Node.js API is the only application service permitted to authenticate browser requests or authorize session, sharing, and public-link access. The FastAPI service must not be directly reachable from the public internet.

### FR-2: Intent interpretation

- The application must transform the request into structured, user-visible fields: objective, required concepts, relationships, exclusions, dates, constraints, missing information, and assumptions.
- The application must not invent matter facts or convert uncertain inferences into facts.
- Users must be able to correct the interpreted objective before accepting the resulting proposal.

### FR-3: Clarification and strategy selection

- The controller must identify material ambiguity and ask a single focused question when the answer is necessary.
- Users must be able to select precise, balanced, broad, or compare-strategies mode.
- The selected strategy and its expected directional tradeoff must be explained without claiming measured search performance.
- Users must be able to lock required terms and constraints.

### FR-4: Candidate generation

- The generator must return a primary proposed query, a plain-language explanation, confidence/uncertainty, assumptions, and any purposeful alternatives.
- Output must conform to a strict schema before entering the workflow.
- The model and prompt version used for generation must be recorded.

### FR-5: Deterministic query analysis

- The application must tokenize and parse the documented dtSearch 2026.01 syntax subset and apply semantic rules.
- Diagnostics must include severity, affected query segment, violated rule, suggested repair, and limitations that cannot be verified without a real dtSearch environment.
- The same analyzer must inspect primary queries, alternatives, retries, revisions, and reviewer-suggested corrections.
- No query may be labeled or enabled as copy-ready unless it passes all blocking rules.
- Unsupported syntax must produce an explicit limitation rather than a false pass.

### FR-6: Independent review

- A logically separate critic must compare the candidate with the structured interpretation of the user's request.
- The critic must identify omissions, unsupported assumptions, strategy mismatches, and explanation/query inconsistencies.
- Critic output must conform to a strict schema and is advisory until reconciled and deterministically checked.
- Critic failure must not silently become approval.

### FR-7: Reconciliation and bounded revision

- A controller must select the next permitted action: accept for expert review, repair, ask the user, present alternatives, or stop.
- Automatic changes must remain traceable to a deterministic finding or an explicit user requirement.
- Any revision must rerun deterministic analysis and independent review as allowed by the configured bounds.
- The controller must always stop within the configured limits.

### FR-8: Result presentation and human control

- The interface must show the interpreted objective, selected strategy, assumptions, query, alternatives, deterministic findings, reviewer findings, revision history, unresolved limitations, and final status.
- A permanent notice must state that the query was not executed against a dtSearch index.
- Users must be able to accept, edit, reject, copy, export, or request another strategy.
- Expert reviewers must be able to record accept, minor edit, major edit, reject, or request-another-strategy outcomes.
- An administrator must be able to grant and revoke the expert-reviewer role. A review assignment must be explicit, auditable, and separate from ordinary session sharing.
- The initial expert rubric must score syntax plausibility, intent alignment, explanation quality, and usefulness on a five-point scale. A **minor edit** preserves the selected strategy and intended meaning while correcting presentation, formatting, or a non-consequential term treatment. A **major edit** changes meaning, scope, required concepts, exclusions, operator logic, proximity, date treatment, or strategy. The rubric remains subject to pilot calibration by the administrator and designated reviewers.
- The product must not expose private chain-of-thought; it must show concise decision records and evidence appropriate for user review.

### FR-9: Working state and audit trail

- For each task, the system must retain the original request, structured interpretation, assumptions, strategy, candidate versions, findings, changes and reasons, attempt count, final status, and expert disposition.
- Working state must use versioned strict schemas.
- The application must be able to reconstruct the visible workflow from saved records.
- Audit events must identify the actor, action, timestamp, object, and configuration version without placing confidential prompt/document content in infrastructure logs.
- PostgreSQL must be the shared system of record. Node.js owns user, tenant, session, share, publication, and authorization records; FastAPI owns agent-run working state, diagnostics, and model-processing records. Cross-service access must use explicit schema contracts and least-privilege database roles rather than unrestricted table access.

### FR-10: Session and memory controls

- Turn state, session state, and curated long-term product knowledge must remain separate.
- A user must never be able to read or modify another user's or organization's records unless an active, server-validated share grant explicitly permits that action.
- Document context must be visibly bound to one session and cleared on new session, session change, deletion, logout, or expiration unless the user explicitly reattaches it.
- Conversations and feedback must never update production syntax rules automatically.

### FR-11: Session sharing and public publication

- Every session must be private to its owner by default.
- An owner must be able to grant a specific authenticated user access by stable user identity, inspect current grants, and revoke a grant immediately.
- Named-user sharing may cross tenant boundaries when both tenants permit cross-tenant sharing and the recipient is an authenticated, approved user. The confirmation flow must identify the recipient's tenant and warn the owner before disclosure outside the owner's tenant.
- A grant must have an explicit permission level. The initial release must support **viewer**. A **collaborator** permission that can edit or run the agent is proposed but remains subject to the product decision in Section 17. Only the owner may delete, publish, unpublish, change grants, or transfer ownership.
- A viewer may read, copy, and export the shared session but may not add prompts, edit content, invoke the agent, provide expert disposition, manage files, share, publish, delete, or transfer the session.
- If enabled, a collaborator may add prompts, answer clarification questions, invoke permitted strategies, edit proposed queries, and provide ordinary feedback. A collaborator may not manage files, grants, publication, deletion, ownership, tenant settings, or expert disposition. Model usage is charged to the session owner's tenant and attributed to the collaborator in the audit trail.
- If collaborator permission is enabled, edits and agent interactions must be attributed in the user-visible history and audit trail. Concurrent updates must use version checks to prevent silent overwrites.
- The owner must be able to publish a session through a separate, deliberate confirmation flow that explains that any visitor permitted by the U.S.-only geographic policy can view its published content.
- A public session must be read-only and expose only a server-generated publication representation. It must exclude uploaded files, extracted document text, user identifiers, private feedback, internal audit data, and any field not explicitly included in the public schema.
- Publication must use an unguessable public identifier that is distinct from the internal session identifier. Authorization must never depend on the identifier being secret.
- The owner must be able to unpublish immediately. Unpublication must invalidate application access and trigger cache invalidation; the UI must warn that previously downloaded, copied, cached, or independently archived content cannot be recalled.
- Creating, changing, accessing, and revoking shares and publications must be auditable. Public access logs must minimize IP and device data according to the approved privacy policy.
- Each user who publishes at least one session must have a public profile identified by a unique public username. The profile must list that user's currently published sessions and must be browsable/searchable by public username.
- Public usernames must be distinct from login identifiers and email addresses unless the user deliberately selects the same value. Username creation and changes require validation, uniqueness enforcement, reserved-word controls, abuse controls, and an auditable history.
- Published profile and session pages may be indexed by search engines. Before first publication, the interface must explain that the username, public profile, and published session can be discovered, indexed, copied, and retained by third parties.
- Sharing or publication must not bypass tenant policy, retention, legal hold, provider restrictions, or document-processing rules.
- Every public profile and published-session page must provide a report action. Report categories must include suspected confidential/personal information, prohibited real legal material, unauthorized/copyrighted content, abusive or harmful content, impersonation, and other policy violations.
- A report must create an auditable moderation case. A credible report of confidential information, real legal material, credential exposure, or immediate harm must hide the content pending administrator review. Other reports enter an administrator queue with a target initial review within one U.S. business day.
- An administrator may retain, temporarily hide, remove, or restore reported public content and must record a reason. The owner must be notified unless notification would worsen an active security investigation, and the owner must be able to request one appeal review.
- A confirmed sensitive-data exposure must trigger the security incident process: preserve minimal evidence, unpublish affected content, invalidate caches, assess related sessions, document scope and timing, and make required notifications. The takedown workflow does not grant administrators routine access to private sessions.
- Example: a report that a published session contains a client name, case number, API key, or text from a real legal document triggers immediate hiding and incident assessment. A report alleging copied training material enters the unauthorized/copyright queue. An abusive public username or threatening session title enters the harmful-content queue and may also be hidden immediately when harm is credible.

### FR-12: File handling

- File upload must be optional and disabled by organization policy where required.
- The system must enforce an allowlist of formats, signature-based file identification, file/page/character limits, malware scanning, and bounded extraction/OCR.
- Uploaded and extracted content must be treated as untrusted data and isolated from system instructions.
- The user must be told when only part of a document was processed.
- Temporary files must be encrypted and deleted according to the configured short retention period; permanent retention requires an explicit policy and user action.
- Model transmission of document content must be blocked unless the tenant's approved provider, region, retention mode, and consent requirements are satisfied.
- The application must reject real legal documents and require an uploader attestation that content is synthetic and not derived from a real legal proceeding, even if identifiers were removed. Administrators must be able to disable uploads, and detection or reporting of prohibited content must trigger quarantine and the incident workflow.

### FR-13: Archive and portability

- Export must use a normal authenticated browser download; import must use a size-limited browser file upload.
- The client must never submit an arbitrary server filesystem path.
- Imported archives must be schema-validated, sanitized, ownership-scoped, and processed transactionally.

### FR-14: Feedback and evaluation capture

- Users must be able to submit categorized feedback such as missed concept, too broad, too narrow, invalid syntax, or incorrect assumption.
- Feedback writes must verify ownership and must not report success when persistence fails.
- Evaluation data must be synthetic or manually authored hypothetical material that is not derived from a real matter.

### FR-15: Administration and configuration

- Administrators must be able to manage approved models, prompt/parser versions, provider and regional restrictions, feature flags, usage limits, and retention periods.
- Model-provider failures, spend thresholds, error rates, and security alerts must be observable.
- Changes to prompts, parser rules, models, and retention settings must be versioned and auditable.
- Administrators must be able to disable collaboration or public publication by tenant and respond to reported public content without acquiring routine access to unrelated matter data.
- Administrators must be able to correlate a Node.js request with its FastAPI agent run through non-sensitive identifiers and inspect the health and approved configuration version of each service independently.

### FR-16: Explicit prohibitions

- The application must not execute searches, access an index/repository, invent facts, make retrieval-performance claims, silently adopt a reviewer suggestion, run without stopping bounds, or submit a query into another legal system.

### FR-17: Local container execution and pre-deployment validation

- The repository must provide production-oriented Dockerfiles for the Node.js API and FastAPI service and a containerized way to serve the built React application locally.
- A version-controlled Docker Compose configuration must start the React frontend, Node.js API, FastAPI service, and PostgreSQL database with documented health checks, internal networking, persistent development volumes where appropriate, and no dependency on host-installed language runtimes.
- The default local deterministic mode must run without production AWS or model-provider credentials by using approved provider adapters, fixtures, or stubs. Optional live-integration testing must use only explicitly supplied non-production credentials and must be separately invoked.
- Local configuration must come from documented environment variables or local secret files excluded from version control. No default production credential, reusable shared secret, or real matter data may be included.
- The local environment must preserve the production trust boundaries: browsers call Node.js, Node.js calls FastAPI over a private Compose network, browsers cannot call FastAPI directly, and the services use distinct PostgreSQL roles.
- A release candidate must pass automated unit, contract, integration, authorization, migration, and security tests in containers, followed by a documented local smoke test of the principal user workflow, before it is eligible for deployment to AWS staging.
- The release record must capture the source revision, container image identifiers, dependency locks, database migration version, test results, smoke-test result, and approver.
- Official local support is Windows 10 x64 on the current development platform, using Docker Desktop with Linux containers (and WSL 2 where required). AWS release images must target Linux/AMD64. Additional host platforms or architectures are best-effort until explicitly added to the support matrix.

## 9. Non-Functional Requirements

### 9.1 Security

- TLS 1.2 or later must protect data in transit; AWS-managed data stores must use encryption at rest with AWS KMS.
- Secrets must be held in AWS Secrets Manager and delivered through task roles; secrets must not be committed to source control or embedded in images.
- The public endpoint must be protected by AWS WAF managed protections and rate-based rules, with additional per-user application quotas for model-intensive routes.
- AWS WAF geographic rules must deny application access originating outside the United States. Geo-IP is a risk-reduction control rather than proof of physical location; authenticated access must also be limited by the application's U.S.-only terms and account-administration policy.
- The application must use secure, HTTP-only, appropriately scoped cookies or standards-compliant short-lived tokens and protect state-changing operations from CSRF.
- Rendered model, archive, and document-derived content must be sanitized; a restrictive Content Security Policy must be enforced.
- Share and publication APIs must prevent insecure direct object references, privilege escalation, cache leakage between private and public views, and confused-deputy actions by collaborators.
- The Node.js-to-FastAPI boundary must use authenticated service-to-service requests, request deadlines, bounded payloads, correlation identifiers, and network rules that permit calls only from the Node.js service. FastAPI must treat forwarded user, document, and session content as untrusted data and must not make authorization decisions from browser-supplied identifiers.
- Container images and dependencies must be scanned, version-pinned, and run as a non-root user with a read-only root filesystem where practical.
- No critical or high-severity exploitable finding may remain open at production launch.

### 9.2 Privacy and data governance

- The production environment must use AWS `us-east-1` as its primary region and permit access only from the United States.
- Prompts, outputs, files, backups, and logs must remain in the selected region unless an authorized cross-region transfer is documented.
- Cross-region model inference must be disabled by default.
- Production logging must redact credentials, tokens, raw prompts, generated queries where classified, and document content.
- Users must receive clear notice before confidential material is sent to a model provider.
- Tenant deletion and retention-expiry processes must remove application records and temporary objects, subject to documented legal-hold and backup-expiration rules.
- Before public publication, the interface must warn that the selected content will no longer be confidential and require the owner to review the exact public representation. Publication of a session containing document-derived context must be blocked until restricted fields are removed and the owner reconfirms.
- Upload controls, user attestations, reporting, and incident procedures must enforce the prohibition on real legal documents and data from legal proceedings.
- Real legal documents must not be enabled. Any future proposal to change this rule requires a new PRD/version and a security, privilege, privacy, and legal-risk review; it is not an administrative feature flag.

### 9.3 Availability and recovery

- Pilot service target: at least 99.5% monthly availability, excluding scheduled maintenance announced in advance.
- Production compute must span at least two Availability Zones and must not rely on local container storage for durable state.
- Database backups must support a pilot recovery point objective (RPO) of 24 hours or better and recovery time objective (RTO) of 8 hours or better; stricter targets may be adopted after the business impact assessment.
- Model-provider or reviewer unavailability must produce a clear degraded or failed state; it must never be represented as successful review.

### 9.4 Performance and capacity

- Non-model authenticated API operations should complete within 2 seconds at p95 under the agreed pilot load.
- The first streamed progress indication should appear within 3 seconds at p95 when the model provider has accepted the request.
- A standard text-only task should reach a final state within 45 seconds at p95, excluding time waiting for a user's clarification response.
- File size, page count, concurrent request, token, time, and cost ceilings must be configurable.
- Load testing must establish safe pilot concurrency before access is expanded.

### 9.5 Accessibility and usability

- Core workflows must conform to WCAG 2.2 AA.
- All interactive controls must be keyboard accessible, status updates must work with assistive technology, and the layout must support common desktop and mobile viewport sizes.
- Consequential statuses and warnings must not rely on color alone.

### 9.6 Maintainability and testability

- Infrastructure must be defined as code and deployed through repeatable development, staging, and production pipelines.
- The supported Node.js version, package manager, lockfile, TypeScript configuration, and dependency source of truth must be consistent across local development, CI, frontend builds, and backend containers.
- The supported Python version, package configuration, and locked dependency set must likewise be consistent across local development, CI, and the FastAPI container.
- The React frontend and Node.js backend should share versioned TypeScript contracts. Node.js-to-FastAPI contracts must be defined by a versioned OpenAPI/schema specification with generated clients or equivalent compatibility checks. Runtime validation remains required at every trust boundary.
- Deterministic tests must cover controller transitions, stopping limits, ownership, session isolation, parser rules, API authorization, file handling, sanitization, provider error handling, database-role boundaries, service authentication, timeouts, and Node.js/FastAPI contract compatibility.
- Docker builds and Docker Compose startup must be reproducible from a clean checkout using documented commands. CI must build the same Dockerfiles and immutable application artifacts that are validated locally and promoted toward AWS.
- Live-model evaluation must remain separate from deterministic CI and must record model, prompt, parser, date, and dataset versions.

### 9.7 Observability and cost

- The system must emit structured metrics for request count, latency, status, controller outcome, model usage, cost estimate, validation failure, revision count, and provider errors without exposing sensitive content.
- Alerts must cover elevated authentication failures, server errors, latency, WAF blocks, database health, provider failures, and spend thresholds.
- Trace/correlation identifiers must link a user-visible failure to sanitized application logs.
- Distributed traces and metrics must distinguish browser-to-Node.js latency, Node.js authorization/database latency, Node.js-to-FastAPI latency, model latency, OCR latency, and failure ownership without recording sensitive payloads.
- Per-user and per-tenant quotas and budget alarms must prevent unbounded model spend.

## 10. Proposed AWS Deployment

### 10.1 Recommended architecture

```text
Users
  |
Route 53 + ACM (DNS and TLS certificate)
  |
Amazon CloudFront + AWS WAF
  |---- Default origin: private S3 bucket containing the built React application
  `---- /api/* origin: Application Load Balancer
  |
Node.js API on Amazon ECS/AWS Fargate (private subnets, 2+ Availability Zones)
  |---- Amazon Cognito-native user pool
  |---- Amazon RDS for PostgreSQL (shared database; Node.js least-privilege role)
  `---- Private service-to-service request
          |
          v
       Python/FastAPI agent service on ECS/AWS Fargate (private; no public route)
          |---- Amazon Bedrock or an explicitly approved external model endpoint
          |---- Amazon RDS for PostgreSQL (FastAPI least-privilege role)
          `---- Amazon S3 quarantine/temporary upload bucket

Both backend services ---- AWS Secrets Manager + AWS KMS
                      `--- Amazon CloudWatch logs/metrics/alarms + AWS CloudTrail audit events

Amazon ECR <- CI/CD security checks <- source repository
Infrastructure provisioned through AWS CDK, Terraform, or CloudFormation
```

### 10.2 Component decisions

| Concern | AWS service / approach | Requirement rationale |
|---|---|---|
| Frontend | React with TypeScript, built as static assets in a private Amazon S3 bucket | Implements the browser experience without making the source bucket public. Frontend assets contain no secrets or server authorization logic. |
| Content delivery and routing | Amazon CloudFront | Serves the React build from S3 and routes `/api/*` to the Node.js API origin under one application domain. The S3 origin uses Origin Access Control. Private/authenticated API responses are not cached; deliberately public session responses use a short, controlled cache policy and invalidation on unpublish. |
| Public backend/API | Node.js with TypeScript on Amazon ECS/AWS Fargate | Owns authentication integration, authorization, users, sessions, sharing, publication, public links, browser-facing validation, and orchestration of calls to the private agent service. |
| Internal agent service | Python/FastAPI on a separate Amazon ECS/AWS Fargate service | Preserves and evolves the existing Python strengths for bounded agent orchestration, dtSearch tokenization/parsing, OCR/document extraction, model integration, deterministic checks, and independent review. It has no public route and trusts only authenticated, authorized work requests from Node.js. |
| Public API ingress | Application Load Balancer with HTTPS, used as a CloudFront origin | Routes browser API traffic only to Node.js and supports streaming responses and health checks. Prefer a CloudFront VPC origin/internal load balancer where regional support and operational constraints permit; otherwise restrict direct load-balancer access to CloudFront. |
| Internal service routing | Amazon ECS Service Connect in a private namespace | Allows Node.js to call FastAPI without exposing FastAPI publicly and provides ECS-managed discovery, connectivity, traffic metrics, and health-aware routing. Security groups, service identity, deadlines, and payload limits continue to enforce the application boundary. An internal load balancer is not required for the initial design. |
| DNS and certificates | Amazon Route 53 and AWS Certificate Manager | Provides the application domain and managed TLS certificate. |
| Authentication | Amazon Cognito-native user pool with managed login | Replaces demo environment-variable credentials and supports password policy, account recovery, token expiry, and revocation. MFA and enterprise federation are not enabled for the initial release. Authorization remains enforced in Node.js. |
| Edge protection | AWS WAF on CloudFront | Provides managed web protections and rate-based rules for frontend, authenticated API, and public-session traffic; application-level identity quotas supplement IP-based controls. |
| Relational persistence | Amazon RDS for PostgreSQL | Shared system of record for both backend services. Separate database roles and schema/table privileges preserve ownership boundaries: Node.js controls identities, sessions, sharing, and publication; FastAPI controls agent-run state and diagnostics. PostgreSQL replaces process-local SQLite and supports transactions, backups, encryption, and Multi-AZ production deployment. |
| Temporary uploads | Private Amazon S3 bucket | Provides encrypted, access-controlled, lifecycle-managed temporary object storage instead of container-local paths. Separate quarantine and clean prefixes/buckets must prevent unscanned processing. |
| Model inference | Provider abstraction with Amazon Bedrock as the preferred AWS-hosted path, subject to quality and legal approval | Centralizes IAM and regional controls. Exact models and retention modes must pass evaluation and governance; direct Anthropic/OpenAI APIs remain disabled unless explicitly approved. |
| Secrets and keys | AWS Secrets Manager and AWS KMS | Removes credentials from environment files/source and provides controlled encryption keys and rotation processes. |
| Images and delivery | Amazon ECR plus CI/CD | Stores immutable images. The pipeline runs tests, dependency/image scanning, migration checks, and staged deployment before production promotion. |
| Monitoring and audit | Amazon CloudWatch and AWS CloudTrail | Supplies sanitized application logs, service metrics, alarms, dashboards, and AWS control-plane audit records. |

### 10.3 Network and isolation requirements

- Use separate AWS accounts or strongly isolated environments for development, staging, and production.
- Deploy production regional resources in `us-east-1`. Do not enable cross-region replication or cross-region inference.
- Place ECS tasks and RDS in private subnets across at least two Availability Zones.
- Restrict security groups so the approved CloudFront origin path alone reaches the public load balancer, the public load balancer reaches only Node.js, Node.js alone can initiate requests to FastAPI, and only the applicable service roles can reach their permitted PostgreSQL schemas/tables.
- Use VPC endpoints for supported AWS services where justified; otherwise control outbound traffic through approved egress and log it.
- Do not assign public IP addresses to application tasks or the database.
- Apply an AWS WAF geographic allow rule for the United States to authenticated and public application routes. Document Geo-IP limitations and do not treat geography filtering as a complete residency or identity control.

### 10.4 Model-provider decision gate

Before production, the team must benchmark models available for in-region inference in `us-east-1` against the same versioned evaluation suite. Selection must consider dtSearch quality, structured-output reliability, streaming, latency, cost, retention, provider terms, and support for independent review. Cross-region inference and model features that retain content must remain off. The application must fail closed when the selected provider configuration violates product policy.

### 10.5 Migration from the current deployment

1. Split the current FastAPI application at explicit domain boundaries: retain and refactor its agent, dtSearch, OCR, and model-integration behavior as a private Python service while implementing a React frontend and a new Node.js public API for identity, sessions, sharing, and publication.
2. Remove Hugging Face metadata and disable the Hugging Face synchronization workflow after AWS staging is accepted.
3. Establish supported Node.js and Python versions, locked dependency workflows, independent health/readiness checks, non-root containers, and configurable service ports.
4. Replace demo authentication with Cognito-native identity without MFA and implement server-side ownership, share-grant, collaborator, reviewer-assignment, and publication authorization.
5. Replace SQLite with shared PostgreSQL using versioned migrations, tenant/ownership constraints, grants, publications, agent-run state, optimistic concurrency, audit events, and separate least-privilege roles for Node.js and FastAPI.
6. Replace server-path archives and local uploads with authenticated downloads/uploads and encrypted S3 temporary storage.
7. Define and test the versioned Node.js-to-FastAPI API, authenticated service identity, streaming/cancellation behavior, deadlines, retry policy, idempotency rules, payload limits, and failure mapping.
8. Build React assets into a private S3 origin served by CloudFront; route `/api/*` only to Node.js and test SPA fallback, security headers, cache separation, and publication invalidation.
9. Add independent `/health` and `/ready` endpoints that do not expose secrets or dependency details; the FastAPI endpoints remain private.
10. Add production-oriented Dockerfiles, a local React-serving container, and Docker Compose orchestration for React, Node.js, FastAPI, and PostgreSQL with deterministic provider stubs and production-like trust boundaries.
11. Build and run the complete release candidate locally, apply migrations, execute automated tests, and complete the documented smoke test before permitting an AWS deployment.
12. Provision AWS resources as code and deploy the exact validated immutable artifacts to a non-production environment.
13. Run security, privacy, sharing-authorization, public-exposure, inter-service failure, load, recovery, and evaluation gates before the supervised pilot.
14. Promote immutable, compatible React, Node.js, and FastAPI artifacts to production with coordinated rollback support.

### 10.6 AWS references supporting the proposal

- AWS recommends Application Load Balancers for HTTP/HTTPS ECS services and documents their use with Fargate: [Use load balancing to distribute Amazon ECS service traffic](https://docs.aws.amazon.com/AmazonECS/latest/developerguide/service-load-balancing.html).
- AWS documents S3 and Application Load Balancers as CloudFront origins, including private VPC origins: [Use various origins with CloudFront distributions](https://docs.aws.amazon.com/AmazonCloudFront/latest/DeveloperGuide/DownloadDistS3AndCustomOrigins.html).
- AWS recommends ECS Service Connect for communication between ECS services and provides managed discovery, connectivity, and traffic monitoring: [Interconnect Amazon ECS services](https://docs.aws.amazon.com/AmazonECS/latest/developerguide/interconnecting-services.html).
- AWS recommends CloudFront Origin Access Control for restricting access to a private S3 origin: [Restrict access to an Amazon S3 origin](https://docs.aws.amazon.com/AmazonCloudFront/latest/DeveloperGuide/private-content-restricting-access-to-s3.html).
- AWS provides a deployment pattern for React single-page applications on S3 and CloudFront: [Deploy a React-based single-page application to Amazon S3 and CloudFront](https://docs.aws.amazon.com/prescriptive-guidance/latest/patterns/deploy-a-react-based-single-page-application-to-amazon-s3-and-cloudfront.html).
- Application Load Balancers can integrate with Cognito or an OIDC provider, although this PRD still requires application-layer authorization: [Authenticate users using an Application Load Balancer](https://docs.aws.amazon.com/elasticloadbalancing/latest/application/listener-authenticate-users.html).
- Cognito user pools support managed login, federation, MFA-capable authentication flows, token expiry, and revocation configuration: [Authentication with Amazon Cognito user pools](https://docs.aws.amazon.com/cognito/latest/developerguide/authentication.html).
- AWS WAF protects Application Load Balancers and supports request inspection and rate-based controls: [AWS WAF developer guide](https://docs.aws.amazon.com/waf/latest/developerguide/waf-chapter.html) and [rate-based rules](https://docs.aws.amazon.com/waf/latest/developerguide/waf-rule-statement-type-rate-based.html).
- AWS WAF geographic match rules can identify country codes such as `US` for allow/block logic: [Geographic match rule statement](https://docs.aws.amazon.com/waf/latest/developerguide/waf-rule-statement-type-geo-match.html).
- RDS PostgreSQL supports Multi-AZ clusters, and RDS integrates with KMS for encryption keys: [Create a Multi-AZ DB cluster](https://docs.aws.amazon.com/AmazonRDS/latest/UserGuide/create-multi-az-db-cluster.html) and [AWS KMS key management for RDS](https://docs.aws.amazon.com/AmazonRDS/latest/UserGuide/Overview.Encryption.Keys.html).
- Bedrock retention behavior is configurable and region-specific; zero-retention mode can block models that require retention: [Amazon Bedrock data retention](https://docs.aws.amazon.com/bedrock/latest/userguide/data-retention.html). This must be verified for the exact selected model and region before launch.

## 11. Data Model and Retention

### 11.1 Minimum logical entities

- Organization/tenant
- User identity and role mapping
- Query-design task/session
- Session share grant with grantee, permission, grantor, status, and timestamps
- Public publication with distinct public identifier, sanitized snapshot/version, publication status, and timestamps
- Public profile with unique public username, publication listing, status, and username-change history
- Expert-reviewer role assignment, review queue assignment, rubric scores, notes, and disposition
- Public-content report, moderation status, action history, and appeal
- Agent run/job with initiating user/session reference, status, limits, service contract version, and timestamps
- Original request and structured interpretation
- Strategy selection and locked constraints
- Candidate version
- Deterministic diagnostic set
- Independent review
- Revision event and reason
- Final status
- Expert disposition
- Categorized user feedback
- File metadata and processing status, without permanent file content by default
- Configuration version references

Every tenant-owned entity must include immutable tenant ownership, and subordinate writes must verify ownership or an applicable active grant through the full parent relationship. Public reads must resolve only through the publication record and public representation, never by exposing the internal session record directly. Node.js must authorize and create a scoped agent run before FastAPI performs work; FastAPI must not infer user authorization from an internal identifier alone.

### 11.2 Approved retention schedule

- Temporary raw uploads and extracted working files: delete within 24 hours after processing, or sooner when the session ends, unless policy requires a shorter period.
- Application sessions and user-visible audit trail: 90 days by default, configurable by organization.
- Security/audit logs: 365 days by default, with confidential content excluded.
- Backups: 35 days for production database backups, subject to the approved recovery and deletion policy.

These periods are approved product defaults. Documented legal holds and mandatory records requirements take precedence, and any change must be reviewed through product, privacy, and records-management governance.

## 12. Success Metrics

Metrics assess query-authoring quality and operational safety, not actual search effectiveness.

| Metric | Pilot target |
|---|---:|
| Copy-ready proposals passing the documented deterministic analyzer | 100% |
| Clear supported requests that reach a final status without workflow error | at least 95% |
| User-supplied required constraints represented in the final proposal | at least 95% |
| Material invented-fact rate in the controlled evaluation set | no more than 1% |
| Ambiguous evaluation cases that appropriately request clarification | at least 90% |
| Controller runs that stop within configured limits | 100% |
| Expert-reviewed proposals accepted or requiring only minor edits | at least 80% |
| Cross-user/tenant access found in automated authorization tests | 0 |
| Private session or excluded field exposed through sharing/publication tests | 0 |
| Revoked named-user grants denied on the next authorized request | 100% |
| Unpublished public sessions denied by the origin after invalidation completes | 100% |
| Critical/high open security findings at production launch | 0 |
| Standard text-only task latency | p95 no more than 45 seconds |
| Pilot monthly availability | at least 99.5% |

Targets must be revisited after a baseline run. No success metric may be described as recall, precision, responsiveness, or retrieval quality unless an authorized future study executes queries against a representative index under a separate protocol.

### 12.1 Provisional pilot capacity, quota, and model-cost estimate

A final budget does not need to be approved to complete this PRD, but it must be approved before the supervised AWS pilot. The initial engineering and load-test profile is:

- 50 registered pilot users
- 25 concurrent authenticated browser sessions
- 5 sustained concurrent agent runs and a tested burst of 10
- 10 agent runs per user per day and 100 per user per month
- A tenant-wide ceiling of 1,000 agent runs per month, which takes precedence over individual quotas
- Model-spend alerts at 50% and 80% of the approved budget and a hard stop at 100%, with an audited administrator override

Illustrative model-cost estimate: using the current published Amazon Bedrock extended-access Claude 3.5 Sonnet rates of $6 per million input tokens and $30 per million output tokens, a task averaging two model calls of 8,000 input and 2,000 output tokens each costs approximately $0.216. A bounded four-call task costs approximately $0.432. At 1,000 tasks per month, the corresponding inference estimate is approximately $216–$432; a provisional **$500 monthly model-inference ceiling** provides a modest contingency. This excludes AWS infrastructure, OCR/image pricing, guardrails, retries beyond the assumption, logging, storage, data transfer, and taxes. The selected model, measured token distribution, revision rate, and pilot usage must replace this illustration before budget approval. Current prices must be rechecked against [Amazon Bedrock pricing](https://aws.amazon.com/bedrock/pricing/) before launch.

## 13. Acceptance Criteria

The production-oriented pilot is accepted only when all of the following are true:

1. A user can authenticate through the Cognito-native identity flow without MFA, sign out, and lose access when the session expires or is revoked; password, throttling, recovery, and monitoring controls operate as documented.
2. Automated tests prove users cannot read or mutate other users' or tenants' sessions, messages, feedback, files, reviews, shares, publications, or exports except through the exact permissions of an active grant.
3. A clear request produces structured intent, strategy, a proposed query, explanation, deterministic diagnostics, independent review, limitations, and one defined final status.
4. Materially ambiguous cases ask a focused question instead of making an unsupported consequential choice.
5. The controller performs no more than the configured number of revisions and always stops.
6. Primary, alternative, revised, and reviewer-suggested queries cannot be copied as ready unless they pass the same blocking deterministic checks.
7. Every automatic revision has a visible reason tied to an existing user instruction or mechanical finding.
8. The UI always states that the query was not executed and does not make retrieval-performance claims.
9. Switching, deleting, expiring, or logging out of a session cannot carry uploaded document context into another session.
10. Malicious model, document, and archive content cannot execute active browser content in the tested attack suite.
11. File and archive workflows enforce type, size, schema, malware, ownership, retention, and transactional-processing controls and never accept a client-selected server path.
12. The AWS staging environment runs across at least two Availability Zones, uses private compute/database networking, encrypted storage, managed secrets, monitoring, alerts, backups, and tested restore/rollback procedures.
13. The approved model/provider configuration satisfies the documented region and retention policy; prohibited cross-region or retaining configurations fail closed.
14. The evaluation suite includes clear, ambiguous, unsupported, malformed, narrow/broad, prompt-injection, multi-turn, and iteration-limit cases and meets the approved pilot thresholds.
15. Experienced dtSearch/eDiscovery reviewers complete the supervised pilot and the product owner, security owner, privacy/legal owner, and domain owner approve production access.
16. An owner can grant and revoke named-user viewer access, and the recipient receives only the allowed read actions. If collaborator access is approved, all collaborative changes are attributed and stale writes cannot silently overwrite a newer version.
17. An owner can preview, confirm, publish, and unpublish a read-only public representation; anonymous tests cannot retrieve excluded fields, internal identifiers, files, or unpublished content.
18. The React frontend and Node.js backend build from a consistent locked JavaScript/TypeScript toolchain, the FastAPI service builds from a locked Python toolchain, and all three deploy as independently versioned but contract-compatible artifacts.
19. Public traffic can reach the Node.js API but cannot route directly to FastAPI; tests verify service authentication, least-privilege PostgreSQL access, request cancellation/deadlines, and safe error mapping across the Node.js/FastAPI boundary.
20. From a clean checkout on a documented supported host, one documented Docker Compose command builds and starts the complete local stack, all required health checks become healthy, database migrations complete, and no production cloud credential is required in deterministic mode.
21. Before AWS staging deployment, the containerized release candidate passes the required automated test suites and a recorded local smoke test covering sign-in or local test identity, session creation, agent generation through FastAPI, persistence, named-user sharing, public preview/publication, and unpublication.
22. The artifacts deployed to AWS staging are traceable to the same source revision and Docker build definitions that passed local validation; any environment-specific build requires the gate to be repeated.
23. The parser, prompts, examples, diagnostics, and expert-review rubric identify dtSearch 2026.01 as the supported syntax contract, and unsupported/index-dependent behavior is disclosed.
24. Production regional resources and model inference remain in `us-east-1`, AWS WAF denies non-U.S. application traffic, and tests verify that authenticated and public routes share the geographic policy.
25. The application has no search-index, repository, or legal-data-source connector; upload tests reject or quarantine reported/detected real legal material and accept only synthetic content not derived from a real proceeding.
26. An administrator can grant/revoke the expert-reviewer role and assign a session for review; the reviewer can submit four rubric scores, notes, and a disposition but cannot exercise administrator, owner, sharing, or publication powers.
27. A user with a published session has a public page under a unique public username, and U.S. visitors can browse/search that profile and open only currently published sanitized sessions.
28. When both tenant policies permit it, an owner can share with an authenticated user in another approved tenant; the recipient tenant is shown before confirmation and revocation takes effect on the next authorized request.
29. A U.S. visitor can report a published profile/session; high-risk reports hide content pending review, administrators can record moderation decisions, owners are notified and may appeal once, and confirmed exposure triggers the incident workflow.
30. Node.js reaches the private FastAPI service through ECS Service Connect; no public or internal load-balancer route exposes FastAPI in the initial design.

## 14. Delivery Plan and Gates

### Phase 1: Secure the target foundation

Use the current FastAPI implementation as the starting point for the private agent service while implementing the React/Node.js public application boundary. Sanitize rendered content; replace server-path archives; enforce ownership and explicit share grants in Node.js; isolate session/file context in both services; validate all copyable queries in FastAPI; remove fallback credentials; add session expiry, CSRF protection, service authentication, and rate limits; add targeted automated tests.

**Gate:** Security, ownership, session-isolation, public API, internal service-authentication, and contract tests pass with no open critical/high issue.

### Phase 2: Define contract and structured state

Implement the four final statuses, strict working-state schemas, visible decision records, permitted actions, and stopping rules.

**Gate:** Every tested run is reconstructable and ends in a valid status within bounds.

### Phase 3: Strengthen deterministic analysis

Implement the tokenizer/parser and semantic rules for the supported syntax subset; apply them consistently to all query variants.

**Gate:** No query can be presented as copy-ready without passing the documented analyzer.

### Phase 4: Add the bounded controller and specialized responsibilities

Implement the intent interpreter, strategy planner, candidate generator, deterministic analyst, independent critic, reconciler, and report builder inside the private FastAPI service. These may share an approved underlying model but must have separated contracts and tests. Node.js creates authorized work requests and presents results without duplicating agent decisions.

**Gate:** Controller transition and stopping tests pass, including provider and malformed-output failures.

### Phase 5: Redesign the collaboration experience

Build the React collaboration interface with strategy modes, locked constraints, clarification, side-by-side versions, findings, revision reasons, final status, expert disposition, named-user sharing, public preview/publication, and the permanent not-executed notice.

**Gate:** Usability and WCAG 2.2 AA review passes for core workflows.

### Phase 6: Build and validate the local container stack

Build the Node.js API container, FastAPI agent-service container, and React local-serving/static artifact reproducibly. Start the complete stack with Docker Compose and PostgreSQL, run migrations and all required automated tests, exercise failure paths, and record the principal-workflow smoke test in deterministic mode. Run separately approved live-provider tests only when required.

**Gate:** The release candidate and its migration set pass the containerized test suite and documented local smoke test from a clean checkout, and the resulting artifact identifiers are recorded.

### Phase 7: Build and validate AWS staging

Deploy the locally validated Node.js API image, FastAPI agent-service image, and React static artifact; provision identity, CloudFront, networking, separate ECS services, RDS, S3, KMS, secrets, WAF, observability, backup, and CI/CD through infrastructure as code; migrate representative non-production data.

**Gate:** Security, privacy, load, failure, restore, rollback, and regional/provider controls pass in staging.

### Phase 8: Evaluate and conduct supervised pilot

Run synthetic and manually authored hypothetical evaluations, version results, categorize failures, and obtain expert ratings before limited production access.

**Gate:** Pilot success metrics and stakeholder approvals are met.

## 15. Dependencies and Assumptions

- The organization will identify a product owner, security owner, privacy/legal owner, AWS operations owner, and qualified dtSearch/eDiscovery reviewers.
- The product contract targets dtSearch 2026.01. Supported syntax, assumed index-dependent behavior, and noise-word limitations will be documented because the application never accesses an actual index configuration.
- AWS account structure and domain remain implementation inputs; the primary region is `us-east-1`, access is U.S.-only, and identities are Cognito-native without MFA for the initial release.
- The selected model must support approved in-region `us-east-1` processing and retention settings. Real legal or matter content is prohibited regardless of provider capability.
- Permanent disconnection from search indexes, document repositories, review platforms, and legal-proceeding data sources is a product boundary.
- Development and evaluation will use synthetic or manually authored hypothetical material that is not derived from a real matter.
- Session owners are responsible for having authority to share or publish content, while the product must provide safeguards, warnings, policy controls, and revocation.
- Developers and CI runners will have a documented supported Docker Engine and Docker Compose version with sufficient CPU, memory, and disk for the complete local stack.

## 16. Risks and Mitigations

| Risk | Impact | Mitigation |
|---|---|---|
| Users over-trust a fluent proposal | Legally or operationally inappropriate query | Permanent limitation notice, bounded status language, diagnostics, expert review, no retrieval claims |
| Model invents facts or drops constraints | Query no longer reflects intent | Structured interpretation, locked constraints, independent critic, coverage metrics, user confirmation |
| Parser supports less than dtSearch itself | False rejection or false confidence | Define supported subset, surface unsupported constructs, version rules, validate with domain experts |
| Uploaded content contains prompt injection or malware | Manipulated output or compromised service | Quarantine/scanning, isolated bounded parsing, untrusted-data boundaries, adversarial tests |
| A user uploads real legal data despite the prohibition | Privacy, privilege, contractual, or regulatory harm | Attestation, synthetic-only policy, quarantine/reporting, upload kill switch, incident workflow, provider/region allowlists |
| Cross-user or cross-matter leakage | Confidentiality breach | Tenant-scoped authorization, database constraints, explicit document binding, automated isolation tests |
| A user accidentally publishes confidential session content | Irreversible and potentially search-indexed disclosure | Private default, exact public preview, explicit discoverability/indexing warning, restricted public schema, tenant kill switch, report/takedown flow, revocation warning |
| No MFA for initial Cognito users | Account takeover has fewer authentication barriers | Strong Cognito password policy, compromised-credential protection where available, throttling, session expiry/revocation, monitoring, recovery controls, and a documented MFA hardening path |
| Stale CDN content remains available after unpublish | Revoked content remains temporarily accessible | Short public cache TTL, invalidation on unpublish, origin-side publication check, incident test and runbook |
| Collaborators overwrite each other's changes | Lost work or misleading audit history | Versioned updates, optimistic concurrency checks, attributed immutable events, conflict UI |
| Node.js and FastAPI contracts drift | Failed requests, malformed agent state, or unsafe retries | Versioned OpenAPI/schema contract, generated clients or compatibility checks, consumer/provider tests, coordinated deployment and rollback |
| One service gains excessive shared-database access | Authentication data or agent content is exposed or corrupted across boundaries | Separate database roles and schema ownership, migration review, denied-access tests, audited emergency access |
| Node.js retries a non-idempotent agent request | Duplicate model calls, records, or cost | Idempotency keys, explicit retry classifications, request deadlines, cancellation propagation, durable run status |
| Local containers differ from AWS runtime behavior | A release passes locally but fails or behaves differently in staging | Use the same backend Dockerfiles and immutable images, pin base images and architectures, validate environment-specific configuration separately, and require AWS staging gates |
| Local testing accidentally uses production credentials or matter data | Unauthorized access, cost, or confidentiality breach | Credential-free deterministic mode by default, explicit non-production integration profiles, secret scanning, environment allowlists, and documented test-data rules |
| Agent loops or model costs spike | Poor availability and uncontrolled spend | Hard iteration/token/time/cost limits, quotas, alarms, circuit breakers |
| External model outage or behavioral change | Failed or degraded generation/review | Versioned evaluations, explicit failure state, provider abstraction, controlled rollback |
| AWS configuration drift or overly broad IAM | Security and reliability failure | Infrastructure as code, least privilege, policy scanning, CloudTrail, environment separation |

## 17. Resolved Decisions and Remaining Approvals

Addendum No. 4 resolves the syntax version, permanent isolation boundary, AWS region and geography, real-document prohibition, initial identity method, administrator-assigned expert role, retention periods, public discovery model, cross-tenant sharing, ECS routing approach, and supported local platform. Those decisions are now requirements in the preceding sections rather than open questions.

The following approvals remain before the supervised pilot, but they do not block implementation of the foundation:

1. **Model and budget approval:** Run representative benchmarks in `us-east-1`, replace the illustrative token assumptions with measured values, and approve or revise the provisional 1,000-run/$500 monthly ceiling and user quotas.
2. **Collaborator release scope:** Decide whether the initial release enables the collaborator permission described in FR-11 or ships named-user sharing as viewer-only.
3. **Expert rubric calibration:** Confirm the proposed four-dimension, five-point rubric and minor/major-edit definitions with the administrator and first designated reviewers after a calibration exercise.
4. **Moderation approval:** Confirm the proposed report categories, immediate-hide triggers, one-U.S.-business-day initial-review target, administrator powers, owner notification, and one-appeal process.
5. **Model selection:** Select the generation and independent-review model(s) that meet quality, in-region processing, retention, latency, and cost gates. This does not alter the prohibition on real legal documents.

## 18. Source Material Reviewed

- `Planning/Agentic Plan.md`
- `Planning/Product Requirements Documents.md` (original draft)
- `Code Review/Project Summary.md`
- `Code Review/Code Review.md`
- Current application README, Dockerfile, and package metadata under `v1.0/proj_NLtodtSearch/`
- AWS documentation linked in Section 10.6
- `Instructions/PRD Instructions.md`, Addenda No. 1 through No. 4
