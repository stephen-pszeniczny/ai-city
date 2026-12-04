"""Belt events: which data rocket routes fired, and when.

A row is only an id, a route and a time. Nothing from the record that caused it (title,
pay, platform, proposal text) is ever stored or served.
"""

import sqlite3
from collections.abc import Callable
from datetime import UTC, datetime

_STAMP_FORMAT = "%Y-%m-%dT%H:%M:%SZ"
PAGE_LIMIT = 20


class BeltEventStore:
    def __init__(self, conn: sqlite3.Connection, clock: Callable[[], datetime]) -> None:
        self._conn = conn
        self._clock = clock

    def record(self, route: str) -> int:
        """Add an event and return its id. Joins the caller's transaction, if any.

        The database refuses any route but the known ones (sqlite3.IntegrityError).
        """
        now = self._clock()
        if now.tzinfo is None:
            raise ValueError("The clock must return a timezone-aware time.")
        stamp = now.astimezone(UTC).strftime(_STAMP_FORMAT)
        cursor = self._conn.execute(
            "INSERT INTO belt_events (route, at) VALUES (?, ?)", (route, stamp)
        )
        return cursor.lastrowid

    def after(self, event_id: int, limit: int = PAGE_LIMIT) -> list[dict]:
        """Events newer than event_id, oldest first, at most limit (20 by default)."""
        rows = self._conn.execute(
            "SELECT id, route FROM belt_events WHERE id > ? ORDER BY id LIMIT ?",
            (event_id, min(limit, PAGE_LIMIT)),
        ).fetchall()
        return [{"id": r[0], "route": r[1]} for r in rows]

    def latest_id(self) -> int:
        return self._conn.execute("SELECT COALESCE(MAX(id), 0) FROM belt_events").fetchone()[0]
