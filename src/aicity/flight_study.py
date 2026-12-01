"""The Study screen's read model. Reads only.

"weeks" are the five Monday weeks ending with the current one, oldest first, with the
minutes logged in each (a Sunday belongs to the week that started six days before).
"month_minutes" is this calendar month's, as in the Overview. The weekly target is the
latest one set, or 0. Only open recommendations are listed, oldest first, each with its
skill's category (its colour); their provider and link aren't sent.
"""

import sqlite3
from datetime import date, timedelta

from aicity.db import with_transaction
from aicity.plan import monday_of

WEEKS = 5


def study_view(conn: sqlite3.Connection, today: date) -> dict:
    # One transaction, so a change from another program can't land between the reads.
    return with_transaction(conn, lambda: _read(conn, today))


def _read(conn: sqlite3.Connection, today: date) -> dict:
    month_minutes = conn.execute(
        "SELECT coalesce(sum(minutes), 0) FROM fs_study WHERE substr(day, 1, 7) = ?",
        (f"{today:%Y-%m}",),
    ).fetchone()[0]
    target = conn.execute(
        "SELECT minutes_per_week FROM fs_study_target ORDER BY id DESC LIMIT 1"
    ).fetchone()
    skills = conn.execute("SELECT name, category FROM fs_skills ORDER BY name COLLATE NOCASE")
    return {
        "month_minutes": month_minutes,
        "target_minutes": 0 if target is None else target[0],
        "weeks": _weeks(conn, today),
        "skills": [{"name": name, "category": category} for name, category in skills],
        "recommendations": _open_recommendations(conn),
    }


def _weeks(conn: sqlite3.Connection, today: date) -> list[dict]:
    current = monday_of(today)
    starts = [current - timedelta(weeks=back) for back in reversed(range(WEEKS))]
    totals = dict.fromkeys(starts, 0)
    for day, minutes in conn.execute(
        "SELECT day, sum(minutes) FROM fs_study WHERE day BETWEEN ? AND ? GROUP BY day",
        (starts[0].isoformat(), (current + timedelta(days=6)).isoformat()),
    ):
        totals[monday_of(date.fromisoformat(day))] += minutes
    return [{"start": start.isoformat(), "minutes": totals[start]} for start in starts]


def _open_recommendations(conn: sqlite3.Connection) -> list[dict]:
    rows = conn.execute(
        "SELECT r.id, s.name, s.category, r.kind, r.title, r.free, r.price, r.hours "
        "FROM fs_recommendations r JOIN fs_skills s ON s.id = r.skill_id "
        "WHERE r.status = 'open' ORDER BY r.id"
    )
    keys = ("id", "skill", "category", "kind", "title", "free", "price", "hours")
    return [dict(zip(keys, row, strict=True)) | {"free": bool(row[5])} for row in rows]
