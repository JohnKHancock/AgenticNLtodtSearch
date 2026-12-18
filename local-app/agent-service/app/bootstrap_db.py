import os
from pathlib import Path

import psycopg


def main() -> None:
    required = ["DB_ADMIN_HOST", "DB_ADMIN_PASSWORD", "API_DB_PASSWORD", "AGENT_DB_PASSWORD"]
    missing = [name for name in required if not os.getenv(name)]
    if missing:
        raise RuntimeError(f"Missing database bootstrap settings: {', '.join(missing)}")
    sql_path = Path("/service/database/init.sql")
    script = sql_path.read_text(encoding="utf-8")
    script = script.replace("local-api-only", os.environ["API_DB_PASSWORD"].replace("'", "''"))
    script = script.replace("local-agent-only", os.environ["AGENT_DB_PASSWORD"].replace("'", "''"))
    connection = psycopg.connect(
        host=os.environ["DB_ADMIN_HOST"],
        port=int(os.getenv("DB_ADMIN_PORT", "5432")),
        dbname=os.getenv("DB_ADMIN_NAME", "nltodtsearch"),
        user=os.getenv("DB_ADMIN_USER", "appadmin"),
        password=os.environ["DB_ADMIN_PASSWORD"],
        sslmode="require",
        autocommit=True,
    )
    with connection:
        connection.execute(script)
        for migration in sorted(Path("/service/database/migrations").glob("*.sql")):
            connection.execute(migration.read_text(encoding="utf-8"))


if __name__ == "__main__":
    main()
