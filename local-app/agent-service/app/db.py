import json
import os
from datetime import datetime, timezone

import psycopg

from .models import AgentRequest, AgentResponse


def connect():
    if os.getenv("DATABASE_URL"):
        return psycopg.connect(os.environ["DATABASE_URL"])
    return psycopg.connect(
        host=os.environ["DB_HOST"],
        port=int(os.getenv("DB_PORT", "5432")),
        dbname=os.getenv("DB_NAME", "nltodtsearch"),
        user=os.environ["DB_USER"],
        password=os.environ["DB_PASSWORD"],
        sslmode="require" if os.getenv("DB_SSL") == "true" else "prefer",
    )


def record_started(request: AgentRequest) -> None:
    with connect() as conn:
        conn.execute(
            """
            INSERT INTO agent.runs (id, session_id, user_id, objective, strategy, status, attempt_count)
            VALUES (%s::uuid, %s::uuid, %s::uuid, %s, %s, 'running', 1)
            """,
            (request.run_id, request.session_id, request.user_id, request.objective, request.strategy),
        )


def record_completed(response: AgentResponse) -> None:
    with connect() as conn:
        conn.execute(
            """
            UPDATE agent.runs
            SET status = %s, result = %s::jsonb, completed_at = %s
            WHERE id = %s::uuid
            """,
            (
                response.status,
                json.dumps(response.model_dump()),
                datetime.now(timezone.utc),
                response.run_id,
            ),
        )


def record_failed(run_id: str, error: str) -> None:
    with connect() as conn:
        conn.execute(
            """
            UPDATE agent.runs SET status = 'failed', error = %s, completed_at = %s WHERE id = %s::uuid
            """,
            (error[:1000], datetime.now(timezone.utc), run_id),
        )
