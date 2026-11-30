# Local verification

Verified on Windows 10 x64 on 2026-09-26.

- Docker Engine: 29.8.0
- PostgreSQL, FastAPI, Node API, and nginx/React containers: healthy
- Python agent tests executed in the image: 5 passed
- Node authorization tests executed in the image: 3 passed
- Node TypeScript production build: passed
- React/Vite production build: passed
- End-to-end smoke test: passed
  - registration and token authentication
  - private session creation
  - deterministic agent run and dtSearch generation
  - viewer sharing and permission enforcement
  - immutable public publication access
  - unpublish link revocation
- Final handoff database: reset and confirmed to contain zero users
- Local application URL: `http://localhost:3000`

The running stack defaults to deterministic agent mode. No external model call is required for the verified workflow.

## Product review 001 regression — 2026-10-02

- Root cause: conversational request words were incorrectly promoted to search concepts, and explicit natural-language proximity was not parsed.
- Production FastAPI image: 11 tests passed.
- Running authenticated agent endpoint verified both submitted review phrasings.
- Returned query for each: `apple W/25 banana`.
- Returned required concepts for each: `apple`, `banana`.
- Automated critic approved both results.
