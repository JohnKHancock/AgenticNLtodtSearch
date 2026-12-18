import os

from fastapi import FastAPI, File, Form, Header, HTTPException, UploadFile

from .db import record_completed, record_failed, record_started
from .engine import analyze_document, run_agent
from .models import AgentRequest, AgentResponse, DocumentAnalysisResponse


app = FastAPI(
    title="NLtodtSearch Private Agent Service",
    version="0.1.0",
    docs_url=None,
    redoc_url=None,
)


@app.get("/health")
def health() -> dict[str, str]:
    return {"status": "ok"}


@app.get("/ready")
def ready() -> dict[str, str]:
    if not os.getenv("DATABASE_URL") and not os.getenv("DB_HOST"):
        raise HTTPException(status_code=503, detail="Database is not configured")
    return {"status": "ready", "mode": os.getenv("MODEL_MODE", "deterministic")}


@app.post("/agent/run", response_model=AgentResponse)
def create_run(request: AgentRequest, x_internal_service: str | None = Header(default=None)) -> AgentResponse:
    expected = os.getenv("INTERNAL_SERVICE_TOKEN")
    if not expected or x_internal_service != expected:
        raise HTTPException(status_code=401, detail="Authenticated internal service required")
    record_started(request)
    try:
        response = run_agent(request)
        record_completed(response)
        return response
    except Exception as exc:
        record_failed(request.run_id, str(exc))
        raise HTTPException(status_code=502, detail="Agent execution failed") from exc


@app.post("/agent/document-terms", response_model=DocumentAnalysisResponse)
async def document_terms(
    context: str = Form(..., min_length=1, max_length=10_000),
    file: UploadFile = File(...),
    x_internal_service: str | None = Header(default=None),
) -> DocumentAnalysisResponse:
    expected = os.getenv("INTERNAL_SERVICE_TOKEN")
    if not expected or x_internal_service != expected:
        raise HTTPException(status_code=401, detail="Authenticated internal service required")
    if file.content_type != "application/pdf" or not file.filename or not file.filename.lower().endswith(".pdf"):
        raise HTTPException(status_code=400, detail="A PDF file is required")
    content = await file.read(25 * 1024 * 1024 + 1)
    if len(content) > 25 * 1024 * 1024:
        raise HTTPException(status_code=413, detail="PDF files are limited to 25 MB")
    try:
        return analyze_document(file.filename, content, context.strip())
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    except Exception as exc:
        raise HTTPException(status_code=502, detail="Document analysis failed") from exc
