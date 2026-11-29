"""Tests for Flight School's web routes (src/aicity/flight_routes.py).

Each test gets a temporary data folder with the example settings (plus a [career]
section), a fake clock and a fake Touch ID.
"""

import shutil
import sqlite3
from datetime import UTC, datetime
from pathlib import Path

import pytest
from fastapi import Request
from fastapi.testclient import TestClient

from aicity import config, flight_routes
from aicity.db import DatabaseError, DbKind, db_path, open_database
from aicity.flight_store import FlightStore
from aicity.main import create_app
from aicity.mode import OwnerCheck
from aicity.tasks import TaskStore

APP_URL = "http://127.0.0.1:8765"
EXAMPLE_SETTINGS = Path(__file__).resolve().parents[1] / "settings.example.toml"
NOW = datetime(2026, 11, 29, 15, 0, tzinfo=UTC)
CAREER_BLOCK = "[career]\nreminder_day = 1\n"
NO_COUNTS = {"text": None, "ready": None, "total": 34}


def _app(tmp_path, monkeypatch, kind=DbKind.PERSONAL, career=CAREER_BLOCK, ask=None):
    monkeypatch.setenv(config.DATA_DIR_ENV, str(tmp_path))
    (tmp_path / "settings").mkdir(exist_ok=True)
    target = tmp_path / "settings" / "settings.toml"
    shutil.copy(EXAMPLE_SETTINGS, target)
    if career:
        target.write_text(target.read_text() + "\n" + career)
    app = create_app(dev=False, ask=ask or (lambda: OwnerCheck.CONFIRMED))
    app.state.clock = lambda: NOW
    app.state.db_kind = kind
    return app


def _client(app) -> TestClient:
    return TestClient(app, base_url=APP_URL, headers={"origin": APP_URL})


@pytest.fixture
def personal_client(tmp_path, monkeypatch):
    return _client(_app(tmp_path, monkeypatch))


@pytest.fixture
def sample_client(tmp_path, monkeypatch):
    return _client(_app(tmp_path, monkeypatch, kind=DbKind.SAMPLE))


# --- The lock -----------------------------------------------------------------------


def test_unlock_in_sample_mode_returns_no_key(tmp_path, monkeypatch):
    def never() -> OwnerCheck:
        raise AssertionError("Sample mode must not ask for Touch ID")

    c = _client(_app(tmp_path, monkeypatch, kind=DbKind.SAMPLE, ask=never))
    response = c.post("/api/career/unlock")
    assert response.status_code == 200
    assert response.json() == {"key": None}


def test_unlock_in_personal_mode_returns_a_key(personal_client):
    response = personal_client.post("/api/career/unlock")
    assert response.status_code == 200
    key = response.json()["key"]
    assert isinstance(key, str) and len(key) >= 32
    assert personal_client.app.state.career_lock.allows(key)


def test_unlock_declined_gives_no_key(tmp_path, monkeypatch):
    c = _client(_app(tmp_path, monkeypatch, ask=lambda: OwnerCheck.DECLINED))
    response = c.post("/api/career/unlock")
    assert response.status_code == 403
    assert response.json() == {"detail": "Touch ID didn't confirm. Flight School stays locked."}


def test_unlock_from_another_website_never_asks(tmp_path, monkeypatch):
    asked = []

    def ask() -> OwnerCheck:
        asked.append(True)
        return OwnerCheck.CONFIRMED

    c = _client(_app(tmp_path, monkeypatch, ask=ask))
    response = c.post("/api/career/unlock", headers={"origin": "https://example.com"})
    assert response.status_code == 403
    assert response.json() == {"detail": "Request not from the app's own page."}
    assert asked == []


def _with_probe(monkeypatch, handler):
    """Put a temporary GET on the real keyed router; monkeypatch removes it afterwards.

    Must run before the app is built: including a router copies its routes.
    """
    monkeypatch.setattr(flight_routes.router, "routes", list(flight_routes.router.routes))
    flight_routes.router.add_api_route("/probe", handler, methods=["GET"])


def _label(request: Request) -> dict:
    with flight_routes._open(request) as store:
        row = store.conn.execute("SELECT value FROM meta WHERE key = 'db_kind'").fetchone()
    return {"database": row[0]}


def test_keyed_router_refuses_without_the_key(tmp_path, monkeypatch):
    _with_probe(monkeypatch, _label)
    c = _client(_app(tmp_path, monkeypatch))
    old_key = c.post("/api/career/unlock").json()["key"]
    key = c.post("/api/career/unlock").json()["key"]  # a newer key replaces the old one
    vault_key = c.post("/api/vault/unlock").json()["key"]
    jobs_key = c.post("/api/jobs/unlock").json()["key"]
    for headers in (
        {},
        {"X-Career-Key": old_key},
        {"X-Career-Key": "made-up"},
        {"X-Career-Key": vault_key},
        {"X-Career-Key": jobs_key},
        {"X-Jobs-Key": key},
    ):
        response = c.get("/api/career/probe", headers=headers)
        assert response.status_code == 403, headers
        assert response.json() == {"detail": "Flight School is locked."}
    response = c.get("/api/career/probe", headers={"X-Career-Key": key})
    assert response.status_code == 200
    assert response.json() == {"database": "personal"}


def test_keyed_router_needs_no_key_in_sample_mode(tmp_path, monkeypatch):
    _with_probe(monkeypatch, _label)
    c = _client(_app(tmp_path, monkeypatch, kind=DbKind.SAMPLE))
    response = c.get("/api/career/probe")
    assert response.status_code == 200
    assert response.json() == {"database": "sample"}


def test_a_mode_switch_mid_request_cant_skip_the_key(tmp_path, monkeypatch):
    """Checked as Sample (no key), so it must open Sample even if the mode then changes."""

    def switch_then_open(request: Request) -> dict:
        request.app.state.db_kind = DbKind.PERSONAL
        return _label(request)

    _with_probe(monkeypatch, switch_then_open)
    c = _client(_app(tmp_path, monkeypatch, kind=DbKind.SAMPLE))
    assert c.get("/api/career/probe").json() == {"database": "sample"}


def test_only_unlock_and_badge_are_open(tmp_path, monkeypatch):
    """A new keyed /api/career route belongs here too, with a test that it needs the key."""
    app = _app(tmp_path, monkeypatch)
    found = {
        (method, path)
        for path, ops in app.openapi()["paths"].items()
        if path.startswith("/api/career")
        for method in ops
    }
    assert found == {("post", "/api/career/unlock"), ("get", "/api/career/badge")}


# --- Badge --------------------------------------------------------------------------


def test_badge_needs_no_key_and_shows_counts(personal_client):
    response = personal_client.get("/api/career/badge")
    assert response.status_code == 200
    assert response.json() == {"text": "Log due", "ready": 0, "total": 34}


def _ready_example(client, kind=DbKind.PERSONAL) -> None:
    """Last month done, with one ready example (made through the real store)."""
    client.get("/api/career/badge")  # creates the database
    conn = open_database(db_path(kind), kind)
    try:
        tasks = TaskStore(conn, stale_after_days=7, clock=lambda: NOW)
        store = FlightStore(conn, tasks, clock=lambda: NOW)
        payload = {"competency": "2.1", "situation": "S", "action": "A", "outcome": "O"}
        [pid] = store.add_proposals("2026-10", [{"kind": "example", "payload": payload}])
        store.decide(pid, "accept")
        [example] = store.examples()
        store.set_example_status(example["id"], "ready")
    finally:
        conn.close()


def test_badge_counts_ready_and_goes_quiet_once_last_month_is_done(personal_client):
    _ready_example(personal_client)
    assert personal_client.get("/api/career/badge").json() == {
        "text": None,
        "ready": 1,
        "total": 34,
    }


def test_badge_is_quiet_before_the_reminder_day(tmp_path, monkeypatch):
    app = _app(tmp_path, monkeypatch, career="[career]\nreminder_day = 3\n")
    app.state.clock = lambda: datetime(2026, 12, 2, 15, 0, tzinfo=UTC)
    c = _client(app)
    assert c.get("/api/career/badge").json() == {"text": None, "ready": 0, "total": 34}
    app.state.clock = lambda: datetime(2026, 12, 3, 15, 0, tzinfo=UTC)
    assert c.get("/api/career/badge").json()["text"] == "Log due"


def test_sample_badge_uses_day_one_and_never_reads_settings(tmp_path, monkeypatch):
    app = _app(tmp_path, monkeypatch, kind=DbKind.SAMPLE)
    (tmp_path / "settings" / "settings.toml").write_text("this is [not toml")
    days = []
    real = flight_routes.log_due

    def spy(conn, today, reminder_day):
        days.append(reminder_day)
        return real(conn, today, reminder_day)

    monkeypatch.setattr(flight_routes, "log_due", spy)
    response = _client(app).get("/api/career/badge")
    assert response.status_code == 200
    assert days == [1]
    body = response.json()
    assert body["total"] == 34
    assert isinstance(body["ready"], int)
    assert body["text"] in ("Log due", None)  # which one depends on the Sample data


def test_badge_without_a_career_section(tmp_path, monkeypatch):
    c = _client(_app(tmp_path, monkeypatch, career=None))
    response = c.get("/api/career/badge")
    assert response.status_code == 200
    assert response.json() == NO_COUNTS


def test_badge_never_fails_on_broken_settings(tmp_path, monkeypatch):
    app = _app(tmp_path, monkeypatch)
    (tmp_path / "settings" / "settings.toml").write_text("this is [not toml")
    response = _client(app).get("/api/career/badge")
    assert response.status_code == 200
    assert response.json() == NO_COUNTS


@pytest.mark.parametrize(
    "error",
    [sqlite3.OperationalError("no such table: fs_months"), DatabaseError("x"), OSError("x")],
)
@pytest.mark.parametrize("broken", ["open_database", "log_due"])
def test_badge_never_fails_on_a_database_problem(personal_client, monkeypatch, error, broken):
    def fail(*_args, **_kwargs):
        raise error

    monkeypatch.setattr(flight_routes, broken, fail)
    response = personal_client.get("/api/career/badge")
    assert response.status_code == 200
    assert response.json() == NO_COUNTS
