"""Flight School's Archive: the finished months, each with its counts and its bullets.

A month is finished once it has a progress check. ready, new, study_minutes and
resume_label are what that check saved. levels_up and new_skills come from its level
changes: levels_up adds up the rises, as in the Overview's levels_this_year (a new
skill's first level isn't a rise, and a fall isn't taken off). bullets and examples
count what is saved under that month now. The latest month is the one finished last,
not the highest; of two finished in the same second, the higher.

The list carries no stored text but resume version labels. One month adds its bullets.
"""

import json
import sqlite3

from aicity.db import with_transaction
from aicity.flight_store import FlightNotFound, check_month


def archive_view(conn: sqlite3.Connection) -> dict:
    """{"months": each finished month's counts, oldest first, "latest": month or None}."""
    return with_transaction(conn, lambda: _view(conn))


def archive_month(conn: sqlite3.Connection, month: str) -> dict:
    """One finished month: its counts, and "bullet_texts" oldest first.

    FlightError for a badly formed month, FlightNotFound for one that isn't finished.
    """
    check_month(month)

    def read() -> dict:
        found = _months(conn, month)
        if not found:
            raise FlightNotFound("That month isn't finished.")
        texts = conn.execute("SELECT text FROM fs_bullets WHERE month = ? ORDER BY id", (month,))
        return found[0] | {"bullet_texts": [r[0] for r in texts]}

    return with_transaction(conn, read)


def _view(conn: sqlite3.Connection) -> dict:
    latest = conn.execute(
        "SELECT m.month FROM fs_progress p JOIN fs_months m ON m.month = p.month "
        "ORDER BY m.done_at DESC, m.month DESC LIMIT 1"
    ).fetchone()
    return {"months": _months(conn), "latest": None if latest is None else latest[0]}


def _months(conn: sqlite3.Connection, only: str | None = None) -> list[dict]:
    """The finished months' counts, oldest first; only that month's, if one is named."""
    rows = conn.execute(
        "SELECT month, competencies_ready, competencies_new, level_changes_json, "
        "study_minutes, resume_label, "
        "(SELECT count(*) FROM fs_bullets b WHERE b.month = p.month), "
        "(SELECT count(*) FROM fs_examples e WHERE e.month = p.month) "
        "FROM fs_progress p WHERE ?1 IS NULL OR month = ?1 ORDER BY month",
        (only,),
    ).fetchall()
    months = []
    for month, ready, new, changes_json, minutes, label, bullets, examples in rows:
        changes = json.loads(changes_json)
        months.append(
            {
                "month": month,
                "ready": ready,
                "new": new,
                "levels_up": sum(
                    c["to"] - c["from"]
                    for c in changes
                    if c["from"] is not None and c["to"] > c["from"]
                ),
                "new_skills": sum(c["from"] is None for c in changes),
                "bullets": bullets,
                "examples": examples,
                "study_minutes": minutes,
                "resume_label": label,
            }
        )
    return months
