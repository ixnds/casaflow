"""
Idempotently ensure the dedicated PostgreSQL logical database (POSTGRES_DB_NAME)
exists when sharing a single Postgres container across multiple hobby apps.

Never touches or modifies any other database (e.g. KEFAI's default database).
"""

import os
import re
import sys


def main() -> int:
    target_db = os.getenv("POSTGRES_DB_NAME", "").strip()
    admin_url = os.getenv("DATABASE_URL", "").strip()

    if not target_db or not admin_url:
        return 0
    if not admin_url.startswith(("postgres://", "postgresql://")):
        return 0
    if not re.fullmatch(r"[a-zA-Z_][a-zA-Z0-9_]*", target_db):
        print(f"[DepFlow] Invalid POSTGRES_DB_NAME: {target_db!r}", file=sys.stderr)
        return 1

    import psycopg
    from psycopg import sql

    try:
        with psycopg.connect(admin_url, autocommit=True, connect_timeout=15) as conn:
            with conn.cursor() as cur:
                cur.execute("SELECT 1 FROM pg_database WHERE datname = %s", (target_db,))
                if cur.fetchone():
                    print(f"[DepFlow] Logical database '{target_db}' already exists.")
                else:
                    cur.execute(
                        sql.SQL("CREATE DATABASE {}").format(sql.Identifier(target_db))
                    )
                    print(f"[DepFlow] Created isolated logical database '{target_db}'.")
    except Exception as exc:
        print(f"[DepFlow] Failed ensuring database '{target_db}': {exc}", file=sys.stderr)
        return 1

    return 0


if __name__ == "__main__":
    raise SystemExit(main())
