"""Belt events: which data rocket routes fired (src/aicity/belt_events.py).

A belt event is only an id, a route and a time. These tests also prove nothing from a
record (title, pay, platform, proposal text) reaches the table or the API reply.
Every title, platform and proposal here is made up.
"""

import shutil
import sqlite3
from datetime import UTC, datetime, timedelta
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from aicity import config
from aicity.belt_events import BeltEventStore
from aicity.db import DbKind, db_path, open_database
from aicity.flight_store import FlightConflict, FlightStore
from aicity.jobs_settings import DEFAULT_CHECK_DAYS, JobPlatform, JobsSettings
from aicity.jobs_store import JobsError, JobsStore
from aicity.main import create_app
from aicity.tasks import TaskStore

APP_URL = "http://127.0.0.1:8765"
EXAMPLE_SETTINGS = Path(__file__).resolve().parents[1] / "settings.example.toml"
NOW = datetime(2026, 12, 2, 15, 0, tzinfo=UTC)
SECRET_TITLE = "Zebra Quarry Audit"
SECRET_PLATFORM = "Platform Zed"
SECRET_TEXT = "Wrangled velociraptor spreadsheets"
JOBS = JobsSettings(
    pay_floor_usd=30,
    pay_preferred_usd=40,
    master_resume_label="v2",
    check_days=dict(DEFAULT_CHECK_DAYS),
    platforms=(JobPlatform("platform_zed", SECRET_PLATFORM, "https://example.com/z", "active"),),
)


@pytest.fixture
def conn(tmp_path):
    c = open_database(tmp_path / "sample.db", DbKind.SAMPLE)
    yield c
    c.close()


@pytest.fixture
def events(conn):
    return BeltEventStore(conn, lambda: NOW)


@pytest.fixture
def flight(conn):
    return FlightStore(
        conn, TaskStore(conn, stale_after_days=7, clock=lambda: NOW), clock=lambda: NOW
    )


@pytest.fixture
def jobs(conn):
    return JobsStore(conn, JOBS, clock=lambda: NOW)


def resume_change(text=SECRET_TEXT, action="add"):
    item = None if action == "add" else 1
    return {
        "kind": "resume_change",
        "payload": {"section": "Experience", "action": action, "item": item, "text": text},
    }


def routes(conn):
    return [r[0] for r in conn.execute("SELECT route FROM belt_events ORDER BY id")]


# --- The store ----------------------------------------------------------------------


def test_record_returns_ids_and_after_gives_only_id_and_route(events):
    first = events.record("career>jobs")
    second = events.record("jobs>finance")
    assert (first, second) == (1, 2)
    assert events.after(0) == [
        {"id": 1, "route": "career>jobs"},
        {"id": 2, "route": "jobs>finance"},
    ]
    assert events.after(1) == [{"id": 2, "route": "jobs>finance"}]
    assert events.latest_id() == 2


def test_latest_id_is_zero_when_empty(events):
    assert events.latest_id() == 0
    assert events.after(0) == []


def test_after_gives_at_most_20_oldest_first(events):
    for _ in range(25):
        events.record("career>jobs")
    page = events.after(0)
    assert [e["id"] for e in page] == list(range(1, 21))
    assert [e["id"] for e in events.after(20)] == [21, 22, 23, 24, 25]
    assert len(events.after(0, limit=3)) == 3


def test_an_unknown_route_is_refused(conn, events):
    with pytest.raises(sqlite3.IntegrityError):
        events.record("career>moon")
    assert events.latest_id() == 0


def test_the_table_holds_only_id_route_and_time(conn):
    cols = [r[1] for r in conn.execute("PRAGMA table_info(belt_events)")]
    assert cols == ["id", "route", "at"]


# --- The two hooks ------------------------------------------------------------------


def test_approving_a_resume_change_records_one_event(conn, flight):
    [pid] = flight.add_proposals("2026-11", [resume_change()])
    flight.decide(pid, "accept")
    assert routes(conn) == ["career>jobs"]


def test_editing_and_approving_a_resume_change_records_one_event(conn, flight):
    [pid] = flight.add_proposals("2026-11", [resume_change()])
    flight.decide(pid, "edit", resume_change("Reworded line")["payload"])
    assert routes(conn) == ["career>jobs"]


def test_rejecting_a_resume_change_records_none(conn, flight):
    [pid] = flight.add_proposals("2026-11", [resume_change()])
    flight.decide(pid, "reject")
    assert routes(conn) == []


def test_approving_a_non_resume_proposal_records_none(conn, flight):
    skill = {
        "kind": "new_skill",
        "payload": {
            "name": "Design review",
            "category": 1,
            "level": 2,
            "related": [],
            "competencies": ["1.9"],
        },
    }
    [pid] = flight.add_proposals("2026-11", [skill])
    flight.decide(pid, "accept")
    assert routes(conn) == []


def test_a_failing_approval_records_nothing(conn, flight):
    # No resume is imported, so a replace can't be applied and the whole decision undoes.
    [pid] = flight.add_proposals("2026-11", [resume_change(action="replace")])
    with pytest.raises(FlightConflict):
        flight.decide(pid, "accept")
    assert routes(conn) == []
    assert conn.execute("SELECT status FROM fs_proposals").fetchone()[0] == "pending"


def test_adding_a_project_records_one_event(conn, jobs):
    jobs.add_project(
        platform_id="platform_zed",
        title=SECRET_TITLE,
        pay_cents=4500,
        currency="USD",
        hours_per_week=5,
    )
    assert routes(conn) == ["jobs>finance"]


def test_a_refused_project_records_nothing(conn, jobs):
    with pytest.raises(JobsError):
        jobs.add_project(
            platform_id="platform_zed",
            title="",
            pay_cents=4500,
            currency="USD",
            hours_per_week=5,
        )
    assert routes(conn) == []


# --- The endpoint ---------------------------------------------------------------------


@pytest.fixture
def app(tmp_path, monkeypatch):
    monkeypatch.setenv(config.DATA_DIR_ENV, str(tmp_path))
    (tmp_path / "settings").mkdir()
    shutil.copy(EXAMPLE_SETTINGS, tmp_path / "settings" / "settings.toml")
    app = create_app(dev=False)
    app.state.clock = lambda: NOW
    app.state.db_kind = DbKind.SAMPLE
    return app


@pytest.fixture
def client(app):
    return TestClient(app, base_url=APP_URL, headers={"origin": APP_URL})


def store_for(kind):
    conn = open_database(db_path(kind), kind)
    return conn, BeltEventStore(conn, lambda: NOW + timedelta(seconds=1))


def test_endpoint_returns_only_id_and_route(client):
    conn, _store = store_for(DbKind.SAMPLE)
    flight = FlightStore(
        conn, TaskStore(conn, stale_after_days=7, clock=lambda: NOW), clock=lambda: NOW
    )
    [pid] = flight.add_proposals("2026-11", [resume_change()])
    flight.decide(pid, "accept")
    JobsStore(conn, JOBS, clock=lambda: NOW).add_project(
        platform_id="platform_zed",
        title=SECRET_TITLE,
        pay_cents=987654,
        currency="USD",
        hours_per_week=5,
    )
    conn.close()
    reply = client.get("/api/belt/events?after=0&mode=sample")
    assert reply.status_code == 200
    body = reply.json()
    assert set(body) == {"events", "latest", "mode"}
    assert body["mode"] == "sample"
    assert body["latest"] == 2
    assert body["events"] == [
        {"id": 1, "route": "career>jobs"},
        {"id": 2, "route": "jobs>finance"},
    ]
    for event in body["events"]:
        assert set(event) == {"id", "route"}
    for secret in (SECRET_TITLE, SECRET_PLATFORM, SECRET_TEXT, "987654", "pay", "title"):
        assert secret not in reply.text


def test_endpoint_pages_with_after_and_20_at_most(client):
    conn, store = store_for(DbKind.SAMPLE)
    for _ in range(23):
        store.record("jobs>finance")
    conn.close()
    first = client.get("/api/belt/events?after=0").json()
    assert len(first["events"]) == 20
    assert first["latest"] == 23
    rest = client.get("/api/belt/events?after=20").json()
    assert [e["id"] for e in rest["events"]] == [21, 22, 23]
    assert client.get("/api/belt/events?after=23").json() == {
        "events": [],
        "latest": 23,
        "mode": "sample",
    }


def test_endpoint_after_defaults_to_zero_and_rejects_bad_values(client):
    assert client.get("/api/belt/events").json() == {
        "events": [],
        "latest": 0,
        "mode": "sample",
    }
    assert client.get("/api/belt/events?after=-1").status_code == 422
    assert client.get("/api/belt/events?after=abc").status_code == 422


def test_sample_and_personal_read_their_own_databases(app, client):
    sconn, sample = store_for(DbKind.SAMPLE)
    sample.record("career>jobs")
    sconn.close()
    pconn, personal = store_for(DbKind.PERSONAL)
    personal.record("jobs>finance")
    personal.record("jobs>finance")
    pconn.close()
    app.state.db_kind = DbKind.SAMPLE
    assert client.get("/api/belt/events?mode=sample").json() == {
        "events": [{"id": 1, "route": "career>jobs"}],
        "latest": 1,
        "mode": "sample",
    }
    app.state.db_kind = DbKind.PERSONAL
    body = client.get("/api/belt/events?mode=personal").json()
    assert [e["route"] for e in body["events"]] == ["jobs>finance", "jobs>finance"]
    assert body["latest"] == 2


def test_a_huge_cursor_is_refused_cleanly_and_the_error_leaks_nothing(client):
    conn, _store = store_for(DbKind.SAMPLE)
    flight = FlightStore(
        conn, TaskStore(conn, stale_after_days=7, clock=lambda: NOW), clock=lambda: NOW
    )
    [pid] = flight.add_proposals("2026-11", [resume_change()])
    flight.decide(pid, "accept")
    JobsStore(conn, JOBS, clock=lambda: NOW).add_project(
        platform_id="platform_zed",
        title=SECRET_TITLE,
        pay_cents=987654,
        currency="USD",
        hours_per_week=5,
    )
    conn.close()
    for bad in ("99999999999999999999", "-1", "abc"):
        reply = client.get(f"/api/belt/events?after={bad}")
        assert reply.status_code == 422
        for secret in (SECRET_TITLE, SECRET_PLATFORM, SECRET_TEXT, "987654"):
            assert secret not in reply.text


def test_reply_names_the_server_mode_whatever_the_page_asked(app, client):
    """The page's cached mode can lag a server-side switch: the reply says which database it read."""
    app.state.db_kind = DbKind.PERSONAL
    assert client.get("/api/belt/events?mode=sample").json()["mode"] == "personal"
    app.state.db_kind = DbKind.SAMPLE
    assert client.get("/api/belt/events?mode=personal").json()["mode"] == "sample"
