# HuggingFace Space Deployment

This project is deployed as a Docker-based [HuggingFace Space](https://huggingface.co/spaces/jkhancock/NLtodtSearch), kept in sync with the GitHub repo via a GitHub Actions workflow.

## Architecture

- **GitHub** (`origin`) is the source of truth — this is where normal development happens.
- **HuggingFace Space** (`hf` git remote) mirrors `main` and is what actually runs the live app.
- A GitHub Actions workflow automatically force-pushes `main` to the HF Space's git remote on every push, so no manual deploy step is needed.

```
git push origin main
        │
        ▼
GitHub Actions (sync_to_hf.yml)
        │
        ▼
git push hf main --force  →  huggingface.co/spaces/jkhancock/NLtodtSearch
        │
        ▼
HF Space rebuilds the Docker image and restarts the app
```

## CI/CD workflow

`.github/workflows/sync_to_hf.yml` runs on every push to `main`:

1. Checks out the repo (full history, LFS enabled).
2. Adds the HF Space as a git remote, authenticated with an HF token: `https://user:${HF_TOKEN}@huggingface.co/spaces/jkhancock/NLtodtSearch`.
3. Force-pushes `main` to that remote.

**Required secret**: `HF_TOKEN` must be set in the GitHub repo's Actions secrets (Settings → Secrets and variables → Actions). This is a HuggingFace access token with write access to the Space.

Because the push uses `--force`, the HF Space's git history is always overwritten to match GitHub's `main` — the Space repo itself should never be edited directly, or those edits will be silently discarded on the next sync.

## How the Space builds the app

HF Spaces reads the YAML front matter at the top of `README.md` to configure the Space:

```yaml
---
title: NLtodtSearch
emoji: 🔍
colorFrom: blue
colorTo: indigo
sdk: docker
app_port: 7860
pinned: false
---
```

`sdk: docker` tells HF to build and run the `Dockerfile` at the repo root instead of using one of the pre-built SDKs (Gradio/Streamlit/static).

`Dockerfile`:

```dockerfile
FROM python:3.11-slim
WORKDIR /app
COPY application/requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt
COPY application/ ./application/
WORKDIR /app/application
EXPOSE 7860
CMD ["uvicorn", "app:app", "--host", "0.0.0.0", "--port", "7860"]
```

Notes:
- The app must bind to `0.0.0.0:7860` (not `127.0.0.1`) so the container is reachable from outside — `application/app.py` runs `uvicorn.run(app, host="0.0.0.0", port=7860)` for this reason.
- `app_port: 7860` in the README front matter must match `EXPOSE`/the uvicorn port.

## Secrets and configuration on the Space

The app needs environment variables at runtime (see `application/.env.example`):

- `ANTHROPIC_API_KEY`
- `DEMO_USER_1` / `DEMO_PASS_1` (and additional `DEMO_USER_N` / `DEMO_PASS_N` pairs, up to 20, for demo login accounts)

These are **not** committed to git (`.env` is git-ignored). On HF, they're configured under the Space's **Settings → Repository secrets**, not baked into the Docker image. Adding a new demo user only requires adding a new secret pair and restarting the Space — no code change.

## Session cookie behavior (iframe context)

HF Spaces embeds the app in an iframe on `huggingface.co`, which is cross-site relative to the Space's own subdomain. The login session cookie is therefore set with:

```python
response.set_cookie("session", token, httponly=True, samesite="none", secure=True)
```

`samesite="lax"` (the original default) breaks the cookie in this cross-site iframe context — `samesite="none"` + `secure=True` is required for the session cookie to be accepted by the browser when the app is loaded inside HF's iframe.

## Manual deployment (if needed)

If the Actions workflow isn't available/failing, the same result can be achieved manually from a local clone with the `hf` remote configured:

```bash
git push hf main --force
```

This requires being authenticated to HuggingFace (e.g. via an HF token in the remote URL or `huggingface-cli login` + credential helper).

## Local development vs. deployment

Locally, the app is run directly with `python application/app.py`, using a `.env` file for secrets. No Docker is needed for local dev — Docker is only how the HF Space packages and runs the app in production.
