"""The Flight School Archive: finished months, their chips and bullets.

Every log, skill and example here is made up.
"""

from datetime import UTC, datetime, timedelta

import pytest

from aicity.db import DbKind, open_database
from aicity.flight_archive import archive_month, archive_view
from aicity.flight_resume import Section, confirm_import
from aicity.flight_store import FlightError, FlightNotFound, FlightStore
from aicity.flight_web import overview, web_graph
from aicity.tasks import TaskStore

NOW = datetime(2026, 12, 2, 15, 0, tzinfo=UTC)


@pytest.fixture
def conn(tmp_path):
    c = open_database(tmp_path / "sample.db", DbKind.SAMPLE)
    yield c
    c.close()


@pytest.fixture
def now():
    """The clock's time; a test moves it with now[0] += ..."""
    return [NOW]


@pytest.fixture
def store(conn, now):
    tasks = TaskStore(conn, stale_after_days=7, clock=lambda: now[0])
    return FlightStore(conn, tasks, clock=lambda: now[0])


def item(proposal_kind, /, **payload):
    return {"kind": proposal_kind, "payload": payload}


def skill(name, level=2):
    return item("new_skill", name=name, category=1, level=level, related=[], competencies=[])


def bullet(text="Tidied an imaginary workshop"):
    return item("bullet", text=text, skills=[], competencies=[])


def example(competency="2.2"):
    return item("example", competency=competency, situation="S", action="A", outcome="O")


def level(name, to):
    return item("level_change", skill=name, to=to, evidence="")


def accept(store, *items, month="2026-11"):
    """Propose a batch and accept each in order; the last decision closes the month."""
    for pid in store.add_proposals(month, list(items)):
        store.decide(pid, "accept")


def test_an_empty_database_has_no_months(conn):
    assert archive_view(conn) == {"months": [], "latest": None}


def test_two_finished_months_have_their_own_counts_oldest_first(store, conn, now):
    store.log_study("2026-09-04", 90)
    accept(store, example("1.1"), bullet(), bullet(), month="2026-09")
    [first] = store.examples()
    store.set_example_status(first["id"], "ready")
    now[0] += timedelta(days=30)
    store.log_study("2026-10-04", 30)
    accept(store, example("1.2"), example("1.3"), bullet(), month="2026-10")
    empty = {"levels_up": 0, "new_skills": 0, "resume_label": None}
    assert archive_view(conn) == {
        "months": [
            # Marked ready after September closed, so October's check counts it as new.
            {"month": "2026-09", "ready": 0, "new": 0, "bullets": 2, "examples": 1}
            | {"study_minutes": 90}
            | empty,
            {"month": "2026-10", "ready": 1, "new": 1, "bullets": 1, "examples": 2}
            | {"study_minutes": 30}
            | empty,
        ],
        "latest": "2026-10",
    }


def test_the_resume_label_is_the_months_own(store, conn):
    confirm_import(conn, [Section("Skills", ["Made-up skill"])], now=NOW)
    accept(store, bullet(), month="2026-09")
    change = item("resume_change", section="Skills", action="add", item=None, text="Made up too")
    accept(store, change, month="2026-10")
    unchanged, changed = archive_view(conn)["months"]
    [saved] = conn.execute(
        "SELECT resume_label FROM fs_progress WHERE month = '2026-10'"
    ).fetchone()
    assert unchanged["resume_label"] is None
    assert saved is not None and changed["resume_label"] == saved


def test_levels_up_adds_the_rises_and_new_skills_are_counted_apart(store, conn):
    accept(store, skill("Alpha", 2), month="2026-09")
    accept(store, level("Alpha", 4), skill("Fresh", 5), month="2026-10")
    months = archive_view(conn)["months"]
    assert (months[1]["levels_up"], months[1]["new_skills"]) == (2, 1)
    # Every month is finished, so the Overview's year total is the Archive's added up.
    year = overview(conn, NOW.date(), 1)["levels_this_year"]
    assert year == sum(m["levels_up"] for m in months) == 2


def test_a_lowered_level_counts_nothing(store, conn):
    accept(store, skill("Faller", 4), month="2026-09")
    accept(store, level("Faller", 2), month="2026-10")
    month = archive_view(conn)["months"][1]
    assert (month["levels_up"], month["new_skills"]) == (0, 0)


def test_a_month_still_in_review_is_not_in_the_archive(store, conn):
    store.save_draft("2026-08", "Made-up notes.")
    first, _second = store.add_proposals("2026-10", [bullet(), bullet()])
    store.decide(first, "accept")
    assert store.month_status("2026-10")["status"] == "proposed"
    assert archive_view(conn) == {"months": [], "latest": None}
    for month in ("2026-08", "2026-10", "2026-11"):
        with pytest.raises(FlightNotFound, match="isn't finished"):
            archive_month(conn, month)


def test_latest_is_the_month_finished_last_not_the_highest(store, conn, now):
    accept(store, bullet(), month="2026-10")
    now[0] += timedelta(days=1)
    accept(store, bullet(), month="2026-09")
    view = archive_view(conn)
    assert [m["month"] for m in view["months"]] == ["2026-09", "2026-10"]
    assert view["latest"] == "2026-09"


def test_a_same_second_tie_gives_the_archive_overview_and_web_one_latest_month(store, conn):
    accept(store, bullet(), month="2026-10")
    accept(store, bullet(), month="2026-09")  # the same second, saved second
    latest = archive_view(conn)["latest"]
    assert latest == overview(conn, NOW.date(), 1)["last_month"]
    assert latest == web_graph(conn)["latest_month"] == "2026-09"


def test_a_month_has_its_chips_and_its_bullets_oldest_first(store, conn, now):
    accept(store, bullet("Zebra first"), bullet("Apple second"), month="2026-10")
    now[0] += timedelta(days=1)
    accept(store, bullet("Another month"), month="2026-09")
    chips = archive_view(conn)["months"][1]
    assert chips["bullets"] == 2
    assert archive_month(conn, "2026-10") == chips | {
        "bullet_texts": ["Zebra first", "Apple second"]
    }


@pytest.mark.parametrize("bad", ["2026-13", "2026-1", "october", "2026-10-01", ""])
def test_a_badly_formed_month_is_refused(conn, bad):
    with pytest.raises(FlightError, match="A month must look like") as refused:
        archive_month(conn, bad)
    assert not isinstance(refused.value, FlightNotFound)


def test_reading_the_archive_leaves_no_transaction_open(store, conn):
    accept(store, bullet(), month="2026-10")
    archive_view(conn)
    assert not conn.in_transaction
    archive_month(conn, "2026-10")
    assert not conn.in_transaction
    with pytest.raises(FlightNotFound):
        archive_month(conn, "2026-01")
    assert not conn.in_transaction
