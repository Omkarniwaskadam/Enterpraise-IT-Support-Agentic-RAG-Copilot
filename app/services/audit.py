import json
import sqlite3
from datetime import datetime, timezone
from pathlib import Path
from app.core.config import get_settings

settings = get_settings()

def init_db() -> None:
    db_path = Path(settings.audit_db_path)
    db_path.parent.mkdir(parents=True, exist_ok=True)
    with sqlite3.connect(db_path) as con:
        con.execute(
            """CREATE TABLE IF NOT EXISTS query_audit (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                created_at TEXT NOT NULL,
                question TEXT NOT NULL,
                source_used TEXT NOT NULL,
                trace_json TEXT NOT NULL
            )"""
        )

def write_audit(question: str, source_used: str, trace: list[str]) -> None:
    db_path = Path(settings.audit_db_path)
    db_path.parent.mkdir(parents=True, exist_ok=True)
    with sqlite3.connect(db_path) as con:
        con.execute(
            "INSERT INTO query_audit(created_at, question, source_used, trace_json) VALUES (?, ?, ?, ?)",
            (datetime.now(timezone.utc).isoformat(), question, source_used, json.dumps(trace)),
        )


def read_audit(limit: int = 25) -> list[dict]:
    db_path = Path(settings.audit_db_path)
    if not db_path.exists():
        return []
    safe_limit = max(1, min(limit, 200))
    with sqlite3.connect(db_path) as con:
        rows = con.execute(
            """SELECT id, created_at, question, source_used, trace_json
               FROM query_audit
               ORDER BY id DESC
               LIMIT ?""",
            (safe_limit,),
        ).fetchall()
    items = []
    for row_id, created_at, question, source_used, trace_json in rows:
        try:
            trace = json.loads(trace_json)
        except json.JSONDecodeError:
            trace = []
        items.append(
            {
                "id": row_id,
                "created_at": created_at,
                "question": question,
                "source_used": source_used,
                "trace": trace,
            }
        )
    return items