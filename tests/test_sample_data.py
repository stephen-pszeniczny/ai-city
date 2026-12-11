"""Tests for the made-up Sample tasks (src/aicity/sample_data.py).

What matters: they only ever go into the Sample database, only once, and the
list they make has the mix a demo needs (due soon, overdue, stale, done, archived).
"""

import importlib.util
import json
import time
from collections import Counter
from contextlib import contextmanager
from dataclasses import replace
from datetime import UTC, datetime, timedelta
from decimal import Decimal
from pathlib import Path

import pytest

from aicity import config, flight_resume, sample_data
from aicity.db import DatabaseError, DbKind, db_path, open_database
from aicity.flight_reminder import log_due
from aicity.flight_resume_view import resume_view
from aicity.flight_store import FlightStore
from aicity.flight_study import study_view
from aicity.flight_web import web_graph
from aicity.jobs_settings import JobPlatform
from aicity.sample_data import (
    SAMPLE_TASKS,
    last_seeded_payday,
    reset_sample_database,
    seed,
    seed_flight,
    seed_flight_evidence,
    seed_flight_evidence_more,
    seed_flight_resume,
    seed_flight_study_recent,
    seed_jobs,
    seed_sample_database,
)
from aicity.tasks import TaskStore

NOW = datetime(2026, 11, 17, 15, 0, tzinfo=UTC)


@pytest.fixture(autouse=True)
def data_dir(tmp_path, monkeypatch):
    monkeypatch.setenv(config.DATA_DIR_ENV, str(tmp_path))
    return tmp_path


def sample_store() -> TaskStore:
    conn = open_database(db_path(DbKind.SAMPLE), DbKind.SAMPLE)
    return TaskStore(conn, stale_after_days=7, clock=lambda: NOW)


def test_seeds_every_sample_task_once():
    assert seed_sample_database(clock=lambda: NOW) is True
    assert seed_sample_database(clock=lambda: NOW) is False  # second start adds nothing
    assert len(sample_store().list_tasks("all")) == len(SAMPLE_TASKS)


def test_sample_list_has_what_a_demo_needs():
    seed_sample_database(clock=lambda: NOW)
    tasks = sample_store().list_tasks("all")
    statuses = Counter(t.status for t in tasks)
    today = NOW.astimezone().date().isoformat()
    open_tasks = [t for t in tasks if t.status == "open"]

    assert statuses["done"] >= 1 and statuses["archived"] >= 1
    assert any(t.stale for t in open_tasks)
    assert any(t.goal_date and t.goal_date < today for t in open_tasks)  # overdue
    assert any(t.reminder_at for t in open_tasks)
    assert {t.category for t in tasks} == {"work", "side_work", "personal", "city"}


def test_timestamps_are_in_the_past_and_history_is_recorded():
    seed_sample_database(clock=lambda: NOW)
    store = sample_store()
    for task in store.list_tasks("all"):
        assert task.created_at <= task.updated_at
        assert store.history(task.id)[0].kind == "created"


def test_never_writes_into_the_personal_database():
    conn = open_database(db_path(DbKind.PERSONAL), DbKind.PERSONAL)
    try:
        with pytest.raises(DatabaseError):
            seed(conn, NOW)
        assert conn.execute("SELECT count(*) FROM tasks").fetchone() == (0,)
    finally:
        conn.close()


def test_refuses_a_personal_file_put_where_the_sample_file_goes():
    # A Personal-labelled file at the Sample path is refused by the label check.
    personal = open_database(db_path(DbKind.SAMPLE).with_name("other.db"), DbKind.PERSONAL)
    personal.close()
    db_path(DbKind.SAMPLE).parent.mkdir(parents=True, exist_ok=True)
    db_path(DbKind.SAMPLE).with_name("other.db").rename(db_path(DbKind.SAMPLE))
    with pytest.raises(DatabaseError):
        seed_sample_database(clock=lambda: NOW)


def test_tasks_already_in_the_sample_database_are_kept():
    store = sample_store()
    store.create(title="A task added by hand", category="personal")
    seed_sample_database(clock=lambda: NOW)
    titles = [t.title for t in sample_store().list_tasks("all")]
    assert "A task added by hand" in titles
    assert len(titles) == len(SAMPLE_TASKS) + 1


# --- Resetting --------------------------------------------------------------------------

SCRIPT = Path(__file__).resolve().parent.parent / "scripts" / "reset_sample_data.py"
_spec = importlib.util.spec_from_file_location("reset_sample_data", SCRIPT)
reset_script = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(reset_script)


def titles() -> list[str]:
    return [t.title for t in sample_store().list_tasks("all")]


def test_reset_replaces_everything_with_fresh_sample_tasks():
    seed_sample_database(clock=lambda: NOW)
    sample_store().create(title="A task added by hand", category="personal")
    reset_sample_database(clock=lambda: NOW)
    assert sorted(titles()) == sorted(t.title for t in SAMPLE_TASKS)


def test_reset_with_no_sample_database_just_makes_one():
    assert not db_path(DbKind.SAMPLE).exists()
    reset_sample_database(clock=lambda: NOW)
    assert len(titles()) == len(SAMPLE_TASKS)


def test_reset_never_touches_the_personal_database():
    conn = open_database(db_path(DbKind.PERSONAL), DbKind.PERSONAL)
    TaskStore(conn, stale_after_days=7, clock=lambda: NOW).create(
        title="Keep me", category="personal"
    )
    conn.close()
    before = db_path(DbKind.PERSONAL).read_bytes()
    reset_sample_database(clock=lambda: NOW)
    assert db_path(DbKind.PERSONAL).read_bytes() == before


def test_reset_refuses_a_personal_file_at_the_sample_path_and_keeps_it():
    other = db_path(DbKind.SAMPLE).with_name("other.db")
    open_database(other, DbKind.PERSONAL).close()
    other.rename(db_path(DbKind.SAMPLE))
    before = db_path(DbKind.SAMPLE).read_bytes()
    with pytest.raises(DatabaseError):
        reset_sample_database(clock=lambda: NOW)
    assert db_path(DbKind.SAMPLE).read_bytes() == before


@pytest.mark.parametrize("contents", [b"", b"not a database at all"])
def test_reset_refuses_an_unlabelled_or_broken_file_and_keeps_it(contents):
    db_path(DbKind.SAMPLE).parent.mkdir(parents=True, exist_ok=True)
    db_path(DbKind.SAMPLE).write_bytes(contents)
    with pytest.raises(DatabaseError):
        reset_sample_database(clock=lambda: NOW)
    assert db_path(DbKind.SAMPLE).read_bytes() == contents


def test_reset_removes_sqlite_side_files(monkeypatch):
    seed_sample_database(clock=lambda: NOW)
    sides = [Path(f"{db_path(DbKind.SAMPLE)}{s}") for s in ("-wal", "-shm", "-journal")]
    for side in sides:
        side.write_bytes(b"old")
    # Look straight after the delete, before a new database is made (SQLite
    # would otherwise tidy some side files itself and hide a missed delete).
    monkeypatch.setattr("aicity.sample_data.seed_sample_database", lambda _clock: None)
    reset_sample_database(clock=lambda: NOW)
    assert not db_path(DbKind.SAMPLE).exists()
    assert [s.name for s in sides if s.exists()] == []


def test_script_does_nothing_unless_reset_is_typed():
    seed_sample_database(clock=lambda: NOW)
    sample_store().create(title="A task added by hand", category="personal")
    for answer in ("", "yes", "RESET", "y"):
        assert reset_script.main(ask=lambda _prompt, a=answer: a) == 1
    assert "A task added by hand" in titles()


def test_script_resets_when_reset_is_typed():
    seed_sample_database(clock=lambda: NOW)
    sample_store().create(title="A task added by hand", category="personal")
    assert reset_script.main(ask=lambda _prompt: "reset") == 0
    assert "A task added by hand" not in titles()


def test_script_reports_a_refusal_without_crashing():
    open_database(db_path(DbKind.SAMPLE).with_name("other.db"), DbKind.PERSONAL).close()
    db_path(DbKind.SAMPLE).with_name("other.db").rename(db_path(DbKind.SAMPLE))
    assert reset_script.main(ask=lambda _prompt: "reset") == 2


# --- Notifications: a demo reminder fires right after seeding ------------------------


def test_seed_sets_a_start_date_ten_minutes_back():
    from aicity.notifications import SINCE_KEY

    seed_sample_database(clock=lambda: NOW)
    conn = open_database(db_path(DbKind.SAMPLE), DbKind.SAMPLE)
    try:
        row = conn.execute("SELECT value FROM meta WHERE key = ?", (SINCE_KEY,)).fetchone()
    finally:
        conn.close()
    expected = (NOW.astimezone() - timedelta(minutes=10)).strftime("%Y-%m-%dT%H:%M")
    assert row == (expected,)


def test_first_check_after_seeding_makes_exactly_the_demo_notification():
    from aicity.notifications import NotificationStore

    seed_sample_database(clock=lambda: NOW)
    conn = open_database(db_path(DbKind.SAMPLE), DbKind.SAMPLE)
    try:
        store = NotificationStore(conn, clock=lambda: NOW)  # the Mac's own zone, like seeding
        assert store.check_reminders() == 1  # only the demo task reminder fires
        active = sorted((n.kind, n.title) for n in store.list_active())
        # The check-in notification is seeded ready-made, alongside it.
        assert active == [
            ("checkin", "Time for your Sunday check-in"),
            ("reminder", "Water the balcony plants"),
        ]
    finally:
        conn.close()


# --- Sample side work (the Vault) ------------------------------------------------------


def sample_view(now=NOW):
    from aicity.sample_data import SAMPLE_INCOME, SAMPLE_PAY_SCHEDULES
    from aicity.side_work import SideWorkStore, side_work_view

    conn = open_database(db_path(DbKind.SAMPLE), DbKind.SAMPLE)
    try:
        store = SideWorkStore(conn, clock=lambda: now)
        today = now.astimezone().date()
        return side_work_view(store, conn, SAMPLE_PAY_SCHEDULES, SAMPLE_INCOME, today)
    finally:
        conn.close()


@pytest.mark.parametrize("days_later", [0, 1, 2, 3, 4, 5, 6])
def test_sample_side_work_has_what_a_demo_needs(days_later):
    now = NOW + timedelta(days=days_later)  # any weekday gives the same mix
    seed_sample_database(clock=lambda: now)
    v = sample_view(now)
    statuses = Counter(g["status"] for g in v["groups"])
    assert {"paid", "waiting", "overdue", "no_schedule"} <= set(statuses)
    assert any((g["difference_cad_cents"] or 0) < 0 for g in v["groups"])  # one paid short
    assert len(v["bonuses"]) == 2
    assert v["summary"]["rates_pending"] is False
    assert v["summary"]["month_received_cad_cents"] > 0 or now.day < 10


def test_sample_side_work_is_seeded_once():
    seed_sample_database(clock=lambda: NOW)
    first = sample_view()
    seed_sample_database(clock=lambda: NOW)
    assert sample_view() == first


def test_an_older_sample_database_gets_side_work_too():
    conn = open_database(db_path(DbKind.SAMPLE), DbKind.SAMPLE)
    try:
        seed(conn, NOW)  # tasks only, as before the Vault existed
    finally:
        conn.close()
    seed_sample_database(clock=lambda: NOW)
    assert sample_view()["groups"]


def test_sample_side_work_uses_only_invented_names():
    seed_sample_database(clock=lambda: NOW)
    names = {g["company_name"] for g in sample_view()["groups"]}
    assert names <= {"Nimbus Labs", "Quill & Co"}


# --- Sample income (the Vault, part B) ---------------------------------------------------


def income_view_now(now=NOW):
    from aicity.income import IncomeStore
    from aicity.income_view import income_view
    from aicity.sample_data import SAMPLE_GOAL_CENTS, SAMPLE_INCOME, SAMPLE_PAY_SCHEDULES
    from aicity.side_work import SideWorkStore

    conn = open_database(db_path(DbKind.SAMPLE), DbKind.SAMPLE)
    try:
        return income_view(
            conn,
            SideWorkStore(conn, clock=lambda: now),
            IncomeStore(conn, clock=lambda: now),
            SAMPLE_GOAL_CENTS,
            SAMPLE_INCOME,
            SAMPLE_PAY_SCHEDULES,
            "Day job",
            now.astimezone().date(),
        )
    finally:
        conn.close()


@pytest.mark.parametrize("days_later", [0, 3, 9, 16])
def test_sample_income_fills_the_charts(days_later):
    now = NOW + timedelta(days=days_later)
    seed_sample_database(clock=lambda: now)
    v = income_view_now(now)
    assert len(v["months"]) == 6
    assert all(m["total_cents"] > 0 for m in v["months"][:-1])  # this month may be empty yet
    assert any(r["gross_cents"] is None for r in v["main_job_pay"])  # one stub not typed in
    assert any(r["gross_cents"] is not None for r in v["main_job_pay"])
    assert v["platforms"] and v["platforms"][0]["rate_cad_cents"]


def test_sample_paid_weeks_are_proven_by_deposits():
    seed_sample_database(clock=lambda: NOW)
    conn = open_database(db_path(DbKind.SAMPLE), DbKind.SAMPLE)
    try:
        unlinked = conn.execute(
            "SELECT count(*) FROM side_work_payments WHERE deposit_id IS NULL"
        ).fetchone()[0]
    finally:
        conn.close()
    assert unlinked == 0


def test_an_older_sample_database_gets_income_too():
    conn = open_database(db_path(DbKind.SAMPLE), DbKind.SAMPLE)
    try:
        seed(conn, NOW)  # tasks only, as before the Vault existed
    finally:
        conn.close()
    seed_sample_database(clock=lambda: NOW)
    assert income_view_now()["main_job_pay"]


def test_sample_income_is_seeded_once():
    seed_sample_database(clock=lambda: NOW)
    first = income_view_now()
    seed_sample_database(clock=lambda: NOW)
    assert income_view_now() == first


def test_the_seeded_sample_import_cannot_be_undone():
    from aicity.income import IncomeStore

    seed_sample_database(clock=lambda: NOW)
    conn = open_database(db_path(DbKind.SAMPLE), DbKind.SAMPLE)
    try:
        imports = IncomeStore(conn).imports()
    finally:
        conn.close()
    assert imports and not any(i.can_undo for i in imports)


def test_sample_has_one_unconfirmed_typed_pay():
    seed_sample_database(clock=lambda: NOW)
    today = NOW.astimezone().date()
    waiting = [r for r in income_view_now()["main_job_pay"] if not r["confirmed"]]
    assert [r["day"] for r in waiting] == [
        (last_seeded_payday(today) + timedelta(days=14)).isoformat()
    ]


# --- Sample Daily plan ----------------------------------------------------------


def sample_week(now: datetime = NOW):
    from aicity.plan import PlanStore, monday_of

    conn = open_database(db_path(DbKind.SAMPLE), DbKind.SAMPLE)
    return PlanStore(conn, clock=lambda: now).get_week(monday_of(now.astimezone().date()))


def test_sample_plan_has_made_up_blocks():
    from aicity.sample_data import SAMPLE_PLAN

    kinds = {rule.kind for rule in SAMPLE_PLAN.blocks}
    assert {"work", "gym", "commute"} <= kinds


@pytest.mark.parametrize("days_later", [0, 3, 5])  # Tuesday, Friday, Sunday
def test_sample_plan_seeds_this_week_with_two_events(days_later):
    now = NOW + timedelta(days=days_later)
    seed_sample_database(clock=lambda: now)
    week = sample_week(now)
    today = now.astimezone().date().isoformat()
    events = [b for _, blocks in week.days for b in blocks if b.kind == "event"]
    assert [e.title for e in events] == ["Book club", "Five-a-side"]
    assert all(e.day >= today for e in events)  # still editable
    assert any(b.kind == "gym" for _, blocks in week.days for b in blocks)


def test_sample_plan_is_seeded_once():
    from aicity.sample_data import seed_plan

    seed_sample_database(clock=lambda: NOW)
    conn = open_database(db_path(DbKind.SAMPLE), DbKind.SAMPLE)
    assert seed_plan(conn, NOW) is False
    week = sample_week()
    assert sum(b.kind == "event" for _, blocks in week.days for b in blocks) == 2


def test_seed_plan_refuses_the_personal_database():
    from aicity.sample_data import seed_plan

    conn = open_database(db_path(DbKind.PERSONAL), DbKind.PERSONAL)
    with pytest.raises(DatabaseError):
        seed_plan(conn, NOW)


def test_sample_has_one_checkin_notification():
    from aicity.checkin_reminder import CHECKIN_TITLE

    seed_sample_database(clock=lambda: NOW)
    seed_sample_database(clock=lambda: NOW)
    conn = open_database(db_path(DbKind.SAMPLE), DbKind.SAMPLE)
    rows = conn.execute(
        "SELECT title FROM notifications WHERE kind = 'checkin' "
        "AND dismissed_at IS NULL AND cleared_at IS NULL"
    ).fetchall()
    assert rows == [(CHECKIN_TITLE,)]


def test_sample_plan_has_usual_events():
    from aicity.sample_data import SAMPLE_PLAN

    assert [e.title for e in SAMPLE_PLAN.usual_events] == ["Book club", "Five-a-side"]


def test_sample_routines_are_made_up():
    from aicity.sample_data import SAMPLE_ROUTINES

    [routine] = SAMPLE_ROUTINES
    assert (routine.id, routine.title) == ("evening_prep", "Evening prep")
    assert 6 in routine.days  # Sunday
    assert routine.items == ("Lunch packed", "Water bottle filled", "Bag by the door")


def test_sample_grocery_list_is_seeded_once():
    from aicity.grocery import GroceryStore

    seed_sample_database(clock=lambda: NOW)
    seed_sample_database(clock=lambda: NOW)
    store = GroceryStore(open_database(db_path(DbKind.SAMPLE), DbKind.SAMPLE))
    items = store.items()
    assert len(items) == 6
    assert store.open_count() == 5
    assert [i.name for i in items if i.ticked] == ["Rice"]


def test_seed_grocery_refuses_the_personal_database():
    from aicity.sample_data import seed_grocery

    conn = open_database(db_path(DbKind.PERSONAL), DbKind.PERSONAL)
    with pytest.raises(DatabaseError):
        seed_grocery(conn, NOW)


def test_sample_jobs_seed():
    from aicity.jobs_store import JobsStore
    from aicity.sample_data import SAMPLE_JOBS

    seed_sample_database(clock=lambda: NOW)
    seed_sample_database(clock=lambda: NOW)  # twice adds nothing
    conn = open_database(db_path(DbKind.SAMPLE), DbKind.SAMPLE)
    try:
        store = JobsStore(conn, SAMPLE_JOBS, clock=lambda: NOW, usd_rate=Decimal("1.40"))
        cards = store.platforms()
        assert {c.id: c.status for c in cards} == {
            "nimbus": "active",
            "orbit": "assessment",
            "quasar": "applied",
            "comet": "not_applied",
        }
        # Weekly rule: on Tuesday only Orbit (checked Monday) is done; the other two were
        # last checked on Friday and Sunday, the week before.
        assert [c.id for c in store.due()] == ["nimbus", "quasar"]
        # Nimbus by age and resume version, Quasar by resume version only.
        assert [c.id for c in cards if c.refresh_due] == ["nimbus", "quasar"]
        statuses = sorted(p.status for p in store.projects())
        assert statuses == ["active", "applied", "ended", "found", "rejected"]
        assert any(p.currency == "CAD" for p in store.projects())
        assert conn.execute("SELECT count(*) FROM platform_checks").fetchone()[0] == 3
    finally:
        conn.close()


def test_seed_jobs_refuses_the_personal_database():
    from aicity.sample_data import seed_jobs

    conn = open_database(db_path(DbKind.PERSONAL), DbKind.PERSONAL)
    with pytest.raises(DatabaseError):
        seed_jobs(conn, NOW)


# --- Sample Flight School ---------------------------------------------------------------


def local(*parts: int) -> datetime:
    """A moment on the Mac's own clock."""
    return datetime(*parts).astimezone()


@contextmanager
def sample_conn(kind: DbKind = DbKind.SAMPLE):
    conn = open_database(db_path(kind), kind)
    try:
        yield conn
    finally:
        conn.close()


def flight_store(conn) -> FlightStore:
    return FlightStore(conn, TaskStore(conn, stale_after_days=7), clock=lambda: NOW)


def count(conn, sql: str) -> int:
    return conn.execute(f"SELECT count(*) FROM {sql}").fetchone()[0]


def flight_counts(conn) -> list[int]:
    tables = (
        "fs_months",
        "fs_proposals",
        "fs_bullets",
        "fs_examples",
        "fs_skills",
        "fs_skill_links",
        "fs_level_events",
        "fs_recommendations",
        "fs_study",
        "fs_study_target",
        "fs_progress",
    )
    return [count(conn, table) for table in tables]


def test_sample_flight_school_is_dense_enough_for_the_web():
    seed_sample_database(clock=lambda: NOW)
    with sample_conn() as conn:
        store = flight_store(conn)
        skills = store.skills()
        assert len(skills) == 27
        assert {s["category"] for s in skills} == set(range(1, 8))
        assert {s["level"] for s in skills} == {1, 2, 3, 4, 5}
        assert store.coverage() == (12, 34)
        examples = store.examples()
        assert len(examples) == 16
        assert Counter(e["status"] for e in examples) == {"ready": 12, "draft": 4}
        assert len({e["competency_id"] for e in examples}) == 16
        assert count(conn, "fs_months WHERE status = 'done'") == 6
        # The engine's own bullets only: seed_flight_evidence's extras have no proposal.
        per_month = conn.execute(
            "SELECT count(*) FROM fs_bullets WHERE proposal_id IS NOT NULL GROUP BY month"
        ).fetchall()
        assert len(per_month) == 6 and all(3 <= n <= 6 for (n,) in per_month)
        recs = store.recommendations()
        assert 6 <= len(recs) <= 10
        assert {r["kind"] for r in recs} == {"task", "course"}
        assert {r["free"] for r in recs} == {0, 1}
        assert any(r["hours"] for r in recs) and any(r["hours"] is None for r in recs)
        assert {r["status"] for r in recs} == {"open"}
        assert count(conn, "fs_proposals WHERE status <> 'accepted'") == 0
        assert store.study_target() == 0
        assert count(conn, "fs_study_target") == 0


def test_sample_flight_school_links_skills_as_declared():
    from aicity.sample_data import SAMPLE_FLIGHT_MONTHS

    seed_sample_database(clock=lambda: NOW)
    with sample_conn() as conn:
        links = conn.execute(
            "SELECT a.name, b.name FROM fs_skill_links l JOIN fs_skills a ON a.id = l.skill_id "
            "JOIN fs_skills b ON b.id = l.other_skill_id"
        ).fetchall()
        names = {s["name"] for s in flight_store(conn).skills()}
        bullet_links = conn.execute("SELECT links_json FROM fs_bullets").fetchall()
    # The engine silently skips a related skill that doesn't exist yet: none may be lost.
    declared = {
        (s.name, other) for m in SAMPLE_FLIGHT_MONTHS for s in m.skills for other in s.related
    }
    assert declared and set(links) == declared
    for (text,) in bullet_links:
        linked = json.loads(text)["skills"]
        assert linked and set(linked) <= names


@pytest.mark.parametrize(
    "now",
    [
        local(2026, 11, 17, 15, 0),
        local(2027, 1, 1, 0, 30),  # the months cross a year, on a first of the month
        local(2026, 12, 31, 23, 50),
        local(2026, 3, 1, 0, 5),  # the day after February
        local(2026, 8, 31, 8, 0),
    ],
)
def test_sample_flight_school_works_on_any_day(now):
    seed_sample_database(clock=lambda: now)
    today = now.date()
    index = today.year * 12 + today.month - 1
    expected = [f"{(index - n) // 12}-{(index - n) % 12 + 1:02d}" for n in range(6, 0, -1)]
    with sample_conn() as conn:
        rows = conn.execute("SELECT month, status, draft FROM fs_months ORDER BY month").fetchall()
        assert rows == [(month, "done", "") for month in expected]  # this month: no draft
        assert log_due(conn, today, 1) is False

        progress = conn.execute(
            "SELECT month, competencies_ready, competencies_new, level_changes_json, "
            "study_minutes, resume_label, made_at FROM fs_progress ORDER BY month"
        ).fetchall()
        assert [r[1] for r in progress] == [1, 3, 5, 7, 9, 12]
        assert [r[2] for r in progress] == [1, 2, 2, 2, 2, 3]
        grown = [[c for c in json.loads(r[3]) if c["from"] is not None] for r in progress]
        assert [len(changes) for changes in grown] == [0, 1, 1, 1, 1, 3]
        assert all(c["to"] > c["from"] for changes in grown for c in changes)
        assert len(json.loads(progress[-1][3])) == 3  # no new skills in the latest month
        assert [r[4] for r in progress] == [0, 0, 0, 0, 135, 180]
        assert {r[5] for r in progress} == {None}

        stamp = now.astimezone(UTC).strftime("%Y-%m-%dT%H:%M:%SZ")
        made = [r[6] for r in progress]
        assert made == sorted(made) and made[-1] <= stamp
        assert count(conn, f"fs_study WHERE day > '{today.isoformat()}'") == 0


@pytest.fixture
def toronto_clock():
    """Put the process on Toronto time, then back, so a UTC machine tells the two apart."""
    with pytest.MonkeyPatch.context() as patch:
        patch.setenv("TZ", "America/Toronto")
        time.tzset()
        yield
    time.tzset()  # after the context has put TZ back


def test_sample_flight_months_follow_the_macs_local_date(toronto_clock):
    now = datetime(2026, 12, 1, 3, 0, tzinfo=UTC)  # still 30 November in Toronto
    with sample_conn() as conn:
        assert seed_flight(conn, now) is True
        months = conn.execute(
            "SELECT month FROM fs_months WHERE status = 'done' ORDER BY month"
        ).fetchall()
    assert [m for (m,) in months] == [f"2026-{n:02d}" for n in range(5, 11)]


def test_sample_flight_school_is_seeded_once():
    from aicity.sample_data import FLIGHT_SEEDED_KEY

    seed_sample_database(clock=lambda: NOW)
    with sample_conn() as conn:
        assert count(conn, f"meta WHERE key = '{FLIGHT_SEEDED_KEY}'") == 1
        first = flight_counts(conn)
        assert seed_flight(conn, NOW) is False
    seed_sample_database(clock=lambda: NOW + timedelta(days=40))  # a later month adds nothing
    with sample_conn() as conn:
        assert flight_counts(conn) == first


def test_an_older_sample_database_gets_flight_school_too():
    with sample_conn() as conn:
        seed(conn, NOW)  # tasks only, as before Flight School existed
    seed_sample_database(clock=lambda: NOW)
    with sample_conn() as conn:
        assert len(flight_store(conn).skills()) == 27


def test_seeding_flight_school_touches_no_tasks_or_notifications():
    from aicity.notifications import NotificationStore

    def snapshot(conn):
        return [
            conn.execute(f"SELECT * FROM {table} ORDER BY id").fetchall()
            for table in ("tasks", "notifications")
        ]

    with sample_conn() as conn:
        seed(conn, NOW)
        assert NotificationStore(conn, clock=lambda: NOW).check_reminders() == 1
        before = snapshot(conn)
        assert all(before)
        assert seed_flight(conn, NOW) is True
        assert snapshot(conn) == before


@pytest.mark.parametrize("what", ["month", "skill"])
def test_flight_data_already_in_sample_is_left_alone(what):
    # Someone has used Flight School in Sample mode: starting the app must still work.
    with sample_conn() as conn:
        if what == "month":
            flight_store(conn).save_draft("2026-10", "A practice note")
        else:
            conn.execute(
                "INSERT INTO fs_skills (name, category, level, created_at) "
                "VALUES ('Python', 1, 2, '2026-11-01T00:00:00Z')"
            )
        before = flight_counts(conn)
    seed_sample_database(clock=lambda: NOW)
    with sample_conn() as conn:
        assert flight_counts(conn) == before


def test_a_failed_flight_seed_saves_nothing(monkeypatch):
    real = FlightStore.set_example_status
    calls = []

    def fail_late(self, example_id, status):
        calls.append(example_id)
        if len(calls) == 8:
            raise RuntimeError("stopped half way")
        real(self, example_id, status)

    monkeypatch.setattr(FlightStore, "set_example_status", fail_late)
    with sample_conn() as conn:
        with pytest.raises(RuntimeError):
            seed_flight(conn, NOW)
        assert flight_counts(conn) == [0] * 11
        monkeypatch.undo()
        assert seed_flight(conn, NOW) is True


def test_seed_flight_refuses_the_personal_database():
    with sample_conn(DbKind.PERSONAL) as conn:
        with pytest.raises(DatabaseError):
            seed_flight(conn, NOW)
        assert flight_counts(conn) == [0] * 11


def test_sample_flight_school_uses_only_invented_text():
    from aicity.sample_data import SAMPLE_FLIGHT_MONTHS

    seed_sample_database(clock=lambda: NOW)
    months = SAMPLE_FLIGHT_MONTHS
    with sample_conn() as conn:
        store = flight_store(conn)
        assert {s["name"] for s in store.skills()} == {s.name for m in months for s in m.skills}
        # The engine's own bullets only: the extras (no proposal) have their own test.
        engine = "SELECT text FROM fs_bullets WHERE proposal_id IS NOT NULL"
        bullets = {r[0] for r in conn.execute(engine)}
        assert bullets == {b.text for m in months for b in m.bullets}
        saved = {(e["situation"], e["action"], e["outcome"]) for e in store.examples()}
        assert saved == {(e.situation, e.action, e.outcome) for m in months for e in m.examples}
        recs = store.recommendations()
        assert {(r["title"], r["provider"]) for r in recs} == {
            (r.title, r.provider) for m in months for r in m.recommendations
        }
        assert {r["provider"] for r in recs} <= {"", "Sample Night School", "Sample Study Shelf"}
        assert all(r["url"] is None or r["url"].startswith("https://example.com/") for r in recs)
        evidence = {r[0] for r in conn.execute("SELECT evidence FROM fs_level_events")} - {""}
        assert evidence == {c.evidence for m in months for c in m.changes}


# --- The extra evidence behind the skills web ---------------------------------------------

EXTRAS = "fs_bullets WHERE proposal_id IS NULL"


def extra_bullets(conn) -> list[tuple]:
    return conn.execute(f"SELECT month, text, links_json FROM {EXTRAS} ORDER BY id").fetchall()


def test_sample_web_is_dense():
    seed_sample_database(clock=lambda: NOW)
    with sample_conn() as conn:
        g = web_graph(conn)
        bullets = conn.execute("SELECT month, links_json FROM fs_bullets").fetchall()
    evidence = [n for n in g["nodes"] if n["kind"] == "evidence"]
    assert len(evidence) >= 150
    assert all(n["evidence"] >= 2 for n in g["nodes"] if n["kind"] == "skill")
    assert sum(n["fresh"] for n in evidence) >= 10
    assert 190 <= len(bullets) <= 215  # the engine's, plus two made-up batches
    # Counted from the bullets alone: examples and recommendations don't make up a skill's two.
    named = [json.loads(links)["skills"] for _, links in bullets]
    assert all(1 <= len(set(skills)) == len(skills) <= 3 for skills in named)
    per_skill = Counter(skill for skills in named for skill in skills)
    assert sum(per_skill.values()) >= 130
    assert len(per_skill) == 27 and min(per_skill.values()) >= 2
    assert Counter(month for month, _ in bullets)[g["latest_month"]] >= 10
    assert sum(e["evidence"] == "bullet" for e in evidence) == sum(per_skill.values())


def test_extra_bullets_only_name_skills_and_competencies_that_exist_by_then():
    from aicity.competencies import COMPETENCIES
    from aicity.sample_data import SAMPLE_FLIGHT_MONTHS

    seed_sample_database(clock=lambda: NOW)
    with sample_conn() as conn:
        months = [m for (m,) in conn.execute("SELECT month FROM fs_months ORDER BY month")]
        extras = extra_bullets(conn)
    first = {s.name: i for i, m in enumerate(SAMPLE_FLIGHT_MONTHS) for s in m.skills}
    assert extras
    for month, _, links_json in extras:
        links = json.loads(links_json)
        assert all(first[name] <= months.index(month) for name in links["skills"])
        assert set(links["competencies"]) <= {c.id for c in COMPETENCIES}


def test_an_older_sample_database_gets_the_extra_evidence_once():
    from aicity.sample_data import FLIGHT_EVIDENCE_SEEDED_KEY

    with sample_conn() as conn:
        seed(conn, NOW)
        assert seed_flight(conn, NOW) is True  # Flight School as before the extras
        assert count(conn, EXTRAS) == 0
        months = conn.execute("SELECT * FROM fs_months ORDER BY month").fetchall()
        before = flight_counts(conn)
    later = NOW + timedelta(days=70)  # the extras go in the months already there
    seed_sample_database(clock=lambda: later)
    with sample_conn() as conn:
        extras = extra_bullets(conn)
        assert extras
        assert {m for m, _, _ in extras} == {m[0] for m in months}
        assert conn.execute("SELECT * FROM fs_months ORDER BY month").fetchall() == months
        after = flight_counts(conn)
        # Only fs_bullets (third) and the recent study (ninth) change.
        grown = [*before[:2], before[2] + len(extras), *before[3:]]
        grown[8] += recent_study_count(later)
        assert after == grown
        assert count(conn, f"meta WHERE key = '{FLIGHT_EVIDENCE_SEEDED_KEY}'") == 1
        assert seed_flight_evidence(conn, later) is False
        assert seed_flight_evidence_more(conn, later) is False
    seed_sample_database(clock=lambda: later)
    with sample_conn() as conn:
        assert flight_counts(conn) == after


def test_no_extra_evidence_without_the_made_up_months():
    with sample_conn() as conn:
        flight_store(conn).save_draft("2026-10", "A practice note")
        before = flight_counts(conn)
        assert seed_flight_evidence(conn, NOW) is False
        assert flight_counts(conn) == before


def test_seed_flight_evidence_refuses_the_personal_database():
    with sample_conn(DbKind.PERSONAL) as conn:
        with pytest.raises(DatabaseError):
            seed_flight_evidence(conn, NOW)
        assert flight_counts(conn) == [0] * 11


def test_extra_bullets_use_only_invented_text():
    from aicity.sample_data import (
        SAMPLE_FLIGHT_EXTRA_BULLETS,
        SAMPLE_FLIGHT_MONTHS,
        SAMPLE_FLIGHT_MORE_BULLETS,
    )

    seed_sample_database(clock=lambda: NOW)
    with sample_conn() as conn:
        saved = [text for _, text, _ in extra_bullets(conn)]
    batches = (*SAMPLE_FLIGHT_EXTRA_BULLETS, *SAMPLE_FLIGHT_MORE_BULLETS)
    listed = [b.text for month in batches for b in month]
    assert listed and sorted(saved) == sorted(listed)
    originals = {b.text for m in SAMPLE_FLIGHT_MONTHS for b in m.bullets}
    assert len(set(listed)) == len(listed) and not set(listed) & originals
    assert all(1 <= len(text) <= 300 for text in listed)


def test_sample_web_has_the_mockups_detail():
    seed_sample_database(clock=lambda: NOW)
    with sample_conn() as conn:
        g = web_graph(conn)
    evidence = [n for n in g["nodes"] if n["kind"] == "evidence"]
    assert 330 <= len(evidence) <= 380  # the approved mockup's density
    assert sum(n["fresh"] for n in evidence) >= 10
    skills = [n for n in g["nodes"] if n["kind"] == "skill"]
    assert all(n["evidence"] >= 3 + 3 * n["level"] for n in skills)
    # Higher levels carry more: the level 5 skill has more than any level 1 skill.
    assert max(n["evidence"] for n in skills if n["level"] == 1) < max(
        n["evidence"] for n in skills if n["level"] == 5
    )


def test_an_older_sample_database_gets_the_second_batch_once():
    from aicity.sample_data import FLIGHT_EVIDENCE_MORE_KEY, SAMPLE_FLIGHT_MORE_BULLETS

    with sample_conn() as conn:
        seed(conn, NOW)
        seed_flight(conn, NOW)
        assert seed_flight_evidence(conn, NOW) is True  # as after PR 2
        before = flight_counts(conn)
    later = NOW + timedelta(days=40)
    seed_sample_database(clock=lambda: later)
    added = sum(len(month) for month in SAMPLE_FLIGHT_MORE_BULLETS)
    with sample_conn() as conn:
        after = flight_counts(conn)
        grown = [*before[:2], before[2] + added, *before[3:]]
        grown[8] += recent_study_count(later)
        assert after == grown
        assert count(conn, f"meta WHERE key = '{FLIGHT_EVIDENCE_MORE_KEY}'") == 1
        assert seed_flight_evidence_more(conn, later) is False
    seed_sample_database(clock=lambda: later)
    with sample_conn() as conn:
        assert flight_counts(conn) == after


def test_no_second_batch_before_the_first():
    with sample_conn() as conn:
        seed(conn, NOW)
        seed_flight(conn, NOW)
        before = flight_counts(conn)
        assert seed_flight_evidence_more(conn, NOW) is False
        assert flight_counts(conn) == before


def test_seed_flight_evidence_more_refuses_the_personal_database():
    with sample_conn(DbKind.PERSONAL) as conn:
        with pytest.raises(DatabaseError):
            seed_flight_evidence_more(conn, NOW)
        assert flight_counts(conn) == [0] * 11


# --- Sample resume ----------------------------------------------------------------------

TO_UPDATE = ["Nimbus Experts", "Quasar Tasks"]


def jobs_store(conn):
    from aicity.jobs_store import JobsStore
    from aicity.sample_data import SAMPLE_JOBS

    return JobsStore(conn, SAMPLE_JOBS, clock=lambda: NOW)


def sample_resume_view(conn) -> dict:
    return resume_view(conn, jobs_store(conn).label_out_of_date())


def resume_rows(conn) -> list:
    tables = (
        "fs_resume_sections",
        "fs_resume_items",
        "fs_resume_versions",
        "platform_profiles",
        "platform_profile_refreshes",
    )
    return [conn.execute(f"SELECT * FROM {t} ORDER BY 1").fetchall() for t in tables]


def test_the_sample_resume_has_three_versions_and_two_platforms_to_update():
    seed_sample_database(clock=lambda: NOW)
    with sample_conn() as conn:
        view = sample_resume_view(conn)
        assert (view["label"], view["versions"]) == ("v3 Oct 2026", 3)
        assert view["platforms_to_update"] == TO_UPDATE
        assert [s["title"] for s in view["sections"]] == [
            "Name and contact",
            "Experience",
            "Skills",
            "Education",
            "Certifications",
        ]
        assert sorted({c["change"] for c in view["changed"]}) == ["add", "remove", "replace"]
        assert sum(s["added"] for s in view["sections"]) >= 1
        labels = [r[0] for r in conn.execute("SELECT label FROM fs_resume_versions ORDER BY id")]
        assert labels == ["v1 Aug 2026", "v2 Sep 2026", "v3 Oct 2026"]
        header = flight_resume.resume_sections(conn)[0]
        assert header["header"] and header["title"] == "Sample Person"
        assert any("sample@example.com" in i["text"] for i in header["items"])
        assert "Sample Person" not in json.dumps(view)
        assert "sample@example.com" not in json.dumps(view)


def test_the_sample_resume_is_seeded_once():
    seed_sample_database(clock=lambda: NOW)
    with sample_conn() as conn:
        first = resume_rows(conn)
        assert seed_flight_resume(conn, NOW) is False
    seed_sample_database(clock=lambda: NOW + timedelta(days=40))
    with sample_conn() as conn:
        assert resume_rows(conn) == first


def test_seed_flight_resume_refuses_the_personal_database():
    with sample_conn(DbKind.PERSONAL) as conn:
        with pytest.raises(DatabaseError):
            seed_flight_resume(conn, NOW)
        assert resume_rows(conn) == [[]] * 5


def test_an_older_sample_database_gets_the_resume_once():
    with sample_conn() as conn:
        seed(conn, NOW)
        seed_jobs(conn, NOW)
        seed_flight(conn, NOW)
        # Someone moved the fourth platform on while trying Sample mode.
        jobs_store(conn).set_status("comet", "applied")
        refreshes = count(conn, "platform_profile_refreshes")
    seed_sample_database(clock=lambda: NOW)
    with sample_conn() as conn:
        view = sample_resume_view(conn)
        assert view["versions"] == 3
        assert view["platforms_to_update"] == TO_UPDATE
        # Only the labels moved: no profile counts as refreshed, so no XP.
        assert count(conn, "platform_profile_refreshes") == refreshes


def test_a_resume_already_in_sample_is_left_alone():
    with sample_conn() as conn:
        flight_resume.confirm_import(
            conn, [flight_resume.Section("Practice", ["A practice line"])], now=NOW
        )
        before = resume_rows(conn)
    seed_sample_database(clock=lambda: NOW)
    with sample_conn() as conn:
        assert resume_rows(conn)[:3] == before[:3]


def test_a_failed_resume_seed_saves_nothing(monkeypatch):
    from aicity.jobs_store import JobsStore

    with sample_conn() as conn:
        seed_jobs(conn, NOW)
        before = resume_rows(conn)

        def fail(self, platform_id, **fields):
            raise RuntimeError("stopped half way")

        monkeypatch.setattr(JobsStore, "set_profile", fail)
        with pytest.raises(RuntimeError):
            seed_flight_resume(conn, NOW)
        assert resume_rows(conn) == before
        monkeypatch.undo()
        assert seed_flight_resume(conn, NOW) is True


def test_a_sample_platform_the_resume_seeder_doesnt_know_sorts_last(monkeypatch):
    extra = JobPlatform("vega", "Vega Desk", "https://example.com/vega", "active")
    settings = replace(
        sample_data.SAMPLE_JOBS, platforms=(extra, *sample_data.SAMPLE_JOBS.platforms)
    )
    monkeypatch.setattr(sample_data, "SAMPLE_JOBS", settings)
    with sample_conn() as conn:
        seed_jobs(conn, NOW)
        assert seed_flight_resume(conn, NOW) is True
        assert sample_resume_view(conn)["platforms_to_update"] == TO_UPDATE


# --- Sample recent study ----------------------------------------------------------------


def recent_study_count(now: datetime) -> int:
    """This week's entries (two on Tuesday, three later, one on Monday) and four before."""
    return min(now.astimezone().weekday(), 2) + 1 + 4


@pytest.mark.parametrize(
    "now",
    [
        local(2026, 11, 30, 0, 5),  # a Monday
        local(2026, 11, 29, 23, 50),  # a Sunday
        local(2027, 2, 1, 9, 0),  # a first of the month that is a Monday
        local(2027, 1, 1, 0, 30),  # the earlier weeks are in last year
        local(2026, 12, 8, 12, 0),  # a Tuesday whose earlier weeks reach last month
        local(2027, 3, 31, 12, 0),  # late in a month
    ],
)
def test_sample_study_screen_has_recent_minutes_on_any_day(now):
    seed_sample_database(clock=lambda: now)
    today = now.date()
    with sample_conn() as conn:
        view = study_view(conn, today)
        assert all(week["minutes"] > 0 for week in view["weeks"][-3:])
        assert view["month_minutes"] > 0
        assert count(conn, f"fs_study WHERE day > '{today.isoformat()}'") == 0
        assert count(conn, "fs_study WHERE skill_id IS NULL") == 0
        # The six made-up months' six entries, then the recent ones.
        assert count(conn, "fs_study") == 6 + recent_study_count(now)


def test_sample_recent_study_follows_the_macs_local_date(toronto_clock):
    now = datetime(2026, 12, 1, 3, 0, tzinfo=UTC)  # still Monday 30 November in Toronto
    with sample_conn() as conn:
        seed_flight(conn, now)
        assert seed_flight_study_recent(conn, now) is True
        assert count(conn, "fs_study WHERE day > '2026-11-30'") == 0
        assert count(conn, "fs_study WHERE day = '2026-11-30'") == 1


def test_sample_recent_study_is_seeded_once():
    seed_sample_database(clock=lambda: NOW)
    with sample_conn() as conn:
        first = flight_counts(conn)
        assert seed_flight_study_recent(conn, NOW) is False
    seed_sample_database(clock=lambda: NOW + timedelta(days=40))
    with sample_conn() as conn:
        assert flight_counts(conn) == first


def test_no_recent_study_without_the_made_up_months():
    with sample_conn() as conn:
        flight_store(conn).save_draft("2026-10", "A practice note")
        before = flight_counts(conn)
        assert seed_flight_study_recent(conn, NOW) is False
        assert flight_counts(conn) == before


def test_seed_flight_study_recent_refuses_the_personal_database():
    with sample_conn(DbKind.PERSONAL) as conn:
        meta = conn.execute("SELECT * FROM meta ORDER BY key").fetchall()
        with pytest.raises(DatabaseError):
            seed_flight_study_recent(conn, NOW)
        assert flight_counts(conn) == [0] * 11
        assert conn.execute("SELECT * FROM meta ORDER BY key").fetchall() == meta
