"""Made-up to-do tasks for Sample mode, so screenshots and demos look lived-in.

Everything here is invented. No real tasks, names or details, ever.

seed_sample_database() fills the Sample database once (a meta row,
sample_seeded, remembers it's done) and only ever opens the file labelled
'sample': open_database refuses a Personal file, so real data can't be touched.
Dates are set relative to today, so the list always has something due soon,
something overdue, something stale, some done and one archived.

It runs when the app starts (scripts/run_app.py), not on each request, so a
fresh database in tests stays empty.
"""

import hashlib
import json
import sqlite3
from collections.abc import Callable
from dataclasses import asdict, dataclass
from datetime import UTC, date, datetime, time, timedelta
from decimal import Decimal
from pathlib import Path

from aicity.checkin_reminder import CHECKIN_TITLE
from aicity.db import DatabaseError, DbKind, db_path, open_database, with_transaction
from aicity.flight_proposals import validate_proposals
from aicity.flight_resume import (
    Section,
    apply_resume_change,
    bump_version,
    confirm_import,
    resume_imported,
    resume_sections,
)
from aicity.flight_store import FlightStore
from aicity.fx import rate_on
from aicity.grocery import GroceryStore
from aicity.income import IncomeStore
from aicity.jobs_settings import DEFAULT_CHECK_DAYS, JobPlatform, JobsSettings
from aicity.notifications import SINCE_KEY
from aicity.plan import PlanStore, monday_of
from aicity.settings import (
    BUILDING_IDS,
    BlockRule,
    IncomeSettings,
    MainJob,
    PaySchedule,
    PlanSettings,
    Routine,
    UsualEvent,
)
from aicity.side_work import SideWorkStore
from aicity.side_work_math import expected_cents, pay_period, rate_text, to_cad_cents
from aicity.tasks import TaskStore, utc_now
from aicity.xp import BuildingXp, XpStore, backfill_routine_finishes, belt_view, building_view

SEEDED_KEY = "sample_seeded"

# Sample mode's own side-work settings, so demos never show the private settings.
SAMPLE_PAY_SCHEDULES: dict[str, PaySchedule] = {
    "sample_a": PaySchedule("sample_a", "Nimbus Labs", 5, (5, 6), (3, 4), "NIMBUS LABS"),
}
SAMPLE_MAIN_JOB = MainJob(name="Day job", deposit_match="DAY JOB PAY")
SAMPLE_GOAL_CENTS = 650000
_WEEKDAYS = (0, 1, 2, 3, 4)
# Sample mode's Daily plan fixed blocks: made-up times, never the private settings.
SAMPLE_PLAN = PlanSettings(
    blocks=(
        BlockRule("Commute", "commute", (0, 1), time(8, 15), time(8, 45)),
        BlockRule("Work", "work", _WEEKDAYS, time(9), time(12)),
        BlockRule("Gym", "gym", _WEEKDAYS, time(12), time(13)),
        BlockRule("Work", "work", _WEEKDAYS, time(13), time(17)),
        BlockRule("Commute", "commute", (0, 1), time(17), time(17, 30)),
    ),
    # One-tap chips at the Sunday check-in: invented, like everything here.
    usual_events=(
        UsualEvent("Book club", "event", None, time(19), time(20, 30)),
        UsualEvent("Five-a-side", "event", 4, time(20), time(21)),
    ),
)

# Sample mode's routines: invented items, never the private settings.
SAMPLE_ROUTINES: tuple[Routine, ...] = (
    Routine(
        id="evening_prep",
        title="Evening prep",
        days=(6, 0, 1, 2, 3),
        shows_from=time(19),
        remind_at=time(21, 30),
        items=("Lunch packed", "Water bottle filled", "Bag by the door"),
    ),
)

SAMPLE_INCOME = IncomeSettings(
    tax_set_aside_percent=Decimal(20), tax_set_aside_is_placeholder=True, statement_due_day=8
)

# Made-up XP added to each earning building in Sample mode only (never stored), so
# screenshots show a belt part-way up: with the seeded records, about Mission Control
# level 34, the Vault 27, Opportunity Office 22 and Flight School 44 (its made-up
# records already put it well up, so its head start is small).
SAMPLE_XP_HEAD_START: dict[str, int] = {"planner": 4500, "finance": 60, "jobs": 270, "career": 25}

# Sample mode's Opportunity Office settings: made-up platforms, never the private
# settings. Nothing is ever fetched from them.
SAMPLE_JOBS = JobsSettings(
    pay_floor_usd=Decimal(30),
    pay_preferred_usd=Decimal(40),
    master_resume_label="v2 Sample",
    check_days=dict(DEFAULT_CHECK_DAYS),
    platforms=(
        JobPlatform("nimbus", "Nimbus Experts", "https://example.com/nimbus", "active"),
        JobPlatform("orbit", "Orbit Raters", "https://example.com/orbit", "assessment"),
        JobPlatform("quasar", "Quasar Tasks", "https://example.com/quasar", "applied"),
        JobPlatform("comet", "Comet Labs", "https://example.com/comet", "not_applied"),
    ),
)


@dataclass(frozen=True)
class SampleTask:
    title: str
    category: str  # work, side_work, personal, city
    created_days_ago: int
    goal_in_days: int | None = None  # negative = overdue
    notes: str = ""
    reminder_in_days: int | None = None  # reminder at 9:00 that day
    reminder_minutes_ago: int | None = None  # reminder this many minutes before seeding
    finished_days_ago: int | None = None  # set with status
    status: str = "open"  # open, done, archived


SAMPLE_TASKS: tuple[SampleTask, ...] = (
    SampleTask("Prepare weekly status update", "work", 3, goal_in_days=2),
    SampleTask(
        "Review onboarding checklist",
        "work",
        20,
        notes="Untouched for a while, so it shows as stale.",
    ),
    SampleTask(
        "Log this week's side-work hours", "side_work", 2, goal_in_days=1, reminder_in_days=1
    ),
    SampleTask("Update rate card for contract work", "side_work", 5, goal_in_days=6),
    SampleTask("Return borrowed camera tripod", "personal", 9, goal_in_days=-2),
    SampleTask("Book dentist appointment", "personal", 4, goal_in_days=3),
    SampleTask("Renew library card", "personal", 1, goal_in_days=9),
    SampleTask("Plan a weekend hike", "personal", 2, notes="Pick a trail and check the weather."),
    # Its reminder is just before seeding, so a demo shows the shuttle right after a reset.
    SampleTask("Water the balcony plants", "personal", 1, reminder_minutes_ago=2),
    SampleTask(
        "Buy a birthday card",
        "personal",
        6,
        goal_in_days=-1,
        status="done",
        finished_days_ago=1,
    ),
    SampleTask("Sketch the Training Bay landmark", "city", 3, goal_in_days=12),
    SampleTask("List the README screenshots", "city", 1),
    SampleTask("Try warmer night-mode colours", "city", 8, status="archived", finished_days_ago=4),
)


class _StepClock:
    """A clock the seeder moves around, so tasks get believable past timestamps."""

    def __init__(self, now: datetime) -> None:
        self.now = now

    def __call__(self) -> datetime:
        return self.now


def seed_sample_database(clock: Callable[[], datetime] = utc_now) -> bool:
    """Fill the Sample database with SAMPLE_TASKS once. True if it seeded now."""
    conn = open_database(db_path(DbKind.SAMPLE), DbKind.SAMPLE)
    try:
        now = clock()
        seeded = seed(conn, now)
        # Its own once-only check, so a Sample database made before the Vault gets it too.
        seed_side_work(conn, now)
        seed_income(conn, now)
        seed_plan(conn, now)
        seed_checkin_notification(conn, now)
        seed_grocery(conn, now)
        seed_jobs(conn, now)
        seed_flight(conn, now)
        seed_flight_evidence(conn, now)
        seed_flight_evidence_more(conn, now)
        seed_flight_resume(conn, now)  # after seed_jobs: it sets those profiles' labels
        seed_flight_study_recent(conn, now)  # before the XP seeders, so they count it
        seed_xp(conn, now)  # after the data: it marks the levels all of it adds up to
        seed_xp_career(conn, now)  # after seed_xp: for a database seeded before it
        return seeded
    finally:
        conn.close()


def reset_sample_database(clock: Callable[[], datetime] = utc_now) -> None:
    """Delete the Sample database and make it again with fresh made-up tasks.

    Before deleting, the file's own label is read (read-only) and must say
    'sample'. A file labelled anything else, or with no label, is refused and
    left exactly as it was. The Personal database is never opened.
    """
    path = db_path(DbKind.SAMPLE)
    if path == db_path(DbKind.PERSONAL):  # can't happen; checked anyway
        raise DatabaseError("The Sample and Personal paths are the same. Refusing to reset.")
    if path.exists():
        if _read_label(path) != DbKind.SAMPLE.value:
            raise DatabaseError("That file isn't labelled Sample. Nothing was deleted.")
        # SQLite's side files go too, or the old data could come back.
        for suffix in ("", "-wal", "-shm", "-journal"):
            Path(f"{path}{suffix}").unlink(missing_ok=True)
    seed_sample_database(clock)


def _read_label(path: Path) -> str | None:
    """The db_kind label of a database file, read without changing it. None if unreadable."""
    try:
        # immutable=1: read the file alone, ignoring leftover side files (-wal,
        # -journal) that would otherwise stop a read-only open. The label is
        # written once when the file is made, so side files can't change it.
        conn = sqlite3.connect(f"{path.as_uri()}?mode=ro&immutable=1", uri=True)
    except sqlite3.Error:
        return None
    try:
        row = conn.execute("SELECT value FROM meta WHERE key = 'db_kind'").fetchone()
    except sqlite3.Error:
        return None
    finally:
        conn.close()
    return None if row is None else row[0]


def seed(conn: sqlite3.Connection, now: datetime) -> bool:
    """Add the sample tasks to this connection, once. Refuses anything not labelled Sample."""
    label = conn.execute("SELECT value FROM meta WHERE key = 'db_kind'").fetchone()
    if label is None or label[0] != DbKind.SAMPLE.value:
        raise DatabaseError("Sample tasks only go into the Sample database.")
    if _already_seeded(conn):
        return False
    today = now.astimezone().date()  # goal dates and reminders are local Mac days
    step = _StepClock(now)
    # stale_after_days only affects reading, not what's written.
    store = TaskStore(conn, stale_after_days=7, clock=step)

    for t in SAMPLE_TASKS:
        step.now = now - timedelta(days=t.created_days_ago)
        goal = None if t.goal_in_days is None else (today + timedelta(t.goal_in_days)).isoformat()
        if t.reminder_minutes_ago is not None:
            reminder = _local_minute(now - timedelta(minutes=t.reminder_minutes_ago))
        elif t.reminder_in_days is not None:
            reminder = f"{(today + timedelta(t.reminder_in_days)).isoformat()}T09:00"
        else:
            reminder = None
        task = store.create(
            title=t.title, category=t.category, notes=t.notes, goal_date=goal, reminder_at=reminder
        )
        if t.status != "open":
            step.now = now - timedelta(days=t.finished_days_ago or 0)
            (store.complete if t.status == "done" else store.archive)(task.id)

    def mark_seeded() -> None:
        conn.execute("INSERT INTO meta (key, value) VALUES (?, '1')", (SEEDED_KEY,))
        # Notifications start 10 minutes back, so the demo reminder above fires on the
        # first check while the other made-up reminders (days away) don't.
        conn.execute(
            "INSERT OR REPLACE INTO meta (key, value) VALUES (?, ?)",
            (SINCE_KEY, _local_minute(now - timedelta(minutes=10))),
        )

    with_transaction(conn, mark_seeded)
    return True


# --- Sample Daily plan (Mission Control) -----------------------------------------------

PLAN_SEEDED_KEY = "sample_plan_seeded"


def seed_plan(conn: sqlite3.Connection, now: datetime) -> bool:
    """Save this week's made-up plan with two invented evening events, once. Sample only.

    The events go on today and the next day (both today on a Sunday), so they're
    never on a past day and can be edited in a demo.
    """
    label = conn.execute("SELECT value FROM meta WHERE key = 'db_kind'").fetchone()
    if label is None or label[0] != DbKind.SAMPLE.value:
        raise DatabaseError("The sample plan only goes into the Sample database.")
    if conn.execute("SELECT 1 FROM meta WHERE key = ?", (PLAN_SEEDED_KEY,)).fetchone():
        return False

    today = now.astimezone().date()
    week_start = monday_of(today)
    next_day = min(today + timedelta(days=1), week_start + timedelta(days=6))
    store = PlanStore(conn, clock=lambda: now)

    def work() -> None:
        store.ensure_week(week_start, SAMPLE_PLAN, today)
        store.add_block(week_start, today, time(19), time(20, 30), "Book club", "event", today)
        store.add_block(
            week_start, next_day, time(20, 30), time(21, 30), "Five-a-side", "event", today
        )
        conn.execute("INSERT INTO meta (key, value) VALUES (?, '1')", (PLAN_SEEDED_KEY,))

    with_transaction(conn, work, immediate=True)
    return True


GROCERY_SEEDED_KEY = "sample_grocery_seeded"
SAMPLE_GROCERY = ("Oat milk", "Bananas", "Rice", "Spinach", "Coffee beans", "Lemons")


def seed_grocery(conn: sqlite3.Connection, now: datetime) -> bool:
    """A made-up grocery list (one item already ticked), once. Sample database only."""
    label = conn.execute("SELECT value FROM meta WHERE key = 'db_kind'").fetchone()
    if label is None or label[0] != DbKind.SAMPLE.value:
        raise DatabaseError("The sample grocery list only goes into the Sample database.")
    if conn.execute("SELECT 1 FROM meta WHERE key = ?", (GROCERY_SEEDED_KEY,)).fetchone():
        return False
    store = GroceryStore(conn, clock=lambda: now)

    def work() -> None:
        items = {name: store.add(name) for name in SAMPLE_GROCERY}
        store.set_ticked(items["Rice"].id, True)
        conn.execute("INSERT INTO meta (key, value) VALUES (?, '1')", (GROCERY_SEEDED_KEY,))

    with_transaction(conn, work, immediate=True)
    return True


# --- Sample Opportunity Office ----------------------------------------------------------

# v2: the platform tracker (2026-11-22). A Sample database seeded by the old design keeps
# its old key and gets this seed too; the old leads tables were removed by migration 015.
JOBS_SEEDED_KEY = "sample_jobs_seeded_v2"

# (platform, days ago checked) — Nimbus (active, every 3 days) is due; the others aren't.
_SAMPLE_CHECKS = (("nimbus", 4), ("orbit", 1), ("quasar", 2))
# (platform, days ago updated) — Nimbus's profile is 100 days old, so it needs a refresh.
_SAMPLE_PROFILES = (
    ("nimbus", 100, 3500, 6000),
    ("orbit", 10, 3000, 4500),
    ("quasar", 5, 4000, 5500),
)
# (platform, generic title, pay cents, currency, hours a week, status)
_SAMPLE_PROJECTS = (
    ("nimbus", "Physics reasoning reviews", 4500, "USD", 10, "active"),
    ("nimbus", "Unit-conversion prompts", 4000, "USD", 6, "ended"),
    ("quasar", "Chart reading evaluations", 5500, "CAD", 8, "applied"),
    ("orbit", "Code review tasks", 5000, "USD", None, "found"),
    ("orbit", "Translation checks", 2500, "USD", 5, "rejected"),
)


def seed_jobs(conn: sqlite3.Connection, now: datetime) -> bool:
    """Made-up platform checks, profiles and projects in every state, once. Sample only."""
    from aicity.jobs_store import JobsStore

    label = conn.execute("SELECT value FROM meta WHERE key = 'db_kind'").fetchone()
    if label is None or label[0] != DbKind.SAMPLE.value:
        raise DatabaseError("Sample Opportunity Office data only goes into the Sample database.")
    if conn.execute("SELECT 1 FROM meta WHERE key = ?", (JOBS_SEEDED_KEY,)).fetchone():
        return False
    clock = _StepClock(now)
    store = JobsStore(conn, SAMPLE_JOBS, clock=clock)

    def work() -> None:
        for platform_id, days_ago in _SAMPLE_CHECKS:
            clock.now = now - timedelta(days=days_ago)
            store.record_check(platform_id, "nothing")
        clock.now = now
        for platform_id, days_ago, low, high in _SAMPLE_PROFILES:
            store.set_profile(
                platform_id,
                pay_low_cents=low,
                pay_high_cents=high,
                pay_currency="USD",
                resume_label="v2 Sample",
                domains=["python", "technical writing"],
                assessments=["Reasoning test"],
                profile_updated_on=(now.astimezone().date() - timedelta(days=days_ago)).isoformat(),
            )
        for platform_id, title, pay, currency, hours, status in _SAMPLE_PROJECTS:
            project = store.add_project(
                platform_id=platform_id,
                title=title,
                pay_cents=pay,
                currency=currency,
                hours_per_week=hours,
            )
            if status == "ended":
                store.set_project_status(project.id, "active")
            if status != "found":
                store.set_project_status(project.id, status)
        conn.execute("INSERT INTO meta (key, value) VALUES (?, '1')", (JOBS_SEEDED_KEY,))

    with_transaction(conn, work, immediate=True)
    return True


# --- Sample Flight School ---------------------------------------------------------------

FLIGHT_SEEDED_KEY = "sample_flight_seeded"


@dataclass(frozen=True)
class SampleSkill:
    name: str
    category: int  # 1-7, the competency categories
    level: int  # the level it starts at
    competencies: tuple[str, ...] = ()
    related: tuple[str, ...] = ()  # only skills listed earlier: the engine skips others


@dataclass(frozen=True)
class SampleLevelChange:
    skill: str
    to: int
    evidence: str


@dataclass(frozen=True)
class SampleExample:
    competency: str
    ready: bool  # marked ready as its month is reviewed; otherwise it stays a draft
    situation: str
    action: str
    outcome: str


@dataclass(frozen=True)
class SampleRecommendation:
    skill: str
    kind: str  # task or course
    title: str
    provider: str = ""
    url: str | None = None
    price: str = ""
    free: bool = True
    hours: float | None = None


@dataclass(frozen=True)
class SampleBullet:
    text: str
    skills: tuple[str, ...]
    competencies: tuple[str, ...] = ()


@dataclass(frozen=True)
class SampleMonth:
    bullets: tuple[SampleBullet, ...]  # at least one: its decision closes the month
    examples: tuple[SampleExample, ...] = ()
    skills: tuple[SampleSkill, ...] = ()
    changes: tuple[SampleLevelChange, ...] = ()
    recommendations: tuple[SampleRecommendation, ...] = ()
    study: tuple[tuple[int, int, str], ...] = ()  # (day of the month, minutes, skill)


# Six made-up months, oldest first; they become the six before the month it's seeded in.
# All hobby and volunteer projects that never happened.
SAMPLE_FLIGHT_MONTHS: tuple[SampleMonth, ...] = (
    SampleMonth(
        skills=(
            SampleSkill("Python", 1, 4, ("1.5",)),
            SampleSkill("MATLAB", 1, 2, ("1.5",)),
            SampleSkill("Data analysis", 1, 2, ("1.5",), ("Python", "MATLAB")),
            SampleSkill("Statistics", 1, 2, ("1.5",), ("Data analysis",)),
            SampleSkill("Thermodynamics", 1, 3, ("1.4",)),
            SampleSkill("Fluid mechanics", 1, 2, ("1.4",), ("Thermodynamics",)),
            SampleSkill("Mechanical design", 1, 3, ("1.4", "1.2")),
            SampleSkill("CAD", 1, 2, ("1.10",), ("Mechanical design",)),
            SampleSkill("Codes & standards", 1, 1, ("1.1",), ("Mechanical design",)),
            SampleSkill("AI model evaluation", 1, 4, ("1.5",), ("Python",)),
            SampleSkill("Technical writing", 2, 2, ("2.2",), ("AI model evaluation",)),
            SampleSkill("Presenting", 2, 1, ("2.1",), ("Technical writing",)),
            SampleSkill("Client communication", 2, 2, ("2.1",), ("Presenting",)),
            SampleSkill("Scheduling", 3, 2, ("3.1",)),
            SampleSkill("Cost estimating", 3, 1, ("3.4",), ("Scheduling",)),
            SampleSkill("Teamwork", 4, 2, ("4.1",), ("Client communication",)),
            SampleSkill("Ethics", 5, 2, ("5.1",)),
            SampleSkill("Quality review", 5, 3, ("1.9",), ("Ethics",)),
            SampleSkill("Safety", 5, 2, ("1.6",), ("Codes & standards",)),
            SampleSkill("Self-review", 7, 1, ("5.6",), ("Quality review",)),
            SampleSkill("Courses", 7, 2, ("7.1",), ("Self-review",)),
            SampleSkill("Time management", 7, 3, ("3.3",), ("Scheduling",)),
        ),
        bullets=(
            SampleBullet(
                "Wrote a Python script that tidies readings from a backyard weather station.",
                ("Python", "Data analysis"),
                ("1.5",),
            ),
            SampleBullet(
                "Drew a bike repair stand in CAD for a community workshop.",
                ("CAD", "Mechanical design"),
                ("1.10",),
            ),
            SampleBullet(
                "Made a one-page build schedule for the repair stand.",
                ("Scheduling", "Time management"),
                ("3.1",),
            ),
            SampleBullet(
                "Finished a short refresher on heat transfer basics.",
                ("Thermodynamics", "Courses"),
                ("7.1",),
            ),
        ),
        examples=(
            SampleExample(
                "1.4",
                True,
                "I volunteered to design a bike repair stand for a community workshop.",
                "I listed the loads, sized the post and base by hand, and checked that the "
                "stand would not tip with a heavy bike on one arm.",
                "I gave the volunteers a drawing and a parts list they could build from.",
            ),
            SampleExample(
                "1.10",
                False,
                "I needed to show other volunteers how the repair stand fits together.",
                "I made a dimensioned drawing with an exploded view and numbered each part.",
                "I used their questions to mark two dimensions that needed to be clearer.",
            ),
        ),
        recommendations=(
            SampleRecommendation(
                "Presenting",
                "task",
                "Give a five-minute talk about a hobby project",
                hours=3,
            ),
        ),
    ),
    SampleMonth(
        skills=(
            SampleSkill("Agent testing", 1, 3, (), ("Python", "Quality review")),
            SampleSkill("Rubric writing", 2, 3, (), ("AI model evaluation", "Technical writing")),
        ),
        changes=(
            SampleLevelChange("MATLAB", 3, "Modelled and plotted a cooling curve on my own."),
        ),
        bullets=(
            SampleBullet(
                "Modelled how a mug of water cools and compared it with my own readings.",
                ("MATLAB", "Thermodynamics"),
                ("1.5",),
            ),
            SampleBullet(
                "Wrote a scoring rubric for a practice set of made-up answers.",
                ("Rubric writing", "AI model evaluation"),
                ("2.2",),
            ),
            SampleBullet(
                "Added repeatable test cases to a toy to-do list assistant.",
                ("Agent testing", "Python"),
            ),
        ),
        examples=(
            SampleExample(
                "1.5",
                True,
                "I modelled how a mug of water cools and wanted to know if I could trust it.",
                "I solved the simple case by hand, compared it with my model, then measured "
                "a real mug and plotted all three together.",
                "I found my heat loss estimate was too low, corrected it and noted why.",
            ),
            SampleExample(
                "2.2",
                True,
                "I wrote build notes for volunteers who had never used our workshop.",
                "I cut the notes to short numbered steps, added a photo for each step and "
                "asked a first-time volunteer to follow them while I watched.",
                "I rewrote the two steps that caused trouble, and the notes now stand alone.",
            ),
            SampleExample(
                "1.7",
                False,
                "I was helping plan a rain barrel stand with an overflow line.",
                "I sketched the barrel, stand, tap and overflow as one system and traced "
                "where the water goes when each part is blocked.",
                "I added a second overflow path to the sketch.",
            ),
        ),
        recommendations=(
            SampleRecommendation(
                "MATLAB",
                "course",
                "Introductory modelling exercises",
                "Sample Study Shelf",
                "https://example.com/modelling",
                hours=8,
            ),
        ),
    ),
    SampleMonth(
        skills=(
            SampleSkill("Risk assessment", 3, 1, ("1.3",), ("Cost estimating",)),
            SampleSkill("Sustainability", 6, 1, ("6.5",), ("Mechanical design",)),
        ),
        changes=(
            SampleLevelChange(
                "Technical writing", 3, "Wrote build notes a first-time volunteer could follow."
            ),
        ),
        bullets=(
            SampleBullet(
                "Listed what could go wrong with the rain barrel stand and how to prevent it.",
                ("Risk assessment", "Safety"),
                ("1.3",),
            ),
            SampleBullet(
                "Compared reclaimed and new lumber for the stand.",
                ("Sustainability", "Cost estimating"),
                ("6.5",),
            ),
            SampleBullet(
                "Rewrote the workshop build notes as short numbered steps.",
                ("Technical writing",),
                ("2.2",),
            ),
            SampleBullet(
                "Helped two volunteers divide up the cutting and assembly.",
                ("Teamwork",),
                ("4.1",),
            ),
        ),
        examples=(
            SampleExample(
                "1.3",
                True,
                "I was planning a stand to hold a full rain barrel beside a garden shed.",
                "I listed tipping, rot and overloading as risks, rated each one, and chose "
                "a wider base, a gravel pad and a marked fill limit.",
                "I recorded each risk with its fix so the next builder can check them.",
            ),
            SampleExample(
                "4.1",
                True,
                "I joined a small volunteer team building garden beds with mixed experience.",
                "I asked what each person wanted to learn, paired new and practised "
                "builders, and checked in with each pair during the morning.",
                "I saw every pair finish a bed and heard what to change next time.",
            ),
            SampleExample(
                "6.5",
                False,
                "I had to pick materials for outdoor garden beds.",
                "I compared reclaimed and new lumber on cost, expected life and how each "
                "could be reused or thrown out.",
                "I suggested reclaimed boards where they would not touch soil.",
            ),
        ),
        recommendations=(
            SampleRecommendation(
                "Cost estimating",
                "course",
                "Estimating basics evening class",
                "Sample Night School",
                "https://example.com/estimating",
                price="$40",
                free=False,
                hours=12,
            ),
            SampleRecommendation(
                "Sustainability", "task", "Compare the lifetime of two garden bed materials"
            ),
        ),
    ),
    SampleMonth(
        skills=(SampleSkill("Mentoring", 4, 1, (), ("Teamwork",)),),
        changes=(
            SampleLevelChange(
                "Data analysis", 3, "Cleaned and charted three months of sample readings."
            ),
        ),
        bullets=(
            SampleBullet(
                "Charted three months of weather station readings and flagged bad ones.",
                ("Data analysis", "Statistics"),
                ("1.5",),
            ),
            SampleBullet(
                "Showed a new volunteer how to read a drawing.",
                ("Mentoring", "CAD"),
                ("2.1",),
            ),
            SampleBullet(
                "Checked the stand drawing against my own review checklist.",
                ("Quality review", "Self-review"),
                ("1.9",),
            ),
        ),
        examples=(
            SampleExample(
                "1.9",
                True,
                "I finished a stand drawing that another volunteer was going to build from.",
                "I wrote a short checklist, checked the drawing against it, then asked a "
                "second person to review it before any wood was cut.",
                "I fixed one wrong dimension before it reached the build day.",
            ),
            SampleExample(
                "2.1",
                True,
                "I had to explain a change of plan to volunteers on a build morning.",
                "I showed the old and new sketches side by side, explained the reason in "
                "plain words and asked each pair to repeat their next step.",
                "I started the build on time with everyone working from the new sketch.",
            ),
        ),
        recommendations=(
            SampleRecommendation(
                "Statistics",
                "course",
                "Statistics practice problems",
                "Sample Study Shelf",
                "https://example.com/statistics",
                hours=6,
            ),
        ),
    ),
    SampleMonth(
        changes=(SampleLevelChange("Teamwork", 3, "Planned and ran a volunteer build morning."),),
        bullets=(
            SampleBullet(
                "Planned a volunteer build morning with tasks for each pair.",
                ("Teamwork", "Scheduling"),
                ("3.2",),
            ),
            SampleBullet(
                "Estimated materials for two garden beds and compared with the receipts.",
                ("Cost estimating",),
                ("3.4",),
            ),
            SampleBullet(
                "Estimated pressure loss in a garden hose and tested it with a bucket.",
                ("Fluid mechanics",),
                ("1.4",),
            ),
            SampleBullet(
                "Read a short guide on safe ladder and power tool use.",
                ("Safety",),
                ("1.6",),
            ),
        ),
        examples=(
            SampleExample(
                "3.1",
                True,
                "I organised a build morning for two garden beds with a fixed finish time.",
                "I broke the work into tasks, put them in order, gave each one an owner and "
                "kept a spare task ready for anyone who finished early.",
                "I finished both beds and wrote down which task I had underestimated.",
            ),
            SampleExample(
                "3.5",
                True,
                "I wanted to know how my first build morning had gone for the volunteers.",
                "I asked each person for one thing to keep and one to change, wrote the "
                "answers down and replied to each with what I would do.",
                "I changed the tool layout and the opening briefing for the next one.",
            ),
            SampleExample(
                "3.4",
                False,
                "I estimated the materials for two garden beds before buying anything.",
                "I priced each part, added an allowance for offcuts and compared my total "
                "with the receipts afterwards.",
                "I found I had left out fasteners and added them to my estimate sheet.",
            ),
        ),
        recommendations=(
            SampleRecommendation(
                "Risk assessment", "task", "Write a risk list for the next build day", hours=1.5
            ),
        ),
        study=((5, 45, "Statistics"), (14, 30, "Fluid mechanics"), (23, 60, "MATLAB")),
    ),
    SampleMonth(
        changes=(
            SampleLevelChange(
                "Python", 5, "Rebuilt the weather station tool with tests and a guide."
            ),
            SampleLevelChange(
                "Codes & standards", 2, "Found and summarised the guidance for a practice deck."
            ),
            SampleLevelChange("Self-review", 2, "Reviewed six months of notes and listed gaps."),
        ),
        bullets=(
            SampleBullet(
                "Rebuilt the weather station tool with tests and a short user guide.",
                ("Python", "Technical writing"),
                ("1.5", "2.2"),
            ),
            SampleBullet(
                "Summarised the public guidance that would apply to a practice deck design.",
                ("Codes & standards",),
                ("1.1",),
            ),
            SampleBullet(
                "Reviewed my last six months of notes and listed three gaps to work on.",
                ("Self-review",),
                ("7.2",),
            ),
            SampleBullet(
                "Presented the repair stand design at a hobby club's show-and-tell.",
                ("Presenting",),
                ("2.1",),
            ),
            SampleBullet(
                "Worked through exercises on test design for a toy assistant.",
                ("Agent testing", "Courses"),
                ("7.1",),
            ),
        ),
        examples=(
            SampleExample(
                "7.2",
                True,
                "I wanted to plan my learning instead of picking topics at random.",
                "I reread six months of notes, marked where I had guessed or asked for "
                "help, and grouped those moments into three gaps.",
                "I chose cost estimating, presenting and statistics to work on first.",
            ),
            SampleExample(
                "5.6",
                True,
                "I noticed my time estimates for hobby builds were often too short.",
                "I compared planned and actual times, saw that I left out setup and "
                "clean-up, and added both to my planning sheet.",
                "I now give others a range and say what I am unsure about.",
            ),
            SampleExample(
                "7.1",
                True,
                "I set out to finish a set of short courses alongside my hobby projects.",
                "I picked ones tied to a current project, logged my study time and used "
                "each topic on the project soon after.",
                "I finished the heat transfer refresher and applied it to my cooling model.",
            ),
        ),
        recommendations=(
            SampleRecommendation(
                "Presenting",
                "course",
                "Short talks workshop",
                "Sample Night School",
                price="$25",
                free=False,
            ),
            SampleRecommendation(
                "Codes & standards",
                "task",
                "Make a one-page index of the guidance you looked up",
                hours=2,
            ),
        ),
        study=((3, 60, "Cost estimating"), (11, 45, "Presenting"), (24, 75, "Statistics")),
    ),
)


def seed_flight(conn: sqlite3.Connection, now: datetime) -> bool:
    """Six made-up months of Flight School logs, once. Sample database only.

    Each month goes through the real review (proposals, then accept one at a time), so
    the progress checks are the engine's own. All in one transaction: all of it is saved,
    or none. Does nothing if Flight School has already been used here, since the made-up
    months could clash with what's there.
    """
    label = conn.execute("SELECT value FROM meta WHERE key = 'db_kind'").fetchone()
    if label is None or label[0] != DbKind.SAMPLE.value:
        raise DatabaseError("Sample Flight School data only goes into the Sample database.")
    clock = _StepClock(now)
    # stale_after_days only affects reading; no to-do is made or finished here.
    store = FlightStore(conn, TaskStore(conn, stale_after_days=7, clock=clock), clock=clock)
    today = now.astimezone().date()  # months are local Mac months, like the badge's

    def work() -> bool:
        if conn.execute("SELECT 1 FROM meta WHERE key = ?", (FLIGHT_SEEDED_KEY,)).fetchone():
            return False
        if conn.execute(
            "SELECT 1 FROM fs_months UNION ALL SELECT 1 FROM fs_skills LIMIT 1"
        ).fetchone():
            return False
        count = len(SAMPLE_FLIGHT_MONTHS)
        for back, sample in zip(range(count, 0, -1), SAMPLE_FLIGHT_MONTHS, strict=True):
            first = _months_before(today, back)
            following = _months_before(today, back - 1)
            # Reviewed on the 2nd of the month after (or now, if that hasn't come yet).
            reviewed = datetime.combine(following.replace(day=2), time(12)).astimezone()
            clock.now = min(reviewed, now)
            _seed_flight_month(store, f"{first:%Y-%m}", first, sample)
        conn.execute("INSERT INTO meta (key, value) VALUES (?, '1')", (FLIGHT_SEEDED_KEY,))
        return True

    return with_transaction(conn, work, immediate=True)


def _seed_flight_month(store: FlightStore, month: str, first: date, sample: SampleMonth) -> None:
    """Propose one made-up month and accept it all. Its last bullet closes the month."""
    for day, minutes, skill in sample.study:
        # Logged before the month closes, so its progress check counts the time. The
        # skills studied are all from earlier months.
        store.log_study(first.replace(day=day).isoformat(), minutes, skill)
    # Skills first (level changes and recommendations need theirs); bullets last.
    items = [
        *(_proposal("new_skill", s) for s in sample.skills),
        *(_proposal("level_change", c) for c in sample.changes),
        *(_proposal("example", e, drop="ready") for e in sample.examples),
        *(_proposal("recommendation", r) for r in sample.recommendations),
        *(_proposal("bullet", b) for b in sample.bullets),
    ]
    ids = store.add_proposals(month, validate_proposals(items))
    for proposal_id in ids[:-1]:
        store.decide(proposal_id, "accept")
    ready = {e.competency for e in sample.examples if e.ready}
    for example in store.examples():
        if example["month"] == month and example["competency_id"] in ready:
            store.set_example_status(example["id"], "ready")
    store.decide(ids[-1], "accept")


def _proposal(kind: str, sample: object, *, drop: str | None = None) -> dict:
    payload = {k: list(v) if isinstance(v, tuple) else v for k, v in asdict(sample).items()}
    payload.pop(drop, None)
    if payload.get("hours", 0) is None:  # optional: left out when there's no figure
        del payload["hours"]
    return {"kind": kind, "payload": payload}


def _months_before(day: date, count: int) -> date:
    """The first day of the month `count` months before day's month."""
    year, month = divmod(day.year * 12 + day.month - 1 - count, 12)
    return date(year, month + 1, 1)


FLIGHT_EVIDENCE_SEEDED_KEY = "sample_flight_evidence_seeded"
# More made-up bullets, so the skills web looks like a year of use. One group for each
# of SAMPLE_FLIGHT_MONTHS, naming only skills that exist by that month.
SAMPLE_FLIGHT_EXTRA_BULLETS: tuple[tuple[SampleBullet, ...], ...] = (
    (
        SampleBullet(
            "Plotted a week of backyard temperatures and noted the daily swing.",
            ("Data analysis", "Python"),
            ("1.5",),
        ),
        SampleBullet(
            "Worked out the average and spread of my commute times by bike.",
            ("Statistics", "Time management"),
        ),
        SampleBullet(
            "Checked the repair stand's clamp sizes against a parts drawing.",
            ("CAD", "Quality review"),
            ("1.10",),
        ),
        SampleBullet(
            "Read the general safety notes before using the workshop drill press.",
            ("Safety", "Courses"),
            ("1.6",),
        ),
        SampleBullet(
            "Sent a made-up client a plain summary of the stand options.",
            ("Client communication", "Technical writing"),
            ("2.2",),
        ),
        SampleBullet(
            "Worked through a practice case about owning up to a mistake.",
            ("Ethics", "Self-review"),
            ("5.4",),
        ),
    ),
    (
        SampleBullet(
            "Scripted a unit converter and checked it against hand calculations.",
            ("Python", "MATLAB"),
            ("1.5",),
        ),
        SampleBullet(
            "Practised grading two made-up answers and explained each score.",
            ("AI model evaluation", "Rubric writing"),
        ),
        SampleBullet(
            "Gave a five-minute practice talk about the cooling model.",
            ("Presenting", "Thermodynamics"),
            ("2.1",),
        ),
        SampleBullet(
            "Timed water draining from a bucket and compared it with theory.",
            ("Fluid mechanics", "MATLAB"),
            ("1.4",),
        ),
        SampleBullet(
            "Sketched a bracket for a shelf and dimensioned it fully.",
            ("Mechanical design", "CAD"),
            ("1.10",),
        ),
        SampleBullet(
            "Looked up which public guidance covers a simple handrail.",
            ("Codes & standards", "Safety"),
            ("1.1",),
        ),
        SampleBullet(
            "Blocked out two evenings a week for the refresher course.",
            ("Time management", "Courses", "Scheduling"),
            ("7.1",),
        ),
    ),
    (
        SampleBullet(
            "Priced three fastener options and picked one for the rain barrel stand.",
            ("Cost estimating", "Mechanical design"),
            ("3.4",),
        ),
        SampleBullet(
            "Noted tipping and splinter hazards for the stand and a fix for each.",
            ("Risk assessment", "Mechanical design"),
            ("1.3",),
        ),
        SampleBullet(
            "Suggested a design that comes apart so boards can be reused.",
            ("Sustainability", "CAD"),
            ("6.5",),
        ),
        SampleBullet(
            "Explained my cost sheet to a volunteer who asked about the totals.",
            ("Client communication", "Cost estimating"),
            ("2.1",),
        ),
        SampleBullet(
            "Wrote down when I should ask someone qualified instead of guessing.",
            ("Ethics", "Safety"),
            ("5.2",),
        ),
        SampleBullet(
            "Tagged confusing replies from a toy assistant and grouped the causes.",
            ("AI model evaluation", "Agent testing"),
        ),
        SampleBullet(
            "Reworked a rubric after two practice graders disagreed.",
            ("Rubric writing", "Quality review"),
        ),
        SampleBullet(
            "Kept a shared task list so two helpers knew what came next.",
            ("Teamwork", "Scheduling"),
            ("4.1",),
        ),
    ),
    (
        SampleBullet(
            "Walked a new volunteer through the workshop safety checklist.",
            ("Mentoring", "Safety"),
            ("2.1",),
        ),
        SampleBullet(
            "Fitted a trend line to rain gauge readings and described its limits.",
            ("Statistics", "Data analysis"),
            ("1.5",),
        ),
        SampleBullet(
            "Estimated heat loss from a cold frame and compared two covers.",
            ("Thermodynamics", "Sustainability"),
            ("1.4",),
        ),
        SampleBullet(
            "Asked a second person to look over the cut list before the build.",
            ("Quality review", "Teamwork"),
            ("1.9",),
        ),
        SampleBullet(
            "Listed what a loose joint on the stand could lead to and ranked it.",
            ("Risk assessment", "Self-review"),
            ("1.3",),
        ),
        SampleBullet(
            "Wrote setup steps for the weather station tool.",
            ("Technical writing", "Python"),
            ("2.2",),
        ),
        SampleBullet(
            "Showed another volunteer how to keep a tidy time log.",
            ("Mentoring", "Time management"),
        ),
        SampleBullet(
            "Reviewed a practice scenario about being asked to skip a check.",
            ("Ethics", "Quality review"),
            ("5.1",),
        ),
    ),
    (
        SampleBullet(
            "Sized a garden hose run and checked the flow with a timed bucket.",
            ("Fluid mechanics", "Data analysis"),
            ("1.5",),
        ),
        SampleBullet(
            "Drew the garden bed corners in CAD and printed a build sheet.",
            ("CAD", "Technical writing"),
            ("1.10",),
        ),
        SampleBullet(
            "Agreed changes to the bed layout with a pretend client by message.",
            ("Client communication", "Scheduling"),
            ("2.2",),
        ),
        SampleBullet(
            "Paired two newer volunteers and checked in as they worked.",
            ("Mentoring", "Teamwork"),
            ("4.1",),
        ),
        SampleBullet(
            "Added a rain and heat backup plan for the build morning.",
            ("Risk assessment", "Scheduling"),
            ("1.3",),
        ),
        SampleBullet(
            "Chose a longer-lasting liner after comparing waste from two options.",
            ("Sustainability", "Cost estimating"),
            ("6.5",),
        ),
        SampleBullet(
            "Showed the build plan to the group and answered their questions.",
            ("Presenting", "Client communication"),
            ("2.1",),
        ),
        SampleBullet(
            "Graded a toy assistant's planning replies against my rubric.",
            ("AI model evaluation", "Rubric writing"),
        ),
    ),
    (
        SampleBullet(
            "Added input checks to the weather station tool and tested bad files.",
            ("Python", "Agent testing"),
            ("1.5",),
        ),
        SampleBullet(
            "Compared two sensor logs and tested whether the gap was just noise.",
            ("Statistics", "Data analysis", "MATLAB"),
            ("1.5",),
        ),
        SampleBullet(
            "Revised the cooling model to include losses from the open top.",
            ("Thermodynamics", "MATLAB"),
            ("1.4",),
        ),
        SampleBullet(
            "Modelled drain time for a rain barrel with two outlet sizes.",
            ("Fluid mechanics", "Mechanical design"),
            ("1.4",),
        ),
        SampleBullet(
            "Marked which parts of a practice deck I would need a professional for.",
            ("Codes & standards", "Ethics"),
            ("5.2",),
        ),
        SampleBullet(
            "Asked for feedback on my show-and-tell and noted two changes.",
            ("Presenting", "Self-review"),
            ("3.5",),
        ),
        SampleBullet(
            "Helped a volunteer plan their first small project.", ("Mentoring", "Scheduling")
        ),
        SampleBullet(
            "Planned next month's study around the two weakest topics.",
            ("Courses", "Time management", "Self-review"),
            ("7.3",),
        ),
        SampleBullet(
            "Updated the garden bed estimate with real offcut waste.",
            ("Cost estimating", "Sustainability"),
            ("3.4",),
        ),
        SampleBullet(
            "Wrote a short note explaining a design change to the volunteers.",
            ("Client communication", "Technical writing", "Teamwork"),
            ("2.2",),
        ),
    ),
)


FLIGHT_EVIDENCE_MORE_KEY = "sample_flight_evidence_more_seeded"
# Made-up hobby projects and ways of practising, for the second batch of extra bullets.
_PRACTICE_PROJECTS = (
    "Backyard weather station",
    "Bike repair stand",
    "Rain barrel overflow",
    "Toy rover kit",
    "Garden club watering rota",
    "Volunteer tool library",
    "Craft-stick model bridge",
    "Home energy log",
    "Board game night budget",
    "Neighbourhood cleanup map",
    "Balcony planter",
    "Practice puzzle set",
    "Community fridge rota",
    "Kite build",
)
_PRACTICE_ACTIONS = (
    "practised",
    "used",
    "brushed up on",
    "applied",
    "spent an evening on",
    "kept working on",
)


def _more_bullets() -> tuple[tuple[SampleBullet, ...], ...]:
    """The second batch: enough made-up bullets that each skill has the approved mockup's
    detail (more for higher levels). One group per made-up month, oldest first, naming
    only skills that exist by then. Worked out from SAMPLE_FLIGHT_MONTHS, so it follows
    any change there; the same every time."""
    months = len(SAMPLE_FLIGHT_MONTHS)
    first: dict[str, int] = {}
    category: dict[str, int] = {}
    level: dict[str, int] = {}
    for i, month in enumerate(SAMPLE_FLIGHT_MONTHS):
        for skill in month.skills:
            first[skill.name], category[skill.name] = i, skill.category
            level[skill.name] = skill.level
        for change in month.changes:
            level[change.skill] = change.to
    picks: list[list[str]] = [[] for _ in range(months)]
    for n, name in enumerate(first):
        span = range(first[name], months)
        for k in range(3 * level[name] - 1 + n % 3):
            picks[span[k % len(span)]].append(name)
    used: set[str] = set()
    count = 0
    groups = []
    for month_picks in picks:
        waiting = sorted(month_picks, key=lambda name: (category[name], name))
        bullets = []
        while waiting:
            skills = [waiting.pop(0)]
            partner = next((x for x in waiting if x != skills[0]), None)
            if partner is not None and count % 2 == 0:
                waiting.remove(partner)
                skills.append(partner)
            for _ in range(len(_PRACTICE_PROJECTS) * len(_PRACTICE_ACTIONS)):
                project = _PRACTICE_PROJECTS[count % len(_PRACTICE_PROJECTS)]
                action = _PRACTICE_ACTIONS[(count // len(_PRACTICE_PROJECTS)) % 6]
                text = f"{project}: {action} {' and '.join(skills)}."
                count += 1
                if text not in used:
                    break
            else:  # every wording for these skills is taken: add projects or actions
                raise AssertionError(f"No unused sample wording left for {skills}")
            used.add(text)
            bullets.append(SampleBullet(text, tuple(skills)))
        groups.append(tuple(bullets))
    return tuple(groups)


SAMPLE_FLIGHT_MORE_BULLETS: tuple[tuple[SampleBullet, ...], ...] = _more_bullets()


def seed_flight_evidence(conn: sqlite3.Connection, now: datetime) -> bool:
    """The extra made-up bullets, once. Sample database only.

    They go straight into the six made-up months with no proposal, so no progress check,
    skill level or XP changes. Only once seed_flight has made those months, in this run
    or an earlier one: Flight School data made by hand is left alone. `now` isn't used,
    as the months are the ones already saved.
    """
    return _seed_extra_bullets(
        conn,
        SAMPLE_FLIGHT_EXTRA_BULLETS,
        key=FLIGHT_EVIDENCE_SEEDED_KEY,
        after=FLIGHT_SEEDED_KEY,
    )


def seed_flight_evidence_more(conn: sqlite3.Connection, now: datetime) -> bool:
    """The second batch of made-up bullets (the mockup's detail), once. Sample only.

    Like seed_flight_evidence, and only after it, so an older Sample database gets it
    too. `now` isn't used.
    """
    return _seed_extra_bullets(
        conn,
        SAMPLE_FLIGHT_MORE_BULLETS,
        key=FLIGHT_EVIDENCE_MORE_KEY,
        after=FLIGHT_EVIDENCE_SEEDED_KEY,
    )


def _seed_extra_bullets(
    conn: sqlite3.Connection,
    batch: tuple[tuple[SampleBullet, ...], ...],
    *,
    key: str,
    after: str,
) -> bool:
    label = conn.execute("SELECT value FROM meta WHERE key = 'db_kind'").fetchone()
    if label is None or label[0] != DbKind.SAMPLE.value:
        raise DatabaseError("Sample Flight School evidence only goes into the Sample database.")

    def work() -> bool:
        keys = {r[0] for r in conn.execute("SELECT key FROM meta")}
        if key in keys or after not in keys:
            return False
        # The six finished first are the made-up ones, oldest first: any month logged
        # by hand was finished after them.
        months = conn.execute(
            "SELECT month FROM fs_months WHERE status = 'done' ORDER BY done_at, rowid LIMIT ?",
            (len(batch),),
        ).fetchall()
        for (month,), bullets in zip(months, batch, strict=True):
            conn.executemany(
                "INSERT INTO fs_bullets (month, text, links_json) VALUES (?, ?, ?)",
                [
                    (
                        month,
                        b.text,
                        json.dumps({"skills": b.skills, "competencies": b.competencies}),
                    )
                    for b in bullets
                ],
            )
        conn.execute("INSERT INTO meta (key, value) VALUES (?, '1')", (key,))
        return True

    return with_transaction(conn, work, immediate=True)


FLIGHT_RESUME_SEEDED_KEY = "sample_flight_resume_seeded"

_SAMPLE_RESUME: tuple[tuple[str, tuple[str, ...]], ...] = (
    ("Sample Person", ("sample@example.com",)),  # the header: name and contact details
    (
        "Experience",
        (
            "Rated made-up AI answers against a written rubric.",
            "Wrote short test prompts to check a model's unit conversions.",
            "Helped with lab setups as an engineering student.",
        ),
    ),
    ("Skills", ("Python", "Technical writing", "Spreadsheet modelling")),
    ("Education", ("Mechanical engineering degree, Example University.",)),
    ("Certifications", ("Introductory data analysis course.",)),
)
# The two later versions, oldest first: (action, section, the line it changes, new text).
_SAMPLE_RESUME_CHANGES: tuple[tuple[tuple[str, str, str | None, str], ...], ...] = (
    (
        ("add", "Experience", None, "Checked an AI agent's step-by-step work for mistakes."),
        ("add", "Skills", None, "MATLAB"),
    ),
    (
        ("add", "Certifications", None, "Introductory technical drawing course."),
        (
            "replace",
            "Skills",
            "Spreadsheet modelling",
            "Spreadsheet modelling and charts",
        ),
        ("remove", "Experience", "Helped with lab setups as an engineering student.", ""),
    ),
)
# The two platforms left "to update" (the first of these that have applied), so Sample
# shows both states. Nimbus's profile is also old enough to be due a refresh anyway.
_SAMPLE_OLD_LABEL_FIRST = ("nimbus", "quasar", "orbit", "comet")


def seed_flight_resume(conn: sqlite3.Connection, now: datetime) -> bool:
    """A made-up master resume with three versions, once. Sample database only.

    Imported and changed through the engine, dated in each of the last three months.
    Every Sample platform that has applied then gets the newest version's label, apart
    from two. Only the label changes, so no profile counts as refreshed (no XP). A
    resume already imported here is left alone. All of it is saved, or none.
    """
    from aicity.jobs_store import JobsStore, has_applied

    label = conn.execute("SELECT value FROM meta WHERE key = 'db_kind'").fetchone()
    if label is None or label[0] != DbKind.SAMPLE.value:
        raise DatabaseError("The sample resume only goes into the Sample database.")
    today = now.astimezone().date()

    def moment(months_back: int) -> datetime:
        return datetime.combine(
            _months_before(today, months_back).replace(day=15), time(12)
        ).astimezone()

    def work() -> bool:
        key = FLIGHT_RESUME_SEEDED_KEY
        if conn.execute("SELECT 1 FROM meta WHERE key = ?", (key,)).fetchone():
            return False
        if resume_imported(conn):
            return False
        sections = [
            Section(title, list(items), header=pos == 0)
            for pos, (title, items) in enumerate(_SAMPLE_RESUME)
        ]
        newest = confirm_import(conn, sections, now=moment(3))
        for back, changes in zip((2, 1), _SAMPLE_RESUME_CHANGES, strict=True):
            for action, section, old, text in changes:
                payload = {"action": action, "section": section, "text": text}
                if old is not None:
                    payload["item"] = next(
                        i["id"]
                        for s in resume_sections(conn)
                        if s["title"] == section
                        for i in s["items"]
                        if i["text"] == old
                    )
                apply_resume_change(conn, payload, now=moment(back))
            newest = bump_version(conn, f"{moment(back):%Y-%m}", now=moment(back))

        jobs = JobsStore(conn, SAMPLE_JOBS, clock=lambda: now)
        applied = sorted(
            (c for c in jobs.platforms() if has_applied(c.status)),
            # A platform not named there sorts last: this runs at app startup.
            key=lambda c: (
                _SAMPLE_OLD_LABEL_FIRST.index(c.id)
                if c.id in _SAMPLE_OLD_LABEL_FIRST
                else len(_SAMPLE_OLD_LABEL_FIRST)
            ),
        )
        for position, card in enumerate(applied):
            if position >= 2:
                jobs.set_profile(card.id, resume_label=newest)
            elif card.resume_label == newest:  # typed in by hand while trying Sample
                jobs.set_profile(card.id, resume_label=SAMPLE_JOBS.master_resume_label)
        conn.execute("INSERT INTO meta (key, value) VALUES (?, '1')", (key,))
        return True

    return with_transaction(conn, work, immediate=True)


FLIGHT_STUDY_RECENT_KEY = "sample_flight_study_recent_seeded"
# (weeks back, days after that week's Monday, minutes, skill). This week's are only those
# before today; today always gets one of its own, so a Monday still has some.
_SAMPLE_STUDY_TODAY = (30, "Statistics")
_SAMPLE_STUDY_THIS_WEEK = ((0, 45, "Python"), (1, 20, "Presenting"))
_SAMPLE_STUDY_EARLIER = (
    (2, 1, 45, "MATLAB"),
    (2, 5, 30, "Cost estimating"),
    (1, 2, 60, "Statistics"),
    (1, 4, 25, "Python"),
)


def seed_flight_study_recent(conn: sqlite3.Connection, now: datetime) -> bool:
    """Made-up study in this week and the two before, once. Sample database only.

    The six made-up months' study falls behind, so without this the Study screen can
    open empty. Never a future day. Only after seed_flight, whose skills it uses.
    """
    label = conn.execute("SELECT value FROM meta WHERE key = 'db_kind'").fetchone()
    if label is None or label[0] != DbKind.SAMPLE.value:
        raise DatabaseError("Sample study only goes into the Sample database.")
    clock = _StepClock(now)
    # stale_after_days only affects reading; no to-do is made or finished here.
    store = FlightStore(conn, TaskStore(conn, stale_after_days=7, clock=clock), clock=clock)
    today = now.astimezone().date()
    monday = monday_of(today)
    entries = [
        (monday - timedelta(weeks=back) + timedelta(days=offset), minutes, skill)
        for back, offset, minutes, skill in _SAMPLE_STUDY_EARLIER
    ]
    entries += [
        (monday + timedelta(days=offset), minutes, skill)
        for offset, minutes, skill in _SAMPLE_STUDY_THIS_WEEK
        if offset < today.weekday()
    ]
    entries.append((today, *_SAMPLE_STUDY_TODAY))

    def work() -> bool:
        keys = {r[0] for r in conn.execute("SELECT key FROM meta")}
        if FLIGHT_STUDY_RECENT_KEY in keys or FLIGHT_SEEDED_KEY not in keys:
            return False
        # On a database whose XP was already marked, these minutes mustn't play a
        # level-up. One already waiting beforehand is left waiting.
        marked = conn.execute("SELECT 1 FROM meta WHERE key = ?", (XP_SEEDED_KEY,)).fetchone()
        shown = _sample_career_shown(conn) if marked else (False, False)
        for day, minutes, skill in entries:
            store.log_study(day.isoformat(), minutes, skill)
        _mark_career_xp(conn, XpStore(conn, clock=lambda: now), career=shown[0], belt=shown[1])
        conn.execute("INSERT INTO meta (key, value) VALUES (?, '1')", (FLIGHT_STUDY_RECENT_KEY,))
        return True

    return with_transaction(conn, work, immediate=True)


XP_SEEDED_KEY = "sample_xp_seeded"
# The building left with one upgrade still to celebrate, so a demo can play it.
_XP_UPGRADE_WAITING = "jobs"


def seed_xp(conn: sqlite3.Connection, now: datetime) -> bool:
    """Mark Belt XP as already shown, once, so Sample opens as a belt that has grown.

    Every earning building's level and upgrades count as seen and celebrated, and so
    does the belt level, except that one upgrade is left waiting. Sample only.
    """
    label = conn.execute("SELECT value FROM meta WHERE key = 'db_kind'").fetchone()
    if label is None or label[0] != DbKind.SAMPLE.value:
        raise DatabaseError("Sample XP only goes into the Sample database.")
    if conn.execute("SELECT 1 FROM meta WHERE key = ?", (XP_SEEDED_KEY,)).fetchone():
        return False
    # First, so a routine day already ticked is in the levels marked here.
    backfill_routine_finishes(conn, SAMPLE_ROUTINES, lambda: now)
    store = XpStore(conn, clock=lambda: now)

    def work() -> None:
        views = _sample_xp_views(conn)
        for view in views:
            if not view.earning:
                continue
            tier = view.tier
            if view.id == _XP_UPGRADE_WAITING:
                tier = max(tier - 1, 0)
            store.mark_celebrated(view.id, tier, current_tier=view.tier)
            store.mark_seen(view.id, view.level)
        store.mark_seen("belt", belt_view(views, BUILDING_IDS, seen_level=0).level)
        conn.execute("INSERT INTO meta (key, value) VALUES (?, '1')", (XP_SEEDED_KEY,))

    with_transaction(conn, work, immediate=True)
    return True


XP_CAREER_SEEDED_KEY = "sample_xp_career_seeded"


def seed_xp_career(conn: sqlite3.Connection, now: datetime) -> bool:
    """Mark Flight School's XP as already shown, once, when it starts earning. Sample only.

    For a Sample database seed_xp already ran on: Flight School's level and upgrades,
    and the belt level they add to, count as seen, so none of it replays. No other
    building is touched, so a waiting upgrade stays waiting. After a fresh seed_xp it
    changes nothing, since what has been shown only goes up.
    """
    label = conn.execute("SELECT value FROM meta WHERE key = 'db_kind'").fetchone()
    if label is None or label[0] != DbKind.SAMPLE.value:
        raise DatabaseError("Sample XP only goes into the Sample database.")
    store = XpStore(conn, clock=lambda: now)

    def work() -> bool:
        key = XP_CAREER_SEEDED_KEY
        if conn.execute("SELECT 1 FROM meta WHERE key = ?", (key,)).fetchone():
            return False
        _mark_career_xp(conn, store, career=True, belt=True)
        conn.execute("INSERT INTO meta (key, value) VALUES (?, '1')", (key,))
        return True

    return with_transaction(conn, work, immediate=True)


def _sample_career_shown(conn: sqlite3.Connection) -> tuple[bool, bool]:
    """Whether Flight School's XP, and the belt level, have nothing left to show."""
    views = _sample_xp_views(conn)
    career = next(v for v in views if v.id == "career")
    belt_seen = XpStore(conn, clock=utc_now).seen("belt")[0]
    return (
        career.seen_level >= career.level and not career.upgrade_waiting,
        belt_seen >= belt_view(views, BUILDING_IDS, seen_level=0).level,
    )


def _mark_career_xp(conn: sqlite3.Connection, store: XpStore, *, career: bool, belt: bool) -> None:
    """Count Flight School's level and upgrades, and/or the belt level, as shown."""
    views = _sample_xp_views(conn)
    if career:
        view = next(v for v in views if v.id == "career")
        store.mark_celebrated("career", view.tier, current_tier=view.tier)
        store.mark_seen("career", view.level)
    if belt:
        store.mark_seen("belt", belt_view(views, BUILDING_IDS, seen_level=0).level)


def _sample_xp_views(conn: sqlite3.Connection) -> list[BuildingXp]:
    """Every building as Sample shows it, head start included."""
    return [
        building_view(conn, bid, SAMPLE_ROUTINES, None, head_start=SAMPLE_XP_HEAD_START.get(bid, 0))
        for bid in BUILDING_IDS
    ]


CHECKIN_SEEDED_KEY = "sample_checkin_seeded"


def seed_checkin_notification(conn: sqlite3.Connection, now: datetime) -> bool:
    """One ready-made check-in notification, once, so a demo shows the shuttle and ticker.

    Sample mode never makes real check-in reminders (the background check is Personal only).
    Its own once-only check, so a Sample database made before the check-in gets it too.
    """
    label = conn.execute("SELECT value FROM meta WHERE key = 'db_kind'").fetchone()
    if label is None or label[0] != DbKind.SAMPLE.value:
        raise DatabaseError("The sample check-in notification only goes into the Sample database.")
    if conn.execute("SELECT 1 FROM meta WHERE key = ?", (CHECKIN_SEEDED_KEY,)).fetchone():
        return False

    # Its moment is the one a real reminder for this check-in would have (the Sunday
    # before the week it plans), so finishing that week's check-in clears it.
    reminder_at = PlanStore(conn).checkin_status(now.astimezone(), SAMPLE_PLAN).reminder_at

    def work() -> None:
        conn.execute(
            "INSERT INTO notifications (kind, task_id, title, due_at, created_at) "
            "VALUES ('checkin', NULL, ?, ?, ?)",
            (
                CHECKIN_TITLE,
                f"{reminder_at:%Y-%m-%dT%H:%M}",
                now.astimezone(UTC).strftime("%Y-%m-%dT%H:%M:%SZ"),
            ),
        )
        conn.execute("INSERT INTO meta (key, value) VALUES (?, '1')", (CHECKIN_SEEDED_KEY,))

    with_transaction(conn, work, immediate=True)
    return True


# --- Sample side work (the Vault) -------------------------------------------------------

SIDE_WORK_SEEDED_KEY = "sample_side_work_seeded"
_RATE_CENTS = 4500  # 45.00 USD an hour, invented
_SESSIONS = ((1, 300), (3, 250), (4, 200))  # (days into the week, hours x 100)


def sample_rate(day: date) -> Decimal:
    """Sample mode's invented USD-to-CAD rate for a day (it never goes online)."""
    return Decimal("1.3600") + Decimal("0.0015") * (day.toordinal() % 7)


def ensure_sample_rates(conn: sqlite3.Connection, first_day: date, last_day: date) -> None:
    """Invented USD-to-CAD rates for every day in the range that has none yet.

    Sample mode never goes online, so it makes its own: called at seeding and
    whenever Sample's Side work opens, so later days never show "rate pending".
    """
    stamp = datetime.now(UTC).strftime("%Y-%m-%dT%H:%M:%SZ")
    rows = []
    for i in range((last_day - first_day).days + 1):
        day = first_day + timedelta(days=i)
        rows.append((day.isoformat(), rate_text(sample_rate(day)), stamp))
    with_transaction(
        conn,
        lambda: conn.executemany(
            "INSERT OR IGNORE INTO fx_rates (currency, day, rate, source, fetched_at) "
            "VALUES ('USD', ?, ?, 'boc', ?)",
            rows,
        ),
    )


def seed_side_work(conn: sqlite3.Connection, now: datetime) -> bool:
    """Add made-up side work, payments and exchange rates once. Sample database only.

    Dates are relative to now, so any day of the week shows the same mix: paid
    weeks (one paid short), an overdue week, waiting weeks, two bonuses, and an
    unscheduled client. Rates are invented for every day, so nothing goes online.
    """
    label = conn.execute("SELECT value FROM meta WHERE key = 'db_kind'").fetchone()
    if label is None or label[0] != DbKind.SAMPLE.value:
        raise DatabaseError("Sample side work only goes into the Sample database.")
    if conn.execute("SELECT 1 FROM meta WHERE key = ?", (SIDE_WORK_SEEDED_KEY,)).fetchone():
        return False

    today = now.astimezone().date()
    schedule = SAMPLE_PAY_SCHEDULES["sample_a"]
    week = pay_period(today, schedule)[0]  # this week's first day
    store = SideWorkStore(conn, clock=lambda: now)

    ensure_sample_rates(conn, week - timedelta(weeks=7), today)

    def log_week(start: date) -> list[int]:
        ids = []
        for offset, hundredths in _SESSIONS:
            day = start + timedelta(days=offset)
            if day <= today:
                e = store.add_entry(
                    worked_on=day,
                    company="sample_a",
                    role="Evaluator",
                    hundredths=hundredths,
                    rate_cents=_RATE_CENTS,
                    currency="USD",
                )
                ids.append(e.id)
        return ids

    def pay(kind: str, received: date, cents: int, entry_ids: list[int]) -> None:
        found = rate_on(conn, received)
        store.record_payment(
            kind=kind,
            company="sample_a",
            received_on=received,
            amount_cents=cents,
            currency="USD",
            entry_ids=entry_ids,
            rate=found[0],
            rate_date=found[1],
        )

    # Six weeks back to three: paid (the five-weeks-back one paid 12.00 short).
    for weeks_back in (6, 5, 4):
        start = week - timedelta(weeks=weeks_back)
        ids = log_week(start)
        owed = sum(expected_cents(m, _RATE_CENTS) for _o, m in _SESSIONS)
        received = start + timedelta(days=6 + 9)
        pay("pay", received, owed - (1200 if weeks_back == 5 else 0), ids)
        if weeks_back != 6:
            pay("bonus", received + timedelta(days=1), 2500, [])
    # Three weeks back: never arrived (overdue). Two, one and this week: waiting or due.
    for weeks_back in (3, 2, 1, 0):
        log_week(week - timedelta(weeks=weeks_back))

    # A client with no pay schedule, paid in CAD.
    quill = [
        store.add_entry(
            worked_on=week - timedelta(weeks=w, days=2),
            company="Quill & Co",
            role="Technical writer",
            hundredths=400,
            rate_cents=6000,
            currency="CAD",
        )
        for w in (4, 1)
    ]
    store.record_payment(
        kind="pay",
        company="Quill & Co",
        received_on=quill[0].worked_on + timedelta(days=10),
        amount_cents=24000,
        currency="CAD",
        entry_ids=[quill[0].id],
        rate=None,
        rate_date=None,
    )

    with_transaction(
        conn,
        lambda: conn.execute(
            "INSERT INTO meta (key, value) VALUES (?, '1')", (SIDE_WORK_SEEDED_KEY,)
        ),
    )
    return True


# --- Sample income (the Vault, part B) --------------------------------------------------

INCOME_SEEDED_KEY = "sample_income_seeded"
_PAY_NET, _PAY_GROSS, _PAY_RRSP, _PAY_MATCH = 245000, 340000, 17000, 8500  # invented
_PAYDAYS = 14  # about 6 months of biweekly pay


def _sample_key(text: str) -> str:
    return hashlib.sha256(f"sample:{text}".encode()).hexdigest()


def last_seeded_payday(today: date) -> date:
    """The newest main-job payday in the seeded history: a Friday at least 2 weeks back."""
    friday = today - timedelta(days=(today.weekday() - 4) % 7)
    return friday - timedelta(days=14)


def seed_income(conn: sqlite3.Connection, now: datetime) -> bool:
    """Made-up main-job pay (plus one typed in and not yet confirmed) and the deposits
    behind Sample's paid side work, once."""
    label = conn.execute("SELECT value FROM meta WHERE key = 'db_kind'").fetchone()
    if label is None or label[0] != DbKind.SAMPLE.value:
        raise DatabaseError("Sample income only goes into the Sample database.")
    if conn.execute("SELECT 1 FROM meta WHERE key = ?", (INCOME_SEEDED_KEY,)).fetchone():
        return False
    today = now.astimezone().date()
    side = SideWorkStore(conn, clock=lambda: now)
    income = IncomeStore(conn, clock=lambda: now)
    newest = last_seeded_payday(today)
    paydays = [newest - timedelta(days=14 * i) for i in range(_PAYDAYS)]
    payments = side.payments()
    first = min([*paydays, *(p.received_on for p in payments)])

    def work() -> None:
        imp = income.record_import(
            first_day=first,
            last_day=newest,
            kept=0,
            duplicates=0,
            skipped=0,
            spending=38,
            undoable=False,  # seeded history: undoing it would empty the demo data
        )
        for i, day in enumerate(sorted(paydays)):
            d = income.add_deposit(
                posted_on=day,
                amount_cents=_PAY_NET,
                kind="main_job",
                source="main_job",
                row_key=_sample_key(f"pay-{day}"),
                import_id=imp,
            )
            stub = day != newest  # the newest stub isn't typed in yet
            income.add_main_job_pay(
                paid_on=day,
                net_cents=_PAY_NET,
                gross_cents=_PAY_GROSS if stub else None,
                rrsp_cents=_PAY_RRSP if stub else None,
                match_cents=_PAY_MATCH if stub else None,
                notes="Holiday pay included" if i == 3 else None,
                deposit_id=d.id,
            )
        # The next payday, typed in by hand and waiting for the statement ("not yet
        # confirmed"); the demo statement's deposit confirms it.
        income.add_main_job_pay(
            paid_on=newest + timedelta(days=14),
            net_cents=_PAY_NET,
            gross_cents=_PAY_GROSS,
            rrsp_cents=_PAY_RRSP,
            match_cents=_PAY_MATCH,
            notes=None,
        )
        for p in payments:
            cad = to_cad_cents(p.amount_cents, p.currency, p.rate)
            d = income.add_deposit(
                posted_on=p.received_on,
                amount_cents=cad,
                kind="side_work",
                source=p.company or "Other",
                row_key=_sample_key(f"side-{p.id}"),
                import_id=imp,
            )
            side.link_deposit(p.id, d.id, company=p.company)
        conn.execute(
            "UPDATE statement_imports SET kept = ? WHERE id = ?",
            (len(paydays) + len(payments), imp),
        )
        conn.execute("INSERT INTO meta (key, value) VALUES (?, '1')", (INCOME_SEEDED_KEY,))

    with_transaction(conn, work, immediate=True)
    return True


def build_sample_statement(conn: sqlite3.Connection, side: SideWorkStore, today: date) -> bytes:
    """A made-up chequing statement for demonstrating the import (never stored as a file).

    It holds the next main-job pay (a day early; it confirms the typed-in one), the pay and bonus for Sample's oldest overdue
    week, two purchases, a refund (other money in) and one USD row.
    """
    from aicity.statement_import import open_weeks  # avoids a circular import at load

    rows: list[tuple[date, str, str, int, str]] = []
    payday = last_seeded_payday(today) + timedelta(days=14)
    # Posted a day before payday, as banks do, to show the link keeps the typed date.
    rows.append((payday - timedelta(days=1), "Deposit", "DAY JOB PAY", _PAY_NET, "CAD"))
    due = [w for w in open_weeks(side, SAMPLE_PAY_SCHEDULES) if w.window[0] <= today]
    if due:
        week = due[0]
        day = week.window[0]
        found = rate_on(conn, day)  # read only: a GET must never write
        rate = found[0] if found else sample_rate(day)
        expected = sum(
            to_cad_cents(c, cur, rate) or 0 for cur, c in week.expected_by_currency.items()
        )
        rows.append((day, "Deposit", "NIMBUS LABS PAYOUT", expected - expected // 125, "CAD"))
        rows.append(
            (min(day + timedelta(days=1), today), "Deposit", "NIMBUS LABS BONUS", 2500, "CAD")
        )
    rows.append((today - timedelta(days=6), "Purchase", "CORNER GROCER", -6420, "CAD"))
    rows.append((today - timedelta(days=3), "Purchase", "TRANSIT PASS", -15600, "CAD"))
    rows.append((today - timedelta(days=4), "Deposit", "STORE REFUND", 1500, "CAD"))
    rows.append((today - timedelta(days=2), "Deposit", "NIMBUS LABS", 1000, "USD"))
    rows.sort(key=lambda r: r[0])

    lines = ["date,transaction,description,amount,balance,currency"]
    for day, kind, text, cents, currency in rows:
        # Each row's balance depends only on that row, so the same made-up row is
        # identical every time (like re-downloading a real statement) and a second
        # try is recognised as already imported.
        balance = 400_000 + (day.toordinal() * 37 + abs(cents)) % 300_000
        amount = f"{cents / 100:.2f}"
        lines.append(f"{day.isoformat()},{kind},{text},{amount},{balance / 100:.2f},{currency}")
    return ("\n".join(lines) + "\n").encode()


def _local_minute(moment: datetime) -> str:
    """Local Mac time to the minute, the format reminders use."""
    return moment.astimezone().strftime("%Y-%m-%dT%H:%M")


def _already_seeded(conn: sqlite3.Connection) -> bool:
    row = conn.execute("SELECT 1 FROM meta WHERE key = ?", (SEEDED_KEY,)).fetchone()
    return row is not None
