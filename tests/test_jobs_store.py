"""Opportunity Office store: the platform roster, check rounds, profiles and the log.

Every platform and project here is made up. Times are 15:00 UTC (daytime on the Mac),
so the Mac's local date is the same day.
"""

from dataclasses import replace
from datetime import UTC, datetime, timedelta
from decimal import Decimal

import pytest

from aicity import jobs_store
from aicity.db import DbKind, open_database
from aicity.jobs_settings import DEFAULT_CHECK_DAYS, JobPlatform, JobsSettings
from aicity.jobs_store import JobsConflict, JobsError, JobsNotFound, JobsStore

NOW = datetime(2026, 11, 29, 15, 0, tzinfo=UTC)

SETTINGS = JobsSettings(
    pay_floor_usd=Decimal(30),
    pay_preferred_usd=Decimal(40),
    master_resume_label="v2",
    check_days=dict(DEFAULT_CHECK_DAYS),
    platforms=(
        JobPlatform("platform_a", "Platform A", "https://example.com/a", "active"),
        JobPlatform("platform_b", "Platform B", "https://example.com/b", "applied"),
        JobPlatform("platform_c", "Platform C", "https://example.com/c", "not_applied"),
    ),
)


class Clock:
    def __init__(self, now: datetime) -> None:
        self.now = now

    def __call__(self) -> datetime:
        return self.now


@pytest.fixture
def conn(tmp_path):
    c = open_database(tmp_path / "sample.db", DbKind.SAMPLE)
    yield c
    c.close()


@pytest.fixture
def clock():
    return Clock(NOW)


@pytest.fixture
def store(conn, clock):
    return JobsStore(conn, SETTINGS, clock=clock)


def card(store, platform_id):
    return next(c for c in store.platforms() if c.id == platform_id)


def fewer_platforms() -> JobsSettings:
    return JobsSettings(**{**SETTINGS.__dict__, "platforms": SETTINGS.platforms[:2]})


# --- Roster and check rounds ------------------------------------------------------------


def test_start_status_from_settings_with_no_rows(store):
    cards = store.platforms()
    assert [(c.id, c.status, c.status_at) for c in cards] == [
        ("platform_a", "active", None),
        ("platform_b", "applied", None),
        ("platform_c", "not_applied", None),
    ]
    assert cards[0].name == "Platform A" and cards[0].url == "https://example.com/a"


def test_new_platform_is_due_today_if_it_has_an_interval(store):
    a, b = card(store, "platform_a"), card(store, "platform_b")
    assert (a.due, a.next_check_on) == (True, "2026-11-23")  # this week's Monday
    assert (b.due, b.next_check_on) == (True, "2026-11-23")
    assert [c.id for c in store.due()] == ["platform_a", "platform_b"]
    assert store.due_count() == 2


def test_not_applied_is_never_due(store):
    c = card(store, "platform_c")
    assert (c.due, c.next_check_on) == (False, None)


def test_rejected_is_never_due(store):
    store.set_status("platform_a", "rejected")
    assert card(store, "platform_a").due is False


def test_platform_removed_from_settings_is_not_shown(conn, clock):
    JobsStore(conn, SETTINGS, clock=clock).record_check("platform_c", "nothing")
    ids = [c.id for c in JobsStore(conn, fewer_platforms(), clock=clock).platforms()]
    assert ids == ["platform_a", "platform_b"]


def test_a_check_moves_the_next_check_on(store, clock):
    after = store.record_check("platform_a", "nothing")
    assert (after.due, after.next_check_on) == (False, "2026-11-30")  # next Monday
    assert after.last_checked_at == "2026-11-29T15:00:00Z"
    clock.now += timedelta(days=1)  # Monday: a new week
    assert card(store, "platform_a").due is True


def test_status_change_resets_the_check_clock(store, clock):
    store.record_check("platform_a", "found")
    clock.now += timedelta(days=1)
    after = store.set_status("platform_a", "paused")
    assert after.status == "paused"
    assert after.status_at == "2026-11-30T15:00:00Z"
    assert after.next_check_on == "2026-12-30"  # paused: 30 days from the change


def test_record_check_appends_a_row(store, conn):
    store.record_check("platform_a", "nothing")
    store.record_check("platform_a", "nothing")
    assert conn.execute("SELECT outcome FROM platform_checks ORDER BY id").fetchall() == [
        ("nothing",),
        ("nothing",),
    ]


def test_bad_status_and_outcome(store):
    with pytest.raises(JobsError):
        store.set_status("platform_a", "quiet")
    with pytest.raises(JobsError):
        store.record_check("platform_a", "maybe")


def test_unknown_platform(store):
    with pytest.raises(JobsNotFound):
        store.set_status("nope", "active")
    with pytest.raises(JobsNotFound):
        store.record_check("nope", "nothing")
    with pytest.raises(JobsNotFound):
        store.set_profile("nope", resume_label="v1")
    with pytest.raises(JobsNotFound):
        store.add_project(
            platform_id="nope", title="X", pay_cents=None, currency=None, hours_per_week=None
        )


# --- Profiles ---------------------------------------------------------------------------


def test_set_profile_partial_update_keeps_other_fields(store):
    store.set_profile(
        "platform_a",
        pay_low_cents=3000,
        pay_high_cents=5000,
        pay_currency="USD",
        resume_label="v2",
        domains=["python", "mechanical engineering"],
        assessments=["Physics test"],
        profile_updated_on="2026-11-20",
    )
    after = store.set_profile("platform_a", resume_label="v1")
    assert after.resume_label == "v1"
    assert (after.pay_low_cents, after.pay_high_cents, after.pay_currency) == (3000, 5000, "USD")
    assert after.domains == ["python", "mechanical engineering"]
    assert after.assessments == ["Physics test"]
    assert after.profile_updated_on == "2026-11-20"


@pytest.mark.parametrize(
    "fields",
    [
        {"pay_low_cents": 5000, "pay_high_cents": 3000, "pay_currency": "USD"},
        {"pay_low_cents": 3000},  # no currency
        {"pay_currency": "EUR", "pay_low_cents": 3000},
        {"resume_label": "x" * 41},
        {"domains": ["x" * 41]},
        {"domains": ["d"] * 21},
        {"profile_updated_on": "yesterday"},
        {"colour": "blue"},
    ],
)
def test_bad_profile_fields(store, fields):
    with pytest.raises(JobsError):
        store.set_profile("platform_a", **fields)


def refreshes(conn):
    return conn.execute(
        "SELECT platform_id, refreshed_on, created_at FROM platform_profile_refreshes ORDER BY id"
    ).fetchall()


def test_profile_date_change_adds_refresh_row(store, conn, clock):
    store.set_profile("platform_a", profile_updated_on="2026-11-20")
    first = ("platform_a", "2026-11-20", "2026-11-29T15:00:00Z")
    assert refreshes(conn) == [first]

    clock.now = NOW + timedelta(hours=1)
    store.set_profile("platform_a", profile_updated_on="2026-11-20")  # same date again
    store.set_profile("platform_a", resume_label="v2")  # the date isn't part of this change
    assert refreshes(conn) == [first]

    store.set_profile("platform_a", profile_updated_on="2026-11-29")
    assert refreshes(conn) == [first, ("platform_a", "2026-11-29", "2026-11-29T16:00:00Z")]


def test_no_refresh_row_without_a_date_or_on_a_refused_change(store, conn):
    store.set_profile("platform_a", resume_label="v2")
    with pytest.raises(JobsError):
        store.set_profile("platform_a", profile_updated_on="2026-11-20", pay_low_cents=-1)
    assert refreshes(conn) == []
    store.set_profile("platform_a", profile_updated_on="2026-11-20")
    store.set_profile("platform_a", profile_updated_on=None)  # clearing it isn't a refresh
    assert len(refreshes(conn)) == 1


def test_refresh_is_checked_against_the_date_at_write_time(store, conn, monkeypatch):
    real = jobs_store.with_transaction

    def rival_saves_first(c, work, **kwargs):
        monkeypatch.setattr(jobs_store, "with_transaction", real)
        store.set_profile("platform_a", profile_updated_on="2026-11-20", resume_label="v2")
        return real(c, work, **kwargs)

    monkeypatch.setattr(jobs_store, "with_transaction", rival_saves_first)
    saved = store.set_profile("platform_a", profile_updated_on="2026-11-20")
    assert len(refreshes(conn)) == 1
    assert saved.resume_label == "v2"  # the other save's field isn't overwritten


def test_refresh_rules(store, clock):
    # Applied or later with no profile date yet: refresh due. Not applied: never.
    assert card(store, "platform_a").refresh_due is True
    assert card(store, "platform_c").refresh_due is False
    store.set_profile("platform_a", resume_label="v2", profile_updated_on="2026-11-29")
    assert card(store, "platform_a").refresh_due is False
    clock.now += timedelta(days=89)
    assert card(store, "platform_a").refresh_due is False
    clock.now += timedelta(days=1)
    assert card(store, "platform_a").refresh_due is True  # 90 days old


def test_refresh_when_resume_label_differs_from_master(store):
    store.set_profile("platform_a", resume_label="v1", profile_updated_on="2026-11-29")
    assert card(store, "platform_a").refresh_due is True


def test_reading_writes_nothing(store, conn):
    before = conn.total_changes
    store.platforms()
    store.due()
    store.projects()
    store.active_platform_names()
    assert conn.total_changes == before


# --- Opportunity log --------------------------------------------------------------------


def add(store, **overrides):
    fields = {
        "platform_id": "platform_a",
        "title": "Physics reasoning reviews",
        "pay_cents": 4500,
        "currency": "USD",
        "hours_per_week": 10,
    }
    fields.update(overrides)
    return store.add_project(**fields)


def test_add_project(store):
    p = add(store)
    assert (p.status, p.found_on, p.platform_name) == ("found", "2026-11-29", "Platform A")
    assert (p.pay_usd_cents, p.pay_cad_cents, p.flags) == (4500, None, [])


@pytest.mark.parametrize(
    "fields",
    [
        {"title": "  "},
        {"title": "x" * 81},
        {"pay_cents": 4500, "currency": None},
        {"pay_cents": None, "currency": "USD"},
        {"currency": "EUR"},
        {"pay_cents": -1},
        {"hours_per_week": 0},
        {"hours_per_week": 81},
    ],
)
def test_bad_project_fields(store, fields):
    with pytest.raises(JobsError):
        add(store, **fields)


def test_below_floor_flag(store):
    assert add(store, pay_cents=2500).flags == ["below_floor"]


def test_cad_pay_converts_at_the_rate(conn, clock):
    store = JobsStore(conn, SETTINGS, clock=clock, usd_rate=Decimal("1.40"))
    p = add(store, pay_cents=4500, currency="CAD")
    assert (p.pay_usd_cents, p.pay_cad_cents, p.flags) == (3214, 4500, [])
    usd = add(store, pay_cents=4000, currency="USD")
    assert (usd.pay_usd_cents, usd.pay_cad_cents) == (4000, 5600)


def test_cad_pay_without_a_rate_has_no_usd_and_no_flag(store):
    p = add(store, pay_cents=2000, currency="CAD")
    assert (p.pay_usd_cents, p.pay_cad_cents, p.flags) == (None, 2000, [])


def test_project_moves(store):
    p = add(store)
    assert store.set_project_status(p.id, "applied").status == "applied"
    assert store.set_project_status(p.id, "accepted").status == "accepted"  # skips assessment
    assert store.set_project_status(p.id, "active").status == "active"
    assert store.set_project_status(p.id, "ended").status == "ended"
    with pytest.raises(JobsConflict):
        store.set_project_status(p.id, "active")  # ended is final


def test_rejected_from_accepted_and_final(store):
    p = add(store)
    store.set_project_status(p.id, "accepted")
    assert store.set_project_status(p.id, "rejected").status == "rejected"
    with pytest.raises(JobsConflict):
        store.set_project_status(p.id, "applied")


@pytest.mark.parametrize(("start", "target"), [("active", "found"), ("active", "rejected")])
def test_illegal_moves(store, start, target):
    p = add(store)
    store.set_project_status(p.id, start)
    with pytest.raises(JobsConflict):
        store.set_project_status(p.id, target)


def test_unknown_project_and_status(store):
    with pytest.raises(JobsNotFound):
        store.set_project_status(999, "applied")
    p = add(store)
    with pytest.raises(JobsError):
        store.set_project_status(p.id, "interview")


def test_edit_project(store):
    p = add(store)
    after = store.edit_project(p.id, title="Chemistry reviews", hours_per_week=5)
    assert (after.title, after.hours_per_week, after.pay_cents) == ("Chemistry reviews", 5, 4500)
    cleared = store.edit_project(p.id, pay_cents=None, currency=None)
    assert (cleared.pay_cents, cleared.currency) == (None, None)
    with pytest.raises(JobsError):
        store.edit_project(p.id, status="active")


def test_project_order_open_first_then_finished(store):
    add(store, title="One")
    active = add(store, title="Two")
    store.set_project_status(active.id, "active")
    ended = add(store, title="Three")
    store.set_project_status(ended.id, "ended")
    add(store, title="Four")
    # Open ones in status order (found before active), newest first; then finished.
    assert [p.title for p in store.projects()] == ["Four", "One", "Two", "Three"]


def test_active_platform_names(store):
    p = add(store, platform_id="platform_b")
    assert store.active_platform_names() == []
    store.set_project_status(p.id, "active")
    add(store, platform_id="platform_b")  # a second, not active
    assert store.active_platform_names() == ["Platform B"]


def test_project_on_a_removed_platform_shows_its_id(conn, clock):
    JobsStore(conn, SETTINGS, clock=clock).add_project(
        platform_id="platform_c", title="X", pay_cents=None, currency=None, hours_per_week=None
    )
    [p] = JobsStore(conn, fewer_platforms(), clock=clock).projects()
    assert p.platform_name == "platform_c"


# --- The resume label comes from Flight School ------------------------------------------


def add_resume_version(conn, label):
    conn.execute(
        "INSERT INTO fs_resume_versions (label, snapshot_json, created_at) "
        "VALUES (?, '[]', '2026-11-01T15:00:00Z')",
        (label,),
    )


def test_settings_label_is_used_until_flight_school_has_a_version(store):
    assert store.current_resume_label() == "v2"


def test_flight_schools_newest_version_wins_over_the_settings_label(store, conn):
    add_resume_version(conn, "v1 Oct 2026")
    add_resume_version(conn, "v2 Nov 2026")
    assert store.current_resume_label() == "v2 Nov 2026"


def test_refresh_follows_flight_schools_version(store, conn):
    store.set_profile("platform_a", resume_label="v2", profile_updated_on="2026-11-29")
    assert card(store, "platform_a").refresh_due is False
    add_resume_version(conn, "v1 Nov 2026")
    assert card(store, "platform_a").refresh_due is True
    store.set_profile("platform_a", resume_label="v1 Nov 2026")
    assert card(store, "platform_a").refresh_due is False


def test_no_label_anywhere_means_no_label_nudge(conn, clock):
    bare = JobsStore(conn, replace(SETTINGS, master_resume_label=None), clock=clock)
    assert bare.current_resume_label() is None
    bare.set_profile("platform_a", resume_label="anything", profile_updated_on="2026-11-29")
    assert card(bare, "platform_a").refresh_due is False


# --- The weekly rule --------------------------------------------------------------------
# NOW is Sunday 2026-11-29; that week runs Monday 2026-11-23 to Sunday 2026-11-29.


def test_one_check_a_week_is_enough_for_every_counted_status(store, clock):
    for status in ("applied", "assessment", "onboarding", "active"):
        store.set_status("platform_a", status)
        c = card(store, "platform_a")
        assert (c.counts, c.due, c.checked_this_week) == (True, True, False)
        store.record_check("platform_a", "nothing")
        c = card(store, "platform_a")
        assert (c.due, c.checked_this_week) == (False, True)
        clock.now += timedelta(days=7)  # next week: due again


def test_a_sunday_check_counts_for_that_week_and_monday_starts_fresh(store, clock):
    store.record_check("platform_a", "nothing")
    assert card(store, "platform_a").due is False
    clock.now = datetime(2026, 11, 30, 15, 0, tzinfo=UTC)  # Monday: a new week
    assert card(store, "platform_a").due is True


def test_only_counted_statuses_count(store):
    store.set_status("platform_a", "paused")
    store.record_check("platform_a", "nothing")
    store.set_status("platform_b", "rejected")
    flags = {c.id: (c.counts, c.due) for c in store.platforms()}
    assert flags == {
        "platform_a": (False, False),
        "platform_b": (False, False),
        "platform_c": (False, False),
    }
    assert store.due_count() == 0


def test_paused_stays_a_monthly_check(store, clock):
    store.set_status("platform_a", "paused")
    assert card(store, "platform_a").due is False
    clock.now += timedelta(days=29)
    assert card(store, "platform_a").due is False
    clock.now += timedelta(days=1)
    assert card(store, "platform_a").due is True


def test_moving_to_applied_mid_week_joins_the_goal_at_once(store):
    c = store.set_status("platform_c", "applied")
    assert (c.counts, c.due) == (True, True)
    assert store.week_summary()["counted"] == 3


def test_week_days_mark_the_days_checked(store, clock):
    clock.now = datetime(2026, 11, 24, 15, 0, tzinfo=UTC)  # Tuesday
    store.record_check("platform_a", "found")
    clock.now = datetime(2026, 11, 27, 15, 0, tzinfo=UTC)  # Friday
    store.record_check("platform_a", "nothing")
    c = card(store, "platform_a")
    assert c.week_days == [False, True, False, False, True, False, False]
    assert (c.checks_total, c.finds_total) == (2, 1)


def test_active_projects_are_counted_per_platform(store):
    p = store.add_project(
        platform_id="platform_a", title="One", pay_cents=None, currency=None, hours_per_week=None
    )
    store.set_project_status(p.id, "active")
    store.add_project(
        platform_id="platform_a", title="Two", pay_cents=None, currency=None, hours_per_week=None
    )
    assert card(store, "platform_a").active_projects == 1
    assert card(store, "platform_b").active_projects == 0


def test_week_summary_counts_and_six_week_history(store, clock):
    summary = store.week_summary()
    assert (summary["week_start"], summary["counted"], summary["checked"]) == ("2026-11-23", 2, 0)
    assert len(summary["history"]) == 6 and summary["history"][-1]["week_start"] == "2026-11-23"
    store.record_check("platform_a", "nothing")  # this week
    clock.now = datetime(2026, 11, 17, 15, 0, tzinfo=UTC)  # two weeks earlier
    store.record_check("platform_a", "nothing")
    store.record_check("platform_b", "nothing")
    clock.now = NOW
    h = store.week_summary()["history"]
    assert [(w["week_start"], w["checked"]) for w in h[-3:]] == [
        ("2026-11-09", 0),
        ("2026-11-16", 2),
        ("2026-11-23", 1),
    ]
    assert all(w["checked"] <= w["counted"] for w in h)


def test_old_check_days_settings_still_work(conn, clock):
    old = JobsSettings(
        **{**SETTINGS.__dict__, "check_days": {**DEFAULT_CHECK_DAYS, "active": 3, "applied": 3}}
    )
    s = JobsStore(conn, old, clock=clock)
    s.record_check("platform_a", "nothing")
    clock.now += timedelta(days=3)  # Wednesday of the next week: a new week, due again
    assert next(c for c in s.platforms() if c.id == "platform_a").due is True


# --- Open is the check, undo, remove a just-logged project -------------------------------


def test_open_checks_once_a_week(store, conn):
    after, check_id = store.open_check("platform_a")
    assert check_id is not None and after.checked_this_week and after.due is False
    again, second = store.open_check("platform_a")
    assert second is None and again.checks_total == 1
    assert conn.execute("SELECT count(*) FROM platform_checks").fetchone()[0] == 1


def test_open_does_not_check_a_platform_that_does_not_count(store):
    card_c, check_id = store.open_check("platform_c")  # not applied
    assert check_id is None and card_c.checks_total == 0
    store.set_status("platform_a", "paused")
    _card, paused_id = store.open_check("platform_a")
    assert paused_id is None


def test_open_unknown_platform(store):
    with pytest.raises(JobsNotFound):
        store.open_check("nope")


def test_undo_puts_the_platform_back_to_check_and_open_records_again(store):
    _card, check_id = store.open_check("platform_a")
    undone = store.undo_check(check_id)
    assert (undone.checked_this_week, undone.due, undone.checks_total) == (False, True, 0)
    assert undone.week_days == [False] * 7 and undone.last_checked_at is None
    assert store.week_summary()["checked"] == 0
    _card, again = store.open_check("platform_a")
    assert again is not None and again != check_id


def test_undo_leaves_the_hit_rate(store):
    store.record_check("platform_a", "found")
    _card, check_id = store.open_check("platform_b")
    store.undo_check(check_id)
    c = card(store, "platform_a")
    assert (c.checks_total, c.finds_total) == (1, 1)


def test_undo_twice_or_unknown_is_refused(store):
    _card, check_id = store.open_check("platform_a")
    store.undo_check(check_id)
    with pytest.raises(JobsConflict):
        store.undo_check(check_id)
    with pytest.raises(JobsNotFound):
        store.undo_check(999)


def project(store, **overrides):
    values = {
        "platform_id": "platform_a",
        "title": "Example project",
        "pay_cents": None,
        "currency": None,
        "hours_per_week": None,
    }
    values.update(overrides)
    return store.add_project(**values)


def test_remove_a_just_logged_project(store):
    p = project(store)
    store.remove_project(p.id)
    assert store.projects() == []
    with pytest.raises(JobsNotFound):  # a removed project is gone as far as the app can tell
        store.remove_project(p.id)


def test_only_a_found_project_can_be_removed(store):
    p = project(store)
    store.set_project_status(p.id, "applied")
    with pytest.raises(JobsConflict):
        store.remove_project(p.id)
    with pytest.raises(JobsNotFound):
        store.remove_project(999)
    assert [x.id for x in store.projects()] == [p.id]


def test_a_find_after_open_upgrades_that_weeks_check(store, conn):
    store.open_check("platform_a")
    after = store.record_check("platform_a", "found")
    assert (after.checks_total, after.finds_total) == (1, 1)
    assert conn.execute("SELECT outcome FROM platform_checks").fetchall() == [("found",)]


def test_a_find_without_a_check_this_week_adds_a_found_check(store, conn):
    after = store.record_check("platform_a", "found")
    assert (after.checks_total, after.finds_total) == (1, 1)
    assert conn.execute("SELECT count(*) FROM platform_checks").fetchone()[0] == 1


def test_due_count_ignores_a_paused_platform_that_is_due(store, clock):
    store.set_status("platform_a", "paused")
    clock.now = datetime(2026, 12, 30, 15, 0, tzinfo=UTC)  # long past its monthly check
    assert card(store, "platform_a").due is True
    assert "platform_a" not in [c.id for c in store.due()]
    assert store.due_count() == len(store.due())


def test_a_check_that_found_something_cannot_be_undone(store):
    check_id = store.open_check("platform_a")[1]
    store.record_check("platform_a", "found")
    with pytest.raises(JobsConflict):
        store.undo_check(check_id)
