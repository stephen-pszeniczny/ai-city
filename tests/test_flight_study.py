"""The Study screen's read model (src/aicity/flight_study.py).

Everything here is made up. What matters: five weeks starting on Mondays with the current
one last, minutes summed by week and by calendar month, and open recommendations only.
"""

from datetime import UTC, date, datetime
from itertools import pairwise

import pytest

from aicity.db import DbKind, open_database
from aicity.flight_store import FlightStore
from aicity.flight_study import study_view
from aicity.tasks import TaskStore

NOW = datetime(2026, 11, 29, 15, 0, tzinfo=UTC)
TODAY = date(2026, 11, 29)  # a Sunday
MONDAYS = ["2026-10-26", "2026-11-02", "2026-11-09", "2026-11-16", "2026-11-23"]


@pytest.fixture
def conn(tmp_path):
    c = open_database(tmp_path / "sample.db", DbKind.SAMPLE)
    yield c
    c.close()


@pytest.fixture
def store(conn):
    return FlightStore(
        conn, TaskStore(conn, stale_after_days=7, clock=lambda: NOW), clock=lambda: NOW
    )


def accept(store, month, kind, *payloads):
    for pid in store.add_proposals(month, [{"kind": kind, "payload": p} for p in payloads]):
        store.decide(pid, "accept")


def skill(name, category):
    return {"name": name, "category": category, "level": 2, "related": [], "competencies": []}


def recommendation(skill_name, title, **more):
    return {
        "skill": skill_name,
        "kind": "task",
        "title": title,
        "provider": "",
        "url": None,
        "price": "",
        "free": True,
    } | more


def minutes(view) -> list[int]:
    return [w["minutes"] for w in view["weeks"]]


def test_with_nothing_saved(conn):
    assert study_view(conn, TODAY) == {
        "month_minutes": 0,
        "target_minutes": 0,
        "weeks": [{"start": monday, "minutes": 0} for monday in MONDAYS],
        "skills": [],
        "recommendations": [],
    }


@pytest.mark.parametrize(
    ("today", "last"),
    [
        (date(2026, 11, 23), "2026-11-23"),  # a Monday starts its own week
        (date(2026, 11, 29), "2026-11-23"),  # a Sunday ends the week six days after it
        (date(2026, 11, 30), "2026-11-30"),
        (date(2027, 1, 3), "2026-12-28"),  # across a new year
    ],
)
def test_the_five_weeks_end_with_the_current_one(conn, today, last):
    starts = [w["start"] for w in study_view(conn, today)["weeks"]]
    assert len(starts) == 5
    assert starts[-1] == last
    days = [date.fromisoformat(s) for s in starts]
    assert all(d.weekday() == 0 for d in days)
    assert [(b - a).days for a, b in pairwise(days)] == [7] * 4


def test_minutes_are_summed_by_week(conn, store):
    for day, amount in [
        ("2026-10-25", 600),  # the Sunday before the first week: left out
        ("2026-10-26", 15),  # first day of the first week
        ("2026-11-01", 30),  # its last day
        ("2026-11-02", 60),
        ("2026-11-23", 15),
        ("2026-11-29", 30),  # today
        ("2026-11-30", 600),  # next week: left out
    ]:
        store.log_study(day, amount)
    assert minutes(study_view(conn, TODAY)) == [45, 60, 0, 0, 45]


def test_the_month_total_is_the_calendar_month(conn, store):
    for day, amount in [
        ("2025-11-15", 600),  # the same month last year
        ("2026-10-31", 60),  # inside the five weeks, but last month
        ("2026-11-01", 15),
        ("2026-11-30", 30),  # later in this month, past this week
        ("2026-12-01", 600),
    ]:
        store.log_study(day, amount)
    assert study_view(conn, TODAY)["month_minutes"] == 45


def test_the_latest_target_wins(conn, store):
    store.set_study_target(120)
    store.set_study_target(90)
    assert study_view(conn, TODAY)["target_minutes"] == 90


def test_skills_and_open_recommendations_only(conn, store):
    accept(
        store, "2026-09", "new_skill", skill("Imaginary rigging", 3), skill("Imaginary charts", 1)
    )
    accept(
        store,
        "2026-10",
        "recommendation",
        recommendation("Imaginary rigging", "Sent one"),
        recommendation("Imaginary rigging", "Done one"),
        recommendation("Imaginary rigging", "Dismissed one"),
        recommendation(
            "Imaginary rigging",
            "Paid made-up course",
            kind="course",
            free=False,
            price="$10",
            hours=2.5,
        ),
        recommendation("Imaginary charts", "Draw a made-up chart"),
    )
    ids = {r["title"]: r["id"] for r in store.recommendations()}
    store.send_recommendation(ids["Sent one"])
    for title, status in [("Done one", "done"), ("Dismissed one", "dismissed")]:
        conn.execute("UPDATE fs_recommendations SET status = ? WHERE id = ?", (status, ids[title]))

    view = study_view(conn, TODAY)
    assert view["skills"] == [
        {"name": "Imaginary charts", "category": 1},
        {"name": "Imaginary rigging", "category": 3},
    ]
    assert view["recommendations"] == [  # oldest first
        {
            "id": ids["Paid made-up course"],
            "skill": "Imaginary rigging",
            "category": 3,
            "kind": "course",
            "title": "Paid made-up course",
            "free": False,
            "price": "$10",
            "hours": 2.5,
        },
        {
            "id": ids["Draw a made-up chart"],
            "skill": "Imaginary charts",
            "category": 1,
            "kind": "task",
            "title": "Draw a made-up chart",
            "free": True,
            "price": "",
            "hours": None,
        },
    ]
    assert view["recommendations"][0]["free"] is False


def test_the_view_reads_in_one_transaction(conn):
    outside: list[str] = []
    selects: list[str] = []

    def trace(sql: str) -> None:
        if sql.lstrip().upper().startswith("SELECT"):
            selects.append(sql)
            if not conn.in_transaction:
                outside.append(sql)

    conn.set_trace_callback(trace)
    study_view(conn, TODAY)
    assert selects
    assert outside == []
