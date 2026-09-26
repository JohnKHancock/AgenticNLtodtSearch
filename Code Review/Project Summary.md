# NLtodtSearch v1.0 — Project Summary

## Purpose

NLtodtSearch is a demonstration web application for eDiscovery professionals. It translates a plain-English description of the material a user wants to find into a proposed dtSearch query. It also explains the query, suggests alternatives, reports a confidence level, and can optionally ask a second language model to review the result.

The application is advisory only. It does not connect to a dtSearch index, execute searches, measure recall or precision, or prove that a proposed query behaves correctly against a particular corpus. Its output therefore needs expert review before use in a legal matter.

## What a User Can Do

A user signs in with credentials supplied through environment variables and can then:

- ask for a dtSearch query in conversational language;
- receive streamed text plus a structured query, explanation, alternatives, and confidence rating;
- see a deterministic syntax warning and, when configured, an independent OpenAI-model review;
- upload PDF, DOCX, TXT, PNG, JPG, or WEBP documents and obtain categorized search-term suggestions;
- keep an uploaded document in browser memory as context for later questions;
- save and reload conversations backed by SQLite;
- mark an answer correct or incorrect and add an optional comment;
- download the visible chat as text; and
- archive or restore saved sessions as JSON using a server-side path.

## Active Architecture

The active application is under `v1.0/proj_NLtodtSearch/application/`. The code in `previous_project/` is an earlier Gradio/OpenAI proof of concept and is not used by the current runtime.

| Layer | Implementation | Responsibility |
|---|---|---|
| Browser UI | Bootstrap 5 and vanilla JavaScript in `application/static/index.html` | Login, chat, streaming display, session navigation, uploads, result review, feedback, theme, and downloads |
| HTTP service | FastAPI in `application/app.py` | Authentication, API routes, file handling, server-sent events, persistence orchestration, and static-file delivery |
| Query generation | Anthropic SDK in `application/core/converter.py` | Claude calls, streaming, structured tool results, history trimming, document context, retry, and reviewer coordination |
| Prompt contract | `application/core/prompt_builder.py` | dtSearch reference, examples, behavioral rules, prompt caching, and the result schema |
| Deterministic validation | `application/core/validator.py` | Lightweight checks for blank queries, delimiter balance, proximity notation, and lone reserved words |
| Independent review | `application/core/reviewer.py` | Optional OpenAI-model critique and proposed corrections |
| Persistence | SQLite through `application/core/db.py` | Sessions, messages, structured results, feedback, and JSON import/export |
| Deployment | Docker and Hugging Face Spaces | Python 3.11 container served by Uvicorn on port 7860 |

## End-to-End Query Flow

1. The browser posts the user's message, browser-held history, current session ID, and optional document context to `/api/chat/stream`.
2. `DTSearchConverter` combines the message with history and injects document text, if present.
3. The converter calls Claude with a cached system prompt and a `return_dtsearch_result` tool schema.
4. Conversational text is streamed to the browser as server-sent events.
5. If Claude invokes the tool, the backend extracts the structured dtSearch result.
6. The rule-based validator checks the primary query. A failed query gets one model retry.
7. If an OpenAI key is configured, `ResponseReviewer` assesses the result and may propose a correction.
8. The backend saves the user message, assistant text, structured result, and review metadata to SQLite.
9. The browser renders the full result in chat and the verification information in the review panel.

## Document Flow

Text PDFs are parsed with PyMuPDF, DOCX files with `python-docx`, and TXT files as UTF-8. Images and PDFs with little embedded text are sent to Claude vision for OCR; scanned PDFs are limited to their first five pages. Extracted text is returned to the browser, analyzed by Claude, and retained in JavaScript state. At most 50,000 characters are injected into later model calls. This context is not persisted with the saved session and must be re-uploaded after a fresh page load.

## Data and Configuration

SQLite creates three tables: `sessions`, `messages`, and `feedback`. Session list/load/delete operations are scoped by username. Structured results and reviewer metadata are stored as JSON in the message row.

Important settings include:

- `ANTHROPIC_API_KEY` for generation and OCR;
- `OPENAI_API_KEY` and `REVIEWER_MODEL` for optional independent review;
- `USERS` or numbered `DEMO_USER_N` / `DEMO_PASS_N` values for login;
- `DB_PATH` for the SQLite location;
- a 2,000-character chat-message limit;
- a 50 MB upload limit; and
- an 8,000-token history budget.

If no users are configured, the code falls back to `demo` / `demo123`.

## Test Assets

The repository contains 34 parameterized/unit test cases covering configuration, the prompt contract, basic validation, and SQLite operations. It also contains a manual, live-API evaluation over 15 representative prompts. The integration-test directory is empty, and there are no automated tests for the FastAPI endpoints, authentication, streaming converter, reviewer, upload/OCR flow, archive handling, or browser UI.

The tests were inspected but could not be executed during this review: `pytest` is declared in `application/requirements.txt` but is not installed in the review environment (`pytest` was not recognized, and `python -m pytest` reported `No module named pytest`). No live model evaluation was attempted because it would require credentials, network access, cost, and nondeterministic external calls.

## Strengths

- The active implementation has useful separation between web delivery, prompt construction, generation, validation, review, and persistence.
- Anthropic tool use gives the UI a structured result instead of relying on fragile text parsing.
- Streaming improves perceived responsiveness, and prompt caching plus token counting are thoughtful cost/context controls.
- The prompt includes relevant dtSearch operators, caveats, and representative eDiscovery examples.
- A deterministic validator and optional second-model reviewer create layered quality checks.
- SQLite operations use parameterized values, and ordinary session reads/deletes are user-scoped.
- The application supports both text-native and scanned legal documents without a frontend build toolchain.
- The older proof of concept is retained separately, making the architectural evolution understandable.

## Principal Risks and Limitations

The current version is appropriate as a controlled demonstration, not as a production legal-search service.

The most important issues are:

1. **Stored cross-site scripting risk.** Assistant and imported archive content is converted to HTML with `marked` and assigned to `innerHTML` without sanitization.
2. **Unsafe archive paths.** An authenticated client can ask the server to read or overwrite an arbitrary filesystem path accessible to the application process.
3. **Incomplete object ownership checks.** Chat and analysis requests accept a client-provided session ID, and feedback accepts a message ID, without verifying that the object belongs to the authenticated user.
4. **Demo-grade authentication.** Passwords are plain environment values, tokens live in an unbounded in-memory dictionary, sessions have no expiry, and unsafe fallback credentials are enabled.
5. **Quality controls are shallower than the UI implies.** The validator is not a dtSearch parser, corrected reviewer queries are not deterministically validated, and the label “corrections applied” overstates what happens.
6. **Cross-session context contamination.** Loading another saved session does not clear the previously uploaded document context, so a later query may silently use the wrong document.
7. **Untrusted and oversized client state.** Conversation history and document context are supplied by the browser with little schema or size validation; uploads are read fully into memory before the size decision.
8. **Confidentiality concerns.** Document text and images may be sent to an external model provider. Matter authorization, privilege, retention, residency, and provider-contract requirements are not enforced by the application.
9. **Coverage gaps.** The highest-risk API, LLM, browser, security, and file-processing paths lack automated tests.
10. **Build inconsistency.** `pyproject.toml` requires Python 3.13 and has no dependencies, while Docker uses Python 3.11 and installs broad minimum versions from `application/requirements.txt`.

## Overall Assessment

NLtodtSearch v1.0 is a capable prototype with a clear user problem, a sensible small-system architecture, and several strong LLM engineering ideas. Its structured generation, streaming, prompt examples, deterministic retry, optional independent review, and persisted feedback form a good foundation for experimentation.

Before broader or production use, the team should first sanitize rendered model content, replace path-based archives with normal HTTP downloads/uploads, enforce ownership in the database layer, correct document-context lifecycle behavior, validate reviewer corrections, and add API/security tests. Production readiness would additionally require real identity management, persistent expiring sessions, CSRF and rate-limit controls, stricter request schemas and size limits, privacy governance, reproducible dependency locking, and validation against an actual dtSearch environment and representative legal corpora.
