"""Tests for Flight School's web routes (src/aicity/flight_routes.py).

Each test gets a temporary data folder with the example settings (plus a [career]
section), a fake clock and a fake Touch ID.
"""

import json
import shutil
import sqlite3
import time
from contextlib import contextmanager
from datetime import UTC, datetime
from io import BytesIO
from pathlib import Path
from types import SimpleNamespace

import httpx
import pytest
from docx import Document
from fastapi.routing import iter_route_contexts
from fastapi.testclient import TestClient

from aicity import config, flight_context, flight_routes
from aicity.competencies import LIMITS, competency
from aicity.db import (
    DatabaseError,
    DbKind,
    db_path,
    load_migrations,
    open_database,
    schema_version,
)
from aicity.flight_local import OLLAMA_URL
from aicity.flight_resume import Section, confirm_import
from aicity.flight_store import FlightStore
from aicity.main import create_app
from aicity.mode import OwnerCheck
from aicity.sample_data import seed_sample_database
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


EXPERIENCE = "/api/career/experience"
# Made-up dates. NOW is 2026-11-29: 20 whole months from the 2025-03-10 start.
EXPERIENCE_BLOCK = (
    "[career]\nexperience_start = 2025-03-10\nexperience_months = 36\n"
    "experience_paused_months = 3\n"
)
SAMPLE_EXPERIENCE = {"months": 6, "target": 24}
NO_EXPERIENCE = {"months": None, "target": 24}


def test_keyed_router_refuses_without_the_key(tmp_path, monkeypatch):
    c = _client(_app(tmp_path, monkeypatch, career=EXPERIENCE_BLOCK))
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
        response = c.get(EXPERIENCE, headers=headers)
        assert response.status_code == 403, headers
        assert response.json() == {"detail": "Flight School is locked."}
    response = c.get(EXPERIENCE, headers={"X-Career-Key": key})
    assert response.status_code == 200
    assert response.json() == {"months": 17, "target": 36}


def test_sample_experience_is_invented_and_never_reads_settings(tmp_path, monkeypatch):
    app = _app(tmp_path, monkeypatch, kind=DbKind.SAMPLE, career=EXPERIENCE_BLOCK)

    def never(*_args, **_kwargs):
        raise AssertionError("Sample mode must not read the settings")

    monkeypatch.setattr(flight_routes, "load_settings", never)
    response = _client(app).get(EXPERIENCE)  # no key in Sample mode
    assert response.status_code == 200
    assert response.json() == SAMPLE_EXPERIENCE


def test_a_mode_switch_mid_request_cant_skip_the_key(tmp_path, monkeypatch):
    """Checked as Sample (no key), so it must answer as Sample even if the mode then changes."""
    app = _app(tmp_path, monkeypatch, kind=DbKind.SAMPLE, career=EXPERIENCE_BLOCK)

    def switching_clock() -> datetime:  # read by the route, after the key check
        app.state.db_kind = DbKind.PERSONAL
        return NOW

    app.state.clock = switching_clock
    assert _client(app).get(EXPERIENCE).json() == SAMPLE_EXPERIENCE
    assert app.state.db_kind == DbKind.PERSONAL  # the switch really happened


@pytest.mark.parametrize("career", [None, CAREER_BLOCK], ids=["no-career-section", "no-start-date"])
def test_experience_without_a_start_date(tmp_path, monkeypatch, career):
    c = _client(_app(tmp_path, monkeypatch, career=career))
    key = c.post("/api/career/unlock").json()["key"]
    response = c.get(EXPERIENCE, headers={"X-Career-Key": key})
    assert response.status_code == 200
    assert response.json() == NO_EXPERIENCE


@pytest.mark.parametrize(
    "content",
    [
        b"this is [not toml",
        b"# caf\xe9\n",
        b"x = " + b"[" * 100_000 + b"]" * 100_000,
        b"x = " + b"1" * 5000,
        None,
        "a-folder",
    ],
    ids=["not-toml", "not-utf8", "too-deep", "huge-number", "missing", "not-a-file"],
)
def test_experience_never_fails_on_unreadable_settings(tmp_path, monkeypatch, content):
    c = _client(_app(tmp_path, monkeypatch, career=EXPERIENCE_BLOCK))
    key = c.post("/api/career/unlock").json()["key"]
    target = tmp_path / "settings" / "settings.toml"
    target.unlink()
    if content == "a-folder":
        target.mkdir()
    elif content is not None:
        target.write_bytes(content)
    response = c.get(EXPERIENCE, headers={"X-Career-Key": key})
    assert response.status_code == 200
    assert response.json() == NO_EXPERIENCE


@pytest.fixture
def toronto_clock():
    """Put the process on Toronto time, then back, so a UTC machine tells the two apart."""
    with pytest.MonkeyPatch.context() as patch:
        patch.setenv("TZ", "America/Toronto")
        time.tzset()
        yield
    time.tzset()  # after the context has put TZ back


def test_experience_counts_by_the_macs_local_date(tmp_path, monkeypatch, toronto_clock):
    app = _app(tmp_path, monkeypatch, career=EXPERIENCE_BLOCK)
    # 03:00 UTC on the due day (the 10th) is still the 9th in Toronto.
    app.state.clock = lambda: datetime(2026, 11, 10, 3, 0, tzinfo=UTC)
    c = _client(app)
    key = c.post("/api/career/unlock").json()["key"]
    response = c.get(EXPERIENCE, headers={"X-Career-Key": key})
    assert response.json() == {"months": 16, "target": 36}  # 19 whole months, less 3 paused


def _career_routes(app) -> set[tuple[str, str]]:
    """Every /api/career route the app has, including ones hidden from the API listing."""
    return {
        (method, route.path)
        for route in iter_route_contexts(app.routes)
        if (route.path or "").startswith("/api/career")
        for method in route.methods or {"ANY"}
    }


OPEN_ROUTES = {("POST", "/api/career/unlock"), ("GET", "/api/career/badge")}
WEB = "/api/career/web"
OVERVIEW = "/api/career/overview"
SEND = "/api/career/recommendations/{}/send"
LOG = "/api/career/log"
LOG_DRAFT = "/api/career/log/draft"
DECIDE = "/api/career/log/proposals/{}"
LOG_POINTS = "/api/career/log/points"
ANALYSE = "/api/career/log/analyse"
COMPETENCY_LIST = "/api/career/competencies"
EXAMPLE = "/api/career/examples/{}"
EXAMPLE_STATUS = "/api/career/examples/{}/status"
ARCHIVE = "/api/career/archive"
ARCHIVE_MONTH = "/api/career/archive/{}"
STUDY = "/api/career/study"
STUDY_TARGET = "/api/career/study/target"
KEYED_ROUTES = {
    ("GET", STUDY),
    ("POST", STUDY),
    ("PUT", STUDY_TARGET),
    ("GET", "/api/career/resume"),
    ("GET", "/api/career/resume/export"),
    ("GET", ARCHIVE),
    ("GET", ARCHIVE_MONTH.format("{month}")),
    ("GET", COMPETENCY_LIST),
    ("GET", EXAMPLE.format("{example_id}")),
    ("PUT", EXAMPLE.format("{example_id}")),
    ("POST", EXAMPLE_STATUS.format("{example_id}")),
    ("POST", ANALYSE),
    ("POST", LOG_POINTS),
    ("GET", LOG),
    ("PUT", LOG_DRAFT),
    ("POST", DECIDE.format("{proposal_id}")),
    ("GET", EXPERIENCE),
    ("GET", WEB),
    ("GET", OVERVIEW),
    ("POST", SEND.format("{rec_id}")),
}


def test_only_unlock_and_badge_are_open(tmp_path, monkeypatch):
    """A new keyed /api/career route belongs in KEYED_ROUTES; each is called without a key."""
    app = _app(tmp_path, monkeypatch)
    assert _career_routes(app) == OPEN_ROUTES | KEYED_ROUTES
    c = _client(app)
    for method, path in sorted(_career_routes(app) - OPEN_ROUTES):
        response = c.request(method, path)
        assert response.status_code == 403, (method, path)
        assert response.json() == {"detail": "Flight School is locked."}


def test_the_route_guard_sees_hidden_routes(tmp_path, monkeypatch):
    app = _app(tmp_path, monkeypatch)
    app.add_api_route("/api/career/hidden", lambda: None, include_in_schema=False)
    assert _career_routes(app) == OPEN_ROUTES | KEYED_ROUTES | {("GET", "/api/career/hidden")}


# --- Opening the store --------------------------------------------------------------


@pytest.mark.parametrize("fails", [False, True], ids=["normal", "error"])
def test_open_closes_its_connection(tmp_path, monkeypatch, fails):
    app = _app(tmp_path, monkeypatch, kind=DbKind.SAMPLE)
    request = SimpleNamespace(app=app, state=SimpleNamespace())
    held = []

    def use() -> None:
        with flight_routes._open(request) as store:
            held.append(store.conn)
            assert store.conn.execute("SELECT 1").fetchone() == (1,)
            if fails:
                raise KeyError("boom")

    if fails:
        with pytest.raises(KeyError):
            use()
    else:
        use()
    with pytest.raises(sqlite3.ProgrammingError, match="closed database"):
        held[0].execute("SELECT 1")


@pytest.mark.parametrize(
    ("checked", "now"),
    [(DbKind.PERSONAL, DbKind.SAMPLE), (DbKind.SAMPLE, DbKind.PERSONAL)],
)
def test_open_uses_the_mode_the_request_was_checked_under(tmp_path, monkeypatch, checked, now):
    app = _app(tmp_path, monkeypatch, kind=now)
    request = SimpleNamespace(app=app, state=SimpleNamespace(db_kind=checked))
    with flight_routes._open(request) as store:
        row = store.conn.execute("SELECT value FROM meta WHERE key = 'db_kind'").fetchone()
    assert row == (checked.value,)


# --- Badge --------------------------------------------------------------------------


def test_badge_never_carries_the_experience_months(tmp_path, monkeypatch):
    c = _client(_app(tmp_path, monkeypatch, career=EXPERIENCE_BLOCK))
    assert c.get("/api/career/badge").json() == {"text": "Log due", "ready": 0, "total": 34}


def test_badge_needs_no_key_and_shows_counts(personal_client):
    response = personal_client.get("/api/career/badge")
    assert response.status_code == 200
    assert response.json() == {"text": "Log due", "ready": 0, "total": 34}


def _add_ready_example(conn: sqlite3.Connection) -> None:
    """Last month done, with one ready example (made through the real store)."""
    tasks = TaskStore(conn, stale_after_days=7, clock=lambda: NOW)
    store = FlightStore(conn, tasks, clock=lambda: NOW)
    payload = {"competency": "2.1", "situation": "S", "action": "A", "outcome": "O"}
    [pid] = store.add_proposals("2026-10", [{"kind": "example", "payload": payload}])
    store.decide(pid, "accept")
    [example] = store.examples()
    store.set_example_status(example["id"], "ready")


def test_badge_counts_ready_and_goes_quiet_once_last_month_is_done(personal_client):
    conn = open_database(db_path(DbKind.PERSONAL), DbKind.PERSONAL)
    try:
        _add_ready_example(conn)
    finally:
        conn.close()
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


@pytest.mark.parametrize(
    ("status", "text"), [("draft", "Log due"), ("done", None)], ids=["due", "not-due"]
)
def test_sample_badge_uses_day_one_and_never_reads_settings(tmp_path, monkeypatch, status, text):
    app = _app(tmp_path, monkeypatch, kind=DbKind.SAMPLE)

    def never(*_args, **_kwargs):
        raise AssertionError("Sample mode must not read the settings")

    monkeypatch.setattr(flight_routes, "load_settings", never)
    # The 1st: due only if the reminder day is 1. A far-off month, set by this test, so
    # made-up Sample data can't decide the answer.
    app.state.clock = lambda: datetime(2040, 3, 1, 15, 0, tzinfo=UTC)
    conn = open_database(db_path(DbKind.SAMPLE), DbKind.SAMPLE)
    try:
        conn.execute(
            "INSERT INTO fs_months (month, status, updated_at) "
            "VALUES ('2040-02', ?, '2040-02-28T12:00:00Z')",
            (status,),
        )
        ready = FlightStore(conn, TaskStore(conn, stale_after_days=7)).coverage()[0]
    finally:
        conn.close()
    response = _client(app).get("/api/career/badge")
    assert response.status_code == 200
    assert response.json() == {"text": text, "ready": ready, "total": 34}


@pytest.mark.parametrize(
    ("start", "other"),
    [(DbKind.PERSONAL, DbKind.SAMPLE), (DbKind.SAMPLE, DbKind.PERSONAL)],
)
def test_a_mode_switch_during_the_badge_keeps_the_first_mode(tmp_path, monkeypatch, start, other):
    app = _app(tmp_path, monkeypatch, kind=start)
    opened = []

    def switching_clock() -> datetime:  # read after the mode, before the database opens
        app.state.db_kind = other
        return NOW

    def recording_open(path, kind):
        opened.append((path, kind))
        return open_database(path, kind)

    app.state.clock = switching_clock
    monkeypatch.setattr(flight_routes, "open_database", recording_open)
    response = _client(app).get("/api/career/badge")
    assert response.status_code == 200
    assert app.state.db_kind == other  # the switch really happened
    assert opened == [(db_path(start), start)]


def test_badge_updates_a_database_one_migration_behind(personal_client):
    older = load_migrations()[:-1]
    path = db_path(DbKind.PERSONAL)
    conn = open_database(path, DbKind.PERSONAL, migrations=older)
    try:
        assert schema_version(conn) == len(older)
        _add_ready_example(conn)
    finally:
        conn.close()
    response = personal_client.get("/api/career/badge")
    assert response.status_code == 200
    assert response.json() == {"text": None, "ready": 1, "total": 34}
    conn = open_database(path, DbKind.PERSONAL)
    try:
        assert schema_version(conn) == len(older) + 1
    finally:
        conn.close()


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
    "content",
    [b"# caf\xe9\n", b"x = " + b"[" * 100_000 + b"]" * 100_000, b"x = " + b"1" * 5000],
    ids=["not-utf8", "too-deep", "huge-number"],
)
def test_badge_never_fails_on_unreadable_settings_content(tmp_path, monkeypatch, content):
    app = _app(tmp_path, monkeypatch)
    (tmp_path / "settings" / "settings.toml").write_bytes(content)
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


# --- The web, the overview and sending to to-dos ------------------------------------


def _career_key(client: TestClient) -> dict[str, str]:
    return {"X-Career-Key": client.post("/api/career/unlock").json()["key"]}


def test_web_and_overview_are_keyed(personal_client):
    headers = _career_key(personal_client)
    vault_key = personal_client.post("/api/vault/unlock").json()["key"]
    for path in (WEB, OVERVIEW):
        for refused in ({}, {"X-Career-Key": vault_key}):
            response = personal_client.get(path, headers=refused)
            assert response.status_code == 403, (path, refused)
            assert response.json() == {"detail": "Flight School is locked."}
        assert personal_client.get(path, headers=headers).status_code == 200, path
    web = personal_client.get(WEB, headers=headers).json()
    assert set(web) == {"latest_month", "nodes", "links", "next", "stats"}
    assert web["stats"] == {"ready": 0, "total": 34, "grew": 0, "skills": 0}


def test_overview_uses_the_reminder_day_and_experience_from_settings(tmp_path, monkeypatch):
    block = EXPERIENCE_BLOCK + "reminder_day = 3\n"
    c = _client(_app(tmp_path, monkeypatch, career=block))
    body = c.get(OVERVIEW, headers=_career_key(c)).json()
    assert body["next_log_due"] == "2026-11-03"  # October isn't done
    assert body["experience"] == {"months": 17, "target": 36}
    assert body["ready"] == 0 and body["total"] == 34


def test_overview_goes_by_the_macs_local_date(tmp_path, monkeypatch, toronto_clock):
    app = _app(tmp_path, monkeypatch)
    # 03:00 UTC on 1 December is still November in Toronto.
    app.state.clock = lambda: datetime(2026, 12, 1, 3, 0, tzinfo=UTC)
    c = _client(app)
    assert c.get(OVERVIEW, headers=_career_key(c)).json()["next_log_due"] == "2026-11-01"


def test_overview_in_sample_never_reads_the_private_start(tmp_path, monkeypatch):
    block = EXPERIENCE_BLOCK + "reminder_day = 3\n"
    app = _app(tmp_path, monkeypatch, kind=DbKind.SAMPLE, career=block)

    def never(*_args, **_kwargs):
        raise AssertionError("Sample mode must not read the settings")

    monkeypatch.setattr(flight_routes, "load_settings", never)
    c = _client(app)  # no key in Sample mode
    response = c.get(OVERVIEW)
    assert response.status_code == 200
    assert response.json()["experience"] == SAMPLE_EXPERIENCE
    assert response.json()["next_log_due"] == "2026-11-01"
    assert c.get(WEB).status_code == 200


@pytest.mark.parametrize(
    "content",
    [b"this is [not toml", b"# caf\xe9\n", None, "a-folder", "no-career-section"],
    ids=["not-toml", "not-utf8", "missing", "not-a-file", "no-career-section"],
)
def test_overview_survives_broken_settings(tmp_path, monkeypatch, content):
    c = _client(_app(tmp_path, monkeypatch, career=EXPERIENCE_BLOCK + "reminder_day = 3\n"))
    headers = _career_key(c)
    target = tmp_path / "settings" / "settings.toml"
    target.unlink()
    if content == "a-folder":
        target.mkdir()
    elif content == "no-career-section":
        shutil.copy(EXAMPLE_SETTINGS, target)
    elif content is not None:
        target.write_bytes(content)
    response = c.get(OVERVIEW, headers=headers)
    assert response.status_code == 200
    assert response.json()["next_log_due"] == "2026-11-01"  # day 1
    assert response.json()["experience"] == NO_EXPERIENCE
    assert c.get(WEB, headers=headers).status_code == 200


def _open_recommendation(kind: DbKind, title: str) -> int:
    """An open recommendation with this title, made through the real store."""
    conn = open_database(db_path(kind), kind)
    try:
        tasks = TaskStore(conn, stale_after_days=7, clock=lambda: NOW)
        store = FlightStore(conn, tasks, clock=lambda: NOW)
        new_skill = {
            "name": "Imaginary knot tying",
            "category": 1,
            "level": 2,
            "related": [],
            "competencies": [],
        }
        recommendation = {
            "skill": "Imaginary knot tying",
            "kind": "task",
            "title": title,
            "provider": "",
            "url": None,
            "price": "",
            "free": True,
        }
        for pid in store.add_proposals(
            "2040-01",
            [
                {"kind": "new_skill", "payload": new_skill},
                {"kind": "recommendation", "payload": recommendation},
            ],
        ):
            store.decide(pid, "accept")
        [found] = [r["id"] for r in store.recommendations() if r["title"] == title]
        return found
    finally:
        conn.close()


def _tasks_titled(kind: DbKind, title: str) -> list[int]:
    conn = open_database(db_path(kind), kind)
    try:
        rows = conn.execute("SELECT id FROM tasks WHERE title = ?", (title,)).fetchall()
    finally:
        conn.close()
    return [r[0] for r in rows]


def _send(client, rec_id, mode="personal", **kwargs):
    return client.post(SEND.format(rec_id), json={"mode": mode}, **kwargs)


def test_send_twice_is_409(sample_client):
    title = "Practise an imaginary bowline"
    rid = _open_recommendation(DbKind.SAMPLE, title)
    first = _send(sample_client, rid, "sample")
    assert first.status_code == 200
    [task_id] = _tasks_titled(DbKind.SAMPLE, title)
    assert first.json() == {"task_id": task_id}
    second = _send(sample_client, rid, "sample")
    assert second.status_code == 409
    assert second.json() == {"detail": "Only an open recommendation can be sent to the to-do list."}
    assert _tasks_titled(DbKind.SAMPLE, title) == [task_id]


def test_send_unknown_is_404(sample_client):
    response = _send(sample_client, 987654, "sample")
    assert response.status_code == 404
    assert response.json() == {"detail": "No recommendation with that id."}


def test_send_in_personal_needs_the_key(personal_client):
    title = "Sketch an imaginary pulley"
    rid = _open_recommendation(DbKind.PERSONAL, title)
    assert _send(personal_client, rid).status_code == 403
    assert _tasks_titled(DbKind.PERSONAL, title) == []
    response = _send(personal_client, rid, headers=_career_key(personal_client))
    assert response.status_code == 200
    assert _tasks_titled(DbKind.PERSONAL, title) == [response.json()["task_id"]]


def test_send_works_when_the_settings_path_cant_be_read(tmp_path, monkeypatch):
    c = _client(_app(tmp_path, monkeypatch))
    headers = _career_key(c)
    title = "Fold an imaginary map"
    rid = _open_recommendation(DbKind.PERSONAL, title)
    target = tmp_path / "settings" / "settings.toml"
    target.unlink()
    target.mkdir()  # reading it raises an OSError, not a SettingsError
    response = _send(c, rid, headers=headers)
    assert response.status_code == 200
    assert _tasks_titled(DbKind.PERSONAL, title) == [response.json()["task_id"]]


# --- Monthly log --------------------------------------------------------------------

LOCKED = {"detail": "The write-up is locked once it's been analysed."}
QUOTED = {
    "competency": "2.2",
    "situation": "S",
    "action": "I wrote",
    "outcome": "O",
    "source": "wrote the test note",
}


def _keyed(client) -> TestClient:
    client.headers["X-Career-Key"] = client.post("/api/career/unlock").json()["key"]
    return client


@contextmanager
def _personal_store():
    conn = open_database(db_path(DbKind.PERSONAL), DbKind.PERSONAL)
    try:
        yield FlightStore(conn, TaskStore(conn, stale_after_days=7), clock=lambda: NOW)
    finally:
        conn.close()


def _propose(*payloads, kind="example", month="2026-10") -> list[int]:
    """Made-up proposals. NOW is 2026-11-29, so the log month is October."""
    with _personal_store() as store:
        return store.add_proposals(month, [{"kind": kind, "payload": p} for p in payloads])


def _put_draft(client, text, month="2026-10", mode="personal"):
    return client.put(LOG_DRAFT, json={"month": month, "text": text, "mode": mode})


def _decide(client, pid, action, payload=None, mode="personal"):
    body = {"action": action, "payload": payload, "mode": mode}
    return client.post(DECIDE.format(pid), json=body)


@pytest.mark.parametrize(
    ("method", "path", "body"),
    [
        ("GET", LOG, None),
        ("PUT", LOG_DRAFT, {"month": "2026-10", "text": "x", "mode": "personal"}),
        ("POST", DECIDE.format(1), {"action": "accept", "payload": None, "mode": "personal"}),
        ("POST", ANALYSE, None),
    ],
)
def test_log_routes_refuse_no_key_and_a_vault_key(personal_client, method, path, body):
    personal_client.post("/api/career/unlock")
    vault_key = personal_client.post("/api/vault/unlock").json()["key"]
    _propose(QUOTED)
    for headers in ({}, {"X-Career-Key": vault_key}):
        response = personal_client.request(method, path, json=body, headers=headers)
        assert response.status_code == 403, headers
        assert response.json() == {"detail": "Flight School is locked."}
    with _personal_store() as store:  # nothing was changed
        assert len(store.pending("2026-10")) == 1
        assert store.draft("2026-10") == ""


def test_save_the_draft_and_read_it_back(personal_client):
    c = _keyed(personal_client)
    assert c.get(LOG).json()["status"] is None
    response = _put_draft(c, "I wrote the test note.")
    assert response.status_code == 200
    assert response.json() == {"saved_at": "2026-11-29T15:00:00Z"}
    view = c.get(LOG).json()
    assert (view["month"], view["status"]) == ("2026-10", "draft")
    assert view["draft"] == "I wrote the test note."


@pytest.mark.parametrize("action", ["accept", "edit"])
def test_a_resume_removal_before_the_import_is_409(personal_client, action):
    c = _keyed(personal_client)
    removal = {"section": "Experience", "action": "remove", "item": 3, "text": ""}
    [pid] = _propose(removal, kind="resume_change")
    response = _decide(c, pid, action, removal if action == "edit" else None)
    assert response.status_code == 409
    assert response.json() == {
        "detail": "Import your resume first (flight.py resume-import), or reject this change."
    }
    assert [p["id"] for p in c.get(LOG).json()["pending"]] == [pid]
    assert _decide(c, pid, "reject").status_code == 200


@pytest.mark.parametrize(
    ("kind", "loaded"),
    [(DbKind.PERSONAL, "sample"), (DbKind.SAMPLE, "personal")],
    ids=["now-personal", "now-sample"],
)
def test_a_draft_loaded_in_the_other_mode_is_never_saved(tmp_path, monkeypatch, kind, loaded):
    c = _client(_app(tmp_path, monkeypatch, kind=kind))
    if kind == DbKind.PERSONAL:  # Sample mode has no key
        _keyed(c)
    response = _put_draft(c, "Typed in the other mode.", mode=loaded)
    assert response.status_code == 409
    assert response.json() == {"detail": "The app's mode changed; reload to continue."}
    assert c.get(LOG).json()["status"] is None  # nothing written


def test_a_draft_in_sample_mode_saves(sample_client):
    assert _put_draft(sample_client, "Made-up notes.", mode="sample").status_code == 200


@pytest.mark.parametrize("extra", [{}, {"mode": "other"}], ids=["missing", "unknown"])
def test_a_draft_save_must_say_its_mode(personal_client, extra):
    c = _keyed(personal_client)
    response = c.put(LOG_DRAFT, json={"month": "2026-10", "text": "x"} | extra)
    assert response.status_code == 422
    assert c.get(LOG).json()["status"] is None


@pytest.mark.parametrize("decided", [False, True], ids=["proposed", "done"])
def test_draft_save_is_refused_once_analysed(personal_client, decided):
    c = _keyed(personal_client)
    _put_draft(c, "Original")
    [pid] = _propose(QUOTED)
    if decided:
        assert _decide(c, pid, "accept").status_code == 200
    response = _put_draft(c, "Overwritten")
    assert response.status_code == 409
    assert response.json() == LOCKED
    assert c.get(LOG).json()["draft"] == "Original"


@pytest.mark.parametrize("month", ["2026-11", "2026-09", "October"])
def test_draft_save_for_another_month_is_refused(personal_client, month):
    c = _keyed(personal_client)
    response = _put_draft(c, "x", month=month)
    assert response.status_code == 422
    assert response.json() == {"detail": "Only the current log month's write-up can be saved."}
    with _personal_store() as store:
        assert store.conn.execute("SELECT count(*) FROM fs_months").fetchone()[0] == 0


def test_an_older_review_holds_the_log_until_its_finished(personal_client):
    c = _keyed(personal_client)
    [pid] = _propose(QUOTED, month="2026-09")  # NOW's last month is October
    view = c.get(LOG).json()
    assert (view["month"], view["status"]) == ("2026-09", "proposed")
    response = _put_draft(c, "x", month="2026-10")
    assert response.status_code == 422
    assert response.json() == {"detail": "Only the current log month's write-up can be saved."}
    response = _put_draft(c, "x", month="2026-09")
    assert response.status_code == 409
    assert response.json() == LOCKED
    with _personal_store() as store:
        assert (store.draft("2026-09"), store.draft("2026-10")) == ("", "")
    assert _decide(c, pid, "accept").json()["month"] == "2026-10"
    assert _put_draft(c, "October's words.", month="2026-10").status_code == 200


@pytest.mark.parametrize(
    ("text", "message"),
    [("x" * 20_001, "at most 20000"), ("bad \ud800", "broken character")],
    ids=["too-long", "half-a-character"],
)
def test_a_bad_draft_is_400(personal_client, text, message):
    c = _keyed(personal_client)
    # Sent as raw JSON: the client can't encode half a surrogate pair itself.
    response = c.put(
        LOG_DRAFT,
        content=json.dumps({"month": "2026-10", "text": text, "mode": "personal"}),
        headers={"content-type": "application/json"},
    )
    assert response.status_code == 400
    assert message in response.json()["detail"]


def test_accept_answers_with_the_new_view(personal_client):
    c = _keyed(personal_client)
    [first, second] = _propose(QUOTED, QUOTED)
    response = _decide(c, first, "accept")
    assert response.status_code == 200
    view = response.json()
    assert [p["id"] for p in view["pending"]] == [second]
    assert view["decided"] == {"accepted": 1, "edited": 0, "rejected": 0}
    assert view["counts"]["example"] == {"decided": 1, "total": 2}


def test_reject_applies_nothing_and_finishes_the_month(personal_client):
    c = _keyed(personal_client)
    [pid] = _propose(QUOTED)
    view = _decide(c, pid, "reject").json()
    assert (view["status"], view["decided"]["rejected"]) == ("done", 1)
    assert view["summary"]["bullets"] == 0
    with _personal_store() as store:
        assert store.examples() == []


@pytest.mark.parametrize(
    ("payload", "message"),
    [
        ({**QUOTED, "action": "x" * 1651}, "action needs 1 to 1650"),
        (None, "An edit needs the edited proposal."),
    ],
    ids=["too-long", "no-payload"],
)
def test_a_bad_edit_is_400_and_applies_nothing(personal_client, payload, message):
    c = _keyed(personal_client)
    [pid] = _propose(QUOTED)
    response = _decide(c, pid, "edit", payload)
    assert response.status_code == 400
    assert message in response.json()["detail"]
    with _personal_store() as store:
        assert store.examples() == []
        assert [p["id"] for p in store.pending("2026-10")] == [pid]


@pytest.mark.parametrize("sent", [None, "words the browser made up"], ids=["none", "forged"])
def test_an_edit_keeps_the_stored_quote(personal_client, sent):
    c = _keyed(personal_client)
    [pid] = _propose(QUOTED)
    edited = {k: v for k, v in QUOTED.items() if k != "source"} | {"outcome": "Better"}
    if sent is not None:
        edited["source"] = sent
    assert _decide(c, pid, "edit", edited).status_code == 200
    with _personal_store() as store:
        assert store.examples()[0]["outcome"] == "Better"
        stored = store.conn.execute("SELECT payload_json FROM fs_proposals").fetchone()[0]
    assert json.loads(stored)["source"] == QUOTED["source"]


def test_an_edit_cannot_add_a_quote(personal_client):
    c = _keyed(personal_client)
    plain = {k: v for k, v in QUOTED.items() if k != "source"}
    [pid] = _propose(plain)
    assert _decide(c, pid, "edit", {**plain, "source": "made up"}).status_code == 200
    with _personal_store() as store:
        stored = store.conn.execute("SELECT payload_json FROM fs_proposals").fetchone()[0]
    assert "source" not in json.loads(stored)


@pytest.mark.parametrize("again", ["accept", "edit", "reject"])
def test_deciding_twice_is_409(personal_client, again):
    c = _keyed(personal_client)
    [pid, _other] = _propose(QUOTED, QUOTED)
    assert _decide(c, pid, "accept").status_code == 200
    response = _decide(c, pid, again, QUOTED if again == "edit" else None)
    assert response.status_code == 409
    assert response.json() == {"detail": "That proposal has already been decided."}
    with _personal_store() as store:
        assert len(store.examples()) == 1


@pytest.mark.parametrize("action", ["accept", "edit", "reject"])
def test_deciding_an_unknown_proposal_is_404(personal_client, action):
    response = _decide(_keyed(personal_client), 999, action, QUOTED)
    assert response.status_code == 404
    assert response.json() == {"detail": "No proposal with that id."}


def test_an_unknown_action_is_400(personal_client):
    c = _keyed(personal_client)
    [pid] = _propose(QUOTED)
    response = _decide(c, pid, "maybe")
    assert response.status_code == 400
    assert response.json() == {"detail": "Decide with accept, edit or reject."}


def test_an_engine_conflict_while_applying_is_409(personal_client):
    c = _keyed(personal_client)
    skill = {
        "name": "Design review",
        "category": 1,
        "level": 2,
        "related": [],
        "competencies": [],
    }
    [first, second] = _propose(skill, skill, kind="new_skill")
    assert _decide(c, first, "accept").status_code == 200
    response = _decide(c, second, "accept")
    assert response.status_code == 409
    assert response.json() == {"detail": "A skill with that name already exists."}


def test_sample_log_needs_no_key(sample_client):
    response = sample_client.get(LOG)
    assert response.status_code == 200
    assert response.json()["month"] == "2026-10"


# --- Local analysis (the model is always a fake transport) ------------------------------

LOCAL_BLOCK = '[career]\nai = "local"\nlocal_model = "some-model:8b"\n'
IN_CLAUDE_CODE = {"detail": "Analysis runs in Claude Code: type /flight-log."}
ANALYSED = {"detail": "This month has already been analysed."}
EMPTY = {"detail": "The write-up is empty: add it first."}
ANSWER = [{"kind": "example", "payload": QUOTED}]


def _fake_model(monkeypatch, content=None, *, status=200, down=False, during=None):
    """Swap the HTTP client for one that answers itself. Returns what was built and sent."""
    seen = {"kwargs": [], "requests": []}
    real = httpx.Client

    def handler(request: httpx.Request) -> httpx.Response:
        seen["requests"].append(request)
        if during is not None:
            during()
        if down:
            raise httpx.ConnectError("refused", request=request)
        answer = json.dumps(ANSWER) if content is None else content
        return httpx.Response(status, json={"message": {"content": answer}})

    def client(**kwargs):
        seen["kwargs"].append(kwargs)
        return real(transport=httpx.MockTransport(handler), **kwargs)

    monkeypatch.setattr(flight_context.httpx, "Client", client)
    return seen


def _local_client(tmp_path, monkeypatch, draft="I wrote the test note."):
    c = _keyed(_client(_app(tmp_path, monkeypatch, career=LOCAL_BLOCK)))
    if draft is not None:
        assert _put_draft(c, draft).status_code == 200
    return c


def _all_proposals() -> list[str]:
    with _personal_store() as store:
        return [r[0] for r in store.conn.execute("SELECT kind FROM fs_proposals ORDER BY id")]


def test_analyse_saves_the_local_models_proposals(tmp_path, monkeypatch):
    c = _local_client(tmp_path, monkeypatch)
    seen = _fake_model(monkeypatch)
    response = c.post(ANALYSE)
    assert response.status_code == 200
    view = response.json()
    assert (view["month"], view["status"], view["ai"]) == ("2026-10", "proposed", "local")
    assert [card["kind"] for card in view["pending"]] == ["example"]
    assert view["pending"][0]["quote_found"] is True
    assert seen["kwargs"] == [{"trust_env": False}]
    [request] = seen["requests"]
    assert str(request.url) == OLLAMA_URL
    body = json.loads(request.content)
    assert body["model"] == "some-model:8b"
    assert body["messages"][1]["content"].endswith("I wrote the test note.")


@pytest.mark.parametrize(
    "career",
    [None, CAREER_BLOCK, '[career]\nai = "claude_code"\nlocal_model = "some-model:8b"\n'],
    ids=["no-section", "default", "claude-code"],
)
def test_analyse_needs_local_mode(tmp_path, monkeypatch, career):
    c = _keyed(_client(_app(tmp_path, monkeypatch, career=career)))
    _put_draft(c, "Made-up notes.")
    seen = _fake_model(monkeypatch)
    response = c.post(ANALYSE)
    assert (response.status_code, response.json()) == (409, IN_CLAUDE_CODE)
    assert seen["requests"] == [] and _all_proposals() == []


@pytest.mark.parametrize("content", ["not toml [", LOCAL_BLOCK], ids=["broken", "local"])
def test_analyse_in_sample_never_runs_a_model_or_reads_settings(tmp_path, monkeypatch, content):
    app = _app(tmp_path, monkeypatch, kind=DbKind.SAMPLE, career=content)

    def never():
        raise AssertionError("Sample mode must not read the settings")

    monkeypatch.setattr(flight_routes, "load_settings", never)
    seen = _fake_model(monkeypatch)
    c = _client(app)
    response = c.post(ANALYSE)
    assert (response.status_code, response.json()) == (409, IN_CLAUDE_CODE)
    assert c.get(LOG).json()["ai"] == "claude_code"
    assert seen["requests"] == []


@pytest.mark.parametrize("draft", [None, "", " \n "], ids=["none", "empty", "blank"])
def test_analyse_refuses_an_empty_draft(tmp_path, monkeypatch, draft):
    c = _local_client(tmp_path, monkeypatch, draft=draft)
    seen = _fake_model(monkeypatch)
    response = c.post(ANALYSE)
    assert (response.status_code, response.json()) == (409, EMPTY)
    assert seen["requests"] == []


@pytest.mark.parametrize("month", ["2026-10", "2026-09"], ids=["last-month", "older-review"])
def test_analyse_refuses_a_month_under_review(tmp_path, monkeypatch, month):
    c = _local_client(tmp_path, monkeypatch)
    _propose(QUOTED, month=month)
    seen = _fake_model(monkeypatch)
    response = c.post(ANALYSE)
    assert (response.status_code, response.json()) == (409, ANALYSED)
    assert seen["requests"] == [] and _all_proposals() == ["example"]


def test_analyse_refuses_a_done_month(tmp_path, monkeypatch):
    c = _local_client(tmp_path, monkeypatch)
    [pid] = _propose(QUOTED)
    assert _decide(c, pid, "reject").status_code == 200
    seen = _fake_model(monkeypatch)
    response = c.post(ANALYSE)
    assert (response.status_code, response.json()) == (409, ANALYSED)
    assert seen["requests"] == []


UNUSABLE = "The local model's answer couldn't be used. Nothing was saved."


@pytest.mark.parametrize(
    ("fault", "message"),
    [
        ({"content": "not json"}, UNUSABLE),
        ({"content": "[]"}, UNUSABLE),
        ({"down": True}, "Start Ollama first."),
        ({"status": 404}, "Ollama answered 404; is the model downloaded?"),
    ],
    ids=["bad-reply", "no-proposals", "down", "no-model"],
)
def test_a_model_failure_is_502_and_saves_nothing(tmp_path, monkeypatch, fault, message):
    c = _local_client(tmp_path, monkeypatch)
    _fake_model(monkeypatch, **fault)
    response = c.post(ANALYSE)
    assert (response.status_code, response.json()) == (502, {"detail": message})
    assert _all_proposals() == []
    assert c.get(LOG).json()["status"] == "draft"


def test_proposals_arriving_during_the_model_run_are_409_and_nothing_more_is_saved(
    tmp_path, monkeypatch
):
    c = _local_client(tmp_path, monkeypatch)
    # The command line saves a bullet while the model is still thinking.
    bullet = {"text": "Made-up bullet", "skills": [], "competencies": []}
    _fake_model(monkeypatch, during=lambda: _propose(bullet, kind="bullet"))
    response = c.post(ANALYSE)
    assert (response.status_code, response.json()) == (409, ANALYSED)
    assert _all_proposals() == ["bullet"]


@pytest.mark.parametrize(("career", "ai"), [(CAREER_BLOCK, "claude_code"), (LOCAL_BLOCK, "local")])
def test_every_log_view_says_which_ai_analyses(tmp_path, monkeypatch, career, ai):
    c = _keyed(_client(_app(tmp_path, monkeypatch, career=career)))
    assert c.get(LOG).json()["ai"] == ai
    [pid] = _propose(QUOTED)
    assert _decide(c, pid, "reject").json()["ai"] == ai


# --- What can change while the model runs -----------------------------------------------

LOCKED_OUT = {"detail": "Flight School is locked."}
CHANGED = {"detail": "The write-up changed during analysis; run it again."}
RUNNING = {"detail": "An analysis is already running."}


@pytest.mark.parametrize("change", ["mode-only", "mode-and-forget", "forget", "new-key"])
def test_analyse_shows_nothing_if_locked_or_switched_during_the_run(tmp_path, monkeypatch, change):
    c = _local_client(tmp_path, monkeypatch)
    state = c.app.state

    def during():
        if change.startswith("mode"):
            state.db_kind = DbKind.SAMPLE
        if "forget" in change:
            state.career_lock.forget()
        if change == "new-key":
            state.career_lock.unlock()

    _fake_model(monkeypatch, during=during)
    response = c.post(ANALYSE)
    assert (response.status_code, response.json()) == (403, LOCKED_OUT)
    assert _all_proposals() == ["example"]  # saved in Personal; just not shown


def test_a_write_up_edited_during_the_run_is_409_and_nothing_is_saved(tmp_path, monkeypatch):
    c = _local_client(tmp_path, monkeypatch)

    def edit():
        with _personal_store() as store:
            store.save_draft("2026-10", "Different made-up notes.")

    _fake_model(monkeypatch, during=edit)
    response = c.post(ANALYSE)
    assert (response.status_code, response.json()) == (409, CHANGED)
    assert _all_proposals() == []
    assert c.get(LOG).json()["status"] == "draft"


def test_only_one_analysis_runs_at_a_time(tmp_path, monkeypatch):
    c = _local_client(tmp_path, monkeypatch)
    second = []

    def press_again():
        if not second:
            second.append(None)  # first, so a second run that got through can't recurse
            second[0] = c.post(ANALYSE)

    seen = _fake_model(monkeypatch, during=press_again)
    assert c.post(ANALYSE).status_code == 200
    assert (second[0].status_code, second[0].json()) == (409, RUNNING)
    assert len(seen["requests"]) == 1 and _all_proposals() == ["example"]


def test_each_app_has_its_own_analysis_lock(tmp_path, monkeypatch):
    first = _app(tmp_path, monkeypatch)
    assert first.state.analysis_lock is not _app(tmp_path, monkeypatch).state.analysis_lock


@pytest.mark.parametrize(
    "outcome", ["success", "model-down", "conflict", "locked-out", "crash", "refused"]
)
def test_the_analysis_lock_is_released_on_every_path(tmp_path, monkeypatch, outcome):
    c = _local_client(tmp_path, monkeypatch, draft=None if outcome == "refused" else "Notes.")

    def during():
        if outcome == "conflict":
            with _personal_store() as store:
                store.save_draft("2026-10", "Other made-up notes.")
        if outcome == "locked-out":
            c.app.state.career_lock.forget()
        if outcome == "crash":
            raise RuntimeError("made-up crash")

    _fake_model(monkeypatch, down=outcome == "model-down", during=during)
    if outcome == "crash":
        with pytest.raises(RuntimeError):
            c.post(ANALYSE)
    else:
        c.post(ANALYSE)
    assert not c.app.state.analysis_lock.locked()


# --- Competencies and their examples ----------------------------------------------------

STALE = {"detail": "This example changed since you opened it; close and reopen it."}
WRONG_MODE = {"detail": "The app's mode changed; reload to continue."}
NO_EXAMPLE = {"detail": "No example with that id."}
NEW_TEXT = {"situation": "New made-up situation", "action": "I did more", "outcome": "Better"}


def _add_example(kind: DbKind = DbKind.PERSONAL, *, status="draft") -> int:
    """A made-up example in that mode's database. Returns its id."""
    conn = open_database(db_path(kind), kind)
    try:
        store = FlightStore(conn, TaskStore(conn, stale_after_days=7), clock=lambda: NOW)
        [pid] = store.add_proposals("2026-10", [{"kind": "example", "payload": QUOTED}])
        store.decide(pid, "accept")
        example_id = store.examples()[-1]["id"]
        store.set_example_status(example_id, status)
        return example_id
    finally:
        conn.close()


def _examples(kind: DbKind = DbKind.PERSONAL) -> list[dict]:
    """Every example in that mode's database, stamps included."""
    conn = open_database(db_path(kind), kind)
    try:
        store = FlightStore(conn, TaskStore(conn, stale_after_days=7))
        return [store.example(e["id"]) for e in store.examples()]
    finally:
        conn.close()


def _save(client, example_id, revision, mode="personal", **text):
    body = {**NEW_TEXT, **text, "revision": revision, "mode": mode}
    return client.put(EXAMPLE.format(example_id), json=body)


def _set_status(client, example_id, status, mode="personal"):
    return client.post(EXAMPLE_STATUS.format(example_id), json={"status": status, "mode": mode})


@pytest.mark.parametrize(
    ("method", "path", "body"),
    [
        ("GET", COMPETENCY_LIST, None),
        ("GET", EXAMPLE.format(1), None),
        ("PUT", EXAMPLE.format(1), {**NEW_TEXT, "revision": "x", "mode": "personal"}),
        ("POST", EXAMPLE_STATUS.format(1), {"status": "ready", "mode": "personal"}),
    ],
)
def test_competency_routes_refuse_no_key_and_a_vault_key(personal_client, method, path, body):
    personal_client.post("/api/career/unlock")
    vault_key = personal_client.post("/api/vault/unlock").json()["key"]
    assert _add_example() == 1
    before = _examples()
    for headers in ({}, {"X-Career-Key": vault_key}):
        response = personal_client.request(method, path, json=body, headers=headers)
        assert response.status_code == 403, headers
        assert response.json() == {"detail": "Flight School is locked."}
    assert _examples() == before


def test_the_competency_list_has_no_example_text(personal_client):
    c = _keyed(personal_client)
    example_id = _add_example()
    _save(c, example_id, c.get(EXAMPLE.format(example_id)).json()["revision"])
    response = c.get(COMPETENCY_LIST)
    assert response.status_code == 200
    view = response.json()
    assert (view["ready"], view["total"], view["drafts"]) == (0, 34, 1)
    for phrase in NEW_TEXT.values():
        assert phrase not in response.text


def test_sample_competencies_need_no_key(sample_client):
    example_id = _add_example(DbKind.SAMPLE)
    assert sample_client.get(COMPETENCY_LIST).status_code == 200
    opened = sample_client.get(EXAMPLE.format(example_id))
    assert opened.status_code == 200
    saved = _save(sample_client, example_id, opened.json()["revision"], mode="sample")
    assert saved.status_code == 200
    assert _set_status(sample_client, example_id, "ready", mode="sample").status_code == 200


def test_get_one_example_has_its_text_and_official_wording(personal_client):
    c = _keyed(personal_client)
    example_id = _add_example()
    response = c.get(EXAMPLE.format(example_id))
    assert response.status_code == 200
    got = response.json()
    assert (got["situation"], got["action"], got["outcome"]) == ("S", "I wrote", "O")
    assert got["official"] == competency(got["competency_id"]).name


def test_a_save_keeps_the_status_and_answers_with_the_new_view(personal_client):
    c = _keyed(personal_client)
    example_id = _add_example(status="ready")
    opened = c.get(EXAMPLE.format(example_id)).json()
    response = _save(c, example_id, opened["revision"], action="  I did more \n")
    assert response.status_code == 200
    saved = response.json()
    assert saved == c.get(EXAMPLE.format(example_id)).json()
    assert (saved["action"], saved["status"]) == ("I did more", "ready")
    assert saved["revision"] != opened["revision"]
    # The answer's revision is good for the same page's next save.
    assert _save(c, example_id, saved["revision"], action="I did even more").status_code == 200


def test_two_saves_in_the_same_second_the_stale_one_is_409(personal_client):
    """The clock is fixed, so both saves carry the same stamp."""
    c = _keyed(personal_client)
    example_id = _add_example()
    revision = c.get(EXAMPLE.format(example_id)).json()["revision"]
    assert _save(c, example_id, revision, action="First save").status_code == 200
    response = _save(c, example_id, revision, action="Second save")
    assert (response.status_code, response.json()) == (409, STALE)
    assert _examples()[0]["action"] == "First save"


def test_a_status_change_elsewhere_doesnt_block_a_text_save(personal_client):
    c = _keyed(personal_client)
    example_id = _add_example()
    revision = c.get(EXAMPLE.format(example_id)).json()["revision"]
    assert _set_status(c, example_id, "ready").status_code == 200
    response = _save(c, example_id, revision)
    assert response.status_code == 200
    assert response.json()["status"] == "ready"


@pytest.mark.parametrize(
    ("kind", "loaded"), [(DbKind.SAMPLE, "personal"), (DbKind.PERSONAL, "sample")]
)
@pytest.mark.parametrize("route", ["text", "status"])
def test_an_example_loaded_in_the_other_mode_is_never_written(
    tmp_path, monkeypatch, kind, loaded, route
):
    c = _client(_app(tmp_path, monkeypatch, kind=kind))
    if kind == DbKind.PERSONAL:
        _keyed(c)
    example_id = _add_example(kind)
    revision = c.get(EXAMPLE.format(example_id)).json()["revision"]
    before = _examples(kind)

    def never(*args, **kwargs):
        raise AssertionError("the mode is checked before any database opens")

    with monkeypatch.context() as patch:
        patch.setattr(flight_routes, "open_database", never)
        if route == "text":
            response = _save(c, example_id, revision, mode=loaded)
        else:
            response = _set_status(c, example_id, "ready", mode=loaded)
    assert (response.status_code, response.json()) == (409, WRONG_MODE)
    assert _examples(kind) == before


@pytest.mark.parametrize("part", ["situation", "action", "outcome"])
@pytest.mark.parametrize("bad", ["over", "empty", "broken"])
def test_a_bad_example_text_is_422_and_changes_nothing(personal_client, part, bad):
    c = _keyed(personal_client)
    example_id = _add_example()
    revision = c.get(EXAMPLE.format(example_id)).json()["revision"]
    before = _examples()
    value = {"over": "x" * (LIMITS[part] + 1), "empty": "  ", "broken": "half \ud83d"}[bad]
    body = {**NEW_TEXT, part: value, "revision": revision, "mode": "personal"}
    response = c.put(
        EXAMPLE.format(example_id),
        content=json.dumps(body),  # ASCII, so the half pair can be sent
        headers={"content-type": "application/json"},
    )
    assert response.status_code == 422
    message = (
        f"{part} has a broken character (half of an emoji or symbol pair)."
        if bad == "broken"
        else f"{part} needs 1 to {LIMITS[part]} characters."
    )
    assert response.json() == {"detail": message}
    assert _examples() == before


@pytest.mark.parametrize(
    "change",
    [{"action": 5}, {"revision": None}, {"updated_at": "x"}, {"mode": "other"}],
    ids=["number", "no-revision", "extra", "unknown-mode"],
)
def test_a_badly_shaped_save_is_422(personal_client, change):
    c = _keyed(personal_client)
    example_id = _add_example()
    revision = c.get(EXAMPLE.format(example_id)).json()["revision"]
    before = _examples()
    body = {**NEW_TEXT, "revision": revision, "mode": "personal", **change}
    assert c.put(EXAMPLE.format(example_id), json=body).status_code == 422
    assert _examples() == before


def test_the_status_flips_both_ways_and_refuses_done(personal_client):
    c = _keyed(personal_client)
    example_id = _add_example()
    for status in ("ready", "draft"):
        response = _set_status(c, example_id, status)
        assert (response.status_code, response.json()) == (200, {"status": status})
        assert _examples()[0]["status"] == status
    assert _set_status(c, example_id, "done").status_code == 422
    assert _examples()[0]["status"] == "draft"


@pytest.mark.parametrize("call", ["get", "save", "status"])
def test_an_unknown_example_is_404(personal_client, call):
    c = _keyed(personal_client)
    if call == "get":
        response = c.get(EXAMPLE.format(999))
    elif call == "save":
        response = _save(c, 999, "0" * 64)
    else:
        response = _set_status(c, 999, "ready")
    assert (response.status_code, response.json()) == (404, NO_EXAMPLE)


# --- The Archive ------------------------------------------------------------------------


@pytest.mark.parametrize("path", [ARCHIVE, ARCHIVE_MONTH.format("2026-10")])
def test_archive_routes_refuse_no_key_and_a_vault_key(personal_client, path):
    personal_client.post("/api/career/unlock")
    vault_key = personal_client.post("/api/vault/unlock").json()["key"]
    _add_example()
    for headers in ({}, {"X-Career-Key": vault_key}):
        response = personal_client.get(path, headers=headers)
        assert response.status_code == 403, headers
        assert response.json() == {"detail": "Flight School is locked."}


def test_the_personal_archive_has_its_months_and_experience(tmp_path, monkeypatch):
    c = _keyed(_client(_app(tmp_path, monkeypatch, career=EXPERIENCE_BLOCK)))
    _add_example()  # its only proposal, so October is finished
    listed = c.get(ARCHIVE)
    assert listed.status_code == 200
    view = listed.json()
    assert view["latest"] == "2026-10"
    assert view["experience"] == {"months": 17, "target": 36}
    [chips] = view["months"]
    assert (chips["month"], chips["bullets"], chips["examples"]) == ("2026-10", 0, 1)
    opened = c.get(ARCHIVE_MONTH.format("2026-10"))
    assert opened.status_code == 200
    assert opened.json() == chips | {"bullet_texts": []}


def test_sample_archive_needs_no_key_or_settings(tmp_path, monkeypatch):
    app = _app(tmp_path, monkeypatch, kind=DbKind.SAMPLE, career=EXPERIENCE_BLOCK)
    seed_sample_database(clock=lambda: NOW)

    def never(*_args, **_kwargs):
        raise AssertionError("Sample mode must not read the settings")

    monkeypatch.setattr(flight_routes, "load_settings", never)
    c = _client(app)
    view = c.get(ARCHIVE).json()
    assert len(view["months"]) == 6
    assert view["latest"] == view["months"][-1]["month"] == "2026-10"
    assert view["latest"] == c.get(OVERVIEW).json()["last_month"]
    assert view["experience"] == SAMPLE_EXPERIENCE
    opened = c.get(ARCHIVE_MONTH.format(view["latest"])).json()
    assert opened["bullets"] == len(opened["bullet_texts"]) > 0


def test_the_archive_works_with_unreadable_settings(personal_client, tmp_path):
    c = _keyed(personal_client)
    _add_example()
    (tmp_path / "settings" / "settings.toml").write_text("this is [not toml")
    response = c.get(ARCHIVE)
    assert response.status_code == 200
    assert response.json()["experience"] == NO_EXPERIENCE
    assert c.get(ARCHIVE_MONTH.format("2026-10")).status_code == 200


@pytest.mark.parametrize(
    ("month", "status", "detail"),
    [
        ("2026-13", 422, "A month must look like 2026-11."),
        ("october", 422, "A month must look like 2026-11."),
        ("2026-09", 404, "That month isn't finished."),
    ],
)
def test_a_bad_or_unfinished_archive_month(personal_client, month, status, detail):
    response = _keyed(personal_client).get(ARCHIVE_MONTH.format(month))
    assert (response.status_code, response.json()) == (status, {"detail": detail})


# --- The resume ---------------------------------------------------------------------

RESUME = "/api/career/resume"
EXPORT = "/api/career/resume/export"
DOCX_TYPE = "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
NO_RESUME = {"detail": "Import your resume first (flight.py resume-import)."}
# Made-up platforms: A will carry the newest label, B an old one, C none; D and E
# haven't got far enough to need a profile.
JOBS_BLOCK = '[jobs]\npay_floor_usd = "30"\npay_preferred_usd = "40"\n' + "".join(
    f'[[jobs.platforms]]\nid = "platform_{key}"\nname = "Platform {key.upper()}"\n'
    f'url = "https://example.com/{key}"\nstart_status = "{status}"\n'
    for key, status in (
        ("c", "paused"),
        ("b", "applied"),
        ("a", "active"),
        ("d", "not_applied"),
        ("e", "rejected"),
    )
)


def _import_resume(kind=DbKind.PERSONAL) -> str:
    """A made-up resume; returns its version label."""
    sections = [
        Section("Robin Madeup", ["robin@example.com"], header=True),
        Section("Experience", ["Sorted made-up parts"]),
        Section("Skills", ["Spreadsheets"]),
    ]
    conn = open_database(db_path(kind), kind)
    try:
        return confirm_import(conn, sections, now=NOW)
    finally:
        conn.close()


@pytest.mark.parametrize("path", [RESUME, EXPORT])
def test_resume_routes_refuse_no_key_and_a_vault_key(personal_client, path):
    personal_client.post("/api/career/unlock")
    vault_key = personal_client.post("/api/vault/unlock").json()["key"]
    _import_resume()
    for headers in ({}, {"X-Career-Key": vault_key}):
        response = personal_client.get(path, headers=headers)
        assert (response.status_code, response.json()) == (
            403,
            {"detail": "Flight School is locked."},
        )


def test_resume_routes_are_open_in_sample(sample_client):
    _import_resume(DbKind.SAMPLE)
    assert sample_client.get(RESUME).status_code == 200
    assert sample_client.get(EXPORT).status_code == 200


def test_the_resume_before_the_import(personal_client):
    c = _keyed(personal_client)
    view = c.get(RESUME).json()
    assert (view["imported"], view["label"], view["sections"]) == (False, None, [])
    response = c.get(EXPORT)
    assert (response.status_code, response.json()) == (409, NO_RESUME)


def test_the_export_is_a_word_file_of_the_current_resume(personal_client, tmp_path):
    c = _keyed(personal_client)
    assert _import_resume() == "v1 Nov 2026"
    before = {p for p in tmp_path.rglob("*") if p.is_file()}
    response = c.get(EXPORT)
    assert response.status_code == 200
    assert response.headers["content-type"] == DOCX_TYPE
    assert response.headers["content-disposition"] == (
        'attachment; filename="resume-v1-Nov-2026.docx"'
    )
    assert response.headers["cache-control"] == "no-store"
    assert {p for p in tmp_path.rglob("*") if p.is_file()} == before  # nothing written
    doc = Document(BytesIO(response.content))
    assert [(p.style.name, p.text) for p in doc.paragraphs] == [
        ("Title", "Robin Madeup"),
        ("Normal", "robin@example.com"),
        ("Heading 1", "Experience"),
        ("Normal", "Sorted made-up parts"),
        ("Heading 1", "Skills"),
        ("Normal", "Spreadsheets"),
    ]


def test_platforms_to_update_are_the_ones_with_an_old_label(tmp_path, monkeypatch):
    c = _keyed(_client(_app(tmp_path, monkeypatch, career=CAREER_BLOCK + JOBS_BLOCK)))
    label = _import_resume()
    jobs_key = c.post("/api/jobs/unlock").json()["key"]
    for platform, resume_label in (("platform_a", label), ("platform_b", "v0 Old")):
        saved = c.put(
            f"/api/jobs/platforms/{platform}/profile",
            json={"resume_label": resume_label},
            headers={"X-Jobs-Key": jobs_key},
        )
        assert saved.status_code == 200
    response = c.get(RESUME)
    assert response.json()["platforms_to_update"] == ["Platform B", "Platform C"]
    assert "robin" not in response.text.lower()


def test_the_resume_in_sample_uses_the_made_up_platforms(sample_client):
    seed_sample_database(clock=lambda: NOW)
    view = sample_client.get(RESUME).json()
    assert view["versions"] == 3
    assert view["platforms_to_update"] == ["Nimbus Experts", "Quasar Tasks"]


@pytest.mark.parametrize("broken", [False, True])
def test_the_resume_works_without_jobs_settings(personal_client, tmp_path, broken):
    c = _keyed(personal_client)  # the example settings have no [jobs] section
    _import_resume()
    if broken:
        (tmp_path / "settings" / "settings.toml").write_text("this is [not toml")
    response = c.get(RESUME)
    assert response.status_code == 200
    assert response.json()["platforms_to_update"] == []
    assert c.get(EXPORT).status_code == 200


@pytest.mark.parametrize("action", ["replace", "remove"])
def test_a_proposal_naming_a_header_line_never_shows_it(personal_client, action):
    c = _keyed(personal_client)
    _import_resume()
    with _personal_store() as store:
        [header_item] = store.conn.execute(
            "SELECT i.id FROM fs_resume_items i JOIN fs_resume_sections s "
            "ON s.id = i.section_id WHERE s.header = 1"
        ).fetchone()
    change = {"section": "Experience", "action": action, "item": header_item, "text": "New words"}
    _propose(change, kind="resume_change")
    response = c.get(LOG)
    [card] = response.json()["pending"]
    assert (card["current_item_text"], card["current_item_section"]) == (None, None)
    assert "robin" not in response.text.lower()


@pytest.mark.parametrize("path", [RESUME, EXPORT])
def test_the_resume_reads_share_one_transaction(sample_client, monkeypatch, path):
    """So the command line can't change the resume between one read and the next."""
    _import_resume(DbKind.SAMPLE)
    outside: list[str] = []
    selects: list[str] = []

    def traced(*args):
        conn = open_database(*args)

        def trace(sql: str) -> None:
            if sql.lstrip().upper().startswith("SELECT"):
                selects.append(sql)
                if not conn.in_transaction:
                    outside.append(sql)

        conn.set_trace_callback(trace)
        return conn

    monkeypatch.setattr(flight_routes, "open_database", traced)
    assert sample_client.get(path).status_code == 200
    assert selects
    assert outside == []


# --- Study, and the page's mode on decide and send ------------------------------------

STUDY_BODY = {"minutes": 30, "skill": None, "mode": "personal"}
TARGET_BODY = {"minutes_per_week": 90, "mode": "personal"}


def _study_rows(kind=DbKind.PERSONAL) -> list:
    conn = open_database(db_path(kind), kind)
    try:
        return [
            conn.execute(f"SELECT * FROM {table} ORDER BY id").fetchall()
            for table in ("fs_study", "fs_study_target")
        ]
    finally:
        conn.close()


@pytest.mark.parametrize(
    ("method", "path", "body"),
    [("GET", STUDY, None), ("POST", STUDY, STUDY_BODY), ("PUT", STUDY_TARGET, TARGET_BODY)],
)
def test_study_routes_refuse_no_key_and_a_vault_key(personal_client, method, path, body):
    personal_client.post("/api/career/unlock")
    vault_key = personal_client.post("/api/vault/unlock").json()["key"]
    for headers in ({}, {"X-Career-Key": vault_key}):
        response = personal_client.request(method, path, json=body, headers=headers)
        assert (response.status_code, response.json()) == (
            403,
            {"detail": "Flight School is locked."},
        )
    assert _study_rows() == [[], []]


def test_study_is_open_in_sample(sample_client):
    assert sample_client.get(STUDY).status_code == 200
    logged = sample_client.post(STUDY, json=STUDY_BODY | {"mode": "sample"})
    assert logged.status_code == 200
    saved = sample_client.put(STUDY_TARGET, json=TARGET_BODY | {"mode": "sample"})
    assert saved.status_code == 200


def test_logging_study_counts_today_and_answers_with_the_new_totals(personal_client):
    c = _keyed(personal_client)
    first = c.get(STUDY).json()
    assert (first["month_minutes"], first["target_minutes"]) == (0, 0)
    assert first["weeks"][-1] == {"start": "2026-11-23", "minutes": 0}  # NOW is a Sunday
    for amount in (15, 30, 60):
        response = c.post(STUDY, json=STUDY_BODY | {"minutes": amount})
        assert response.status_code == 200
    view = response.json()
    assert view["month_minutes"] == 105
    assert view["weeks"][-1]["minutes"] == 105
    assert view == c.get(STUDY).json()
    assert [row[1] for row in _study_rows()[0]] == ["2026-11-29"] * 3


def test_a_study_log_whose_answer_cant_be_read_saves_nothing(personal_client, monkeypatch):
    c = _keyed(personal_client)

    def broken(conn, today):
        raise RuntimeError("made-up read failure")

    monkeypatch.setattr(flight_routes, "study_view", broken)
    with pytest.raises(RuntimeError, match="made-up read failure"):
        c.post(STUDY, json=STUDY_BODY)
    assert _study_rows() == [[], []]


def test_study_goes_by_the_macs_local_date(tmp_path, monkeypatch, toronto_clock):
    app = _app(tmp_path, monkeypatch)
    app.state.clock = lambda: datetime(2026, 11, 30, 3, 0, tzinfo=UTC)  # Sunday evening here
    c = _keyed(_client(app))
    view = c.post(STUDY, json=STUDY_BODY).json()
    assert view["weeks"][-1] == {"start": "2026-11-23", "minutes": 30}
    assert [row[1] for row in _study_rows()[0]] == ["2026-11-29"]


def test_logging_study_for_a_skill(personal_client):
    c = _keyed(personal_client)
    _open_recommendation(DbKind.PERSONAL, "Practise an imaginary hitch")
    response = c.post(STUDY, json=STUDY_BODY | {"skill": "Imaginary knot tying"})
    assert response.status_code == 200
    assert response.json()["skills"] == [{"name": "Imaginary knot tying", "category": 1}]
    assert _study_rows()[0][0][3] is not None  # linked to the skill


def test_study_for_an_unknown_skill_is_422(personal_client):
    c = _keyed(personal_client)
    response = c.post(STUDY, json=STUDY_BODY | {"skill": "No such made-up skill"})
    assert response.status_code == 422
    assert response.json() == {
        "detail": "No skill by that name yet; accept its new skill proposal first."
    }
    assert _study_rows() == [[], []]


@pytest.mark.parametrize(
    "change",
    [
        {"minutes": 20},
        {"minutes": 0},
        {"minutes": 600},
        {"minutes": "30"},
        {"minutes": True},
        {"skill": 3},
        {"day": "2026-01-01"},  # the page never picks the day
    ],
)
def test_a_badly_shaped_study_log_is_422(personal_client, change):
    c = _keyed(personal_client)
    assert c.post(STUDY, json=STUDY_BODY | change).status_code == 422
    assert _study_rows() == [[], []]


@pytest.mark.parametrize("target", [0, 3000])
def test_setting_the_target(personal_client, target):
    c = _keyed(personal_client)
    c.put(STUDY_TARGET, json=TARGET_BODY)
    response = c.put(STUDY_TARGET, json=TARGET_BODY | {"minutes_per_week": target})
    assert response.status_code == 200
    assert response.json()["target_minutes"] == target
    assert c.get(STUDY).json()["target_minutes"] == target


@pytest.mark.parametrize("bad", [-1, 3001, 2**70, 1.5, 90.0, "90", True, None])
def test_a_bad_target_is_422(personal_client, bad):
    c = _keyed(personal_client)
    response = c.put(STUDY_TARGET, json=TARGET_BODY | {"minutes_per_week": bad})
    assert response.status_code == 422
    assert _study_rows() == [[], []]


MODE_WRITES = [
    ("POST", STUDY, {"minutes": 30, "skill": None}),
    ("PUT", STUDY_TARGET, {"minutes_per_week": 90}),
    ("POST", DECIDE.format(1), {"action": "accept", "payload": None}),
    ("POST", SEND.format(1), {}),
]


@pytest.mark.parametrize(
    ("kind", "loaded"),
    [(DbKind.PERSONAL, "sample"), (DbKind.SAMPLE, "personal")],
    ids=["now-personal", "now-sample"],
)
@pytest.mark.parametrize(("method", "path", "body"), MODE_WRITES)
def test_a_write_from_the_other_mode_is_refused_before_any_database_opens(
    tmp_path, monkeypatch, kind, loaded, method, path, body
):
    c = _client(_app(tmp_path, monkeypatch, kind=kind))
    if kind == DbKind.PERSONAL:  # Sample mode has no key
        _keyed(c)

    def never(*args):
        raise AssertionError("no database may be opened")

    monkeypatch.setattr(flight_routes, "open_database", never)
    response = c.request(method, path, json=body | {"mode": loaded})
    assert response.status_code == 409
    assert response.json() == {"detail": "The app's mode changed; reload to continue."}


@pytest.mark.parametrize("extra", [{}, {"mode": "other"}], ids=["missing", "unknown"])
@pytest.mark.parametrize(("method", "path", "body"), MODE_WRITES)
def test_a_write_must_say_its_mode(personal_client, method, path, body, extra):
    c = _keyed(personal_client)
    assert c.request(method, path, json=body | extra).status_code == 422


def test_the_other_mode_leaves_proposals_recommendations_and_study_alone(personal_client):
    c = _keyed(personal_client)
    title = "Tie an imaginary reef knot"
    rid = _open_recommendation(DbKind.PERSONAL, title)
    [pid] = _propose(QUOTED)

    def snapshot() -> list:
        with _personal_store() as store:
            return [store.pending(), store.recommendations(), store.examples()] + _study_rows()

    before = snapshot()
    assert _decide(c, pid, "accept", mode="sample").status_code == 409
    assert _send(c, rid, mode="sample").status_code == 409
    assert c.post(STUDY, json=STUDY_BODY | {"mode": "sample"}).status_code == 409
    assert c.put(STUDY_TARGET, json=TARGET_BODY | {"mode": "sample"}).status_code == 409
    assert snapshot() == before
    assert _tasks_titled(DbKind.PERSONAL, title) == []


def test_study_for_a_skill_with_a_broken_character_is_422(personal_client):
    c = _keyed(personal_client)
    # JSON can spell half of a surrogate pair, which the database can't be asked for.
    response = c.post(
        STUDY,
        content=b'{"minutes": 15, "skill": "\\ud800", "mode": "personal"}',
        headers={"content-type": "application/json"},
    )
    assert response.status_code == 422
    assert _study_rows() == [[], []]


# --- Your own points --------------------------------------------------------------------


def _point(client, text="Wrote a short guide for a tool", month="2026-10", mode="personal"):
    return client.post(LOG_POINTS, json={"month": month, "text": text, "mode": mode})


def test_post_own_point_returns_the_log_with_it_pending(personal_client):
    c = _keyed(personal_client)
    _propose(QUOTED)
    response = _point(c)
    assert response.status_code == 200
    cards = response.json()["pending"]
    own = [p for p in cards if p.get("own")]
    assert len(own) == 1
    assert own[0]["payload"]["text"] == "Wrote a short guide for a tool"
    assert own[0]["source"] is None and own[0]["quote_found"] is None


def test_post_own_point_on_a_draft_month_is_409(personal_client):
    c = _keyed(personal_client)
    assert _put_draft(c, "Some notes").status_code == 200
    assert _point(c).status_code == 409


def test_post_own_point_with_empty_text_is_422(personal_client):
    c = _keyed(personal_client)
    _propose(QUOTED)
    assert _point(c, text="  ").status_code == 422


@pytest.mark.parametrize("text", ["a\x07b", "two\nlines", "flip \u202e this", "x" * 301])
def test_post_own_point_with_odd_text_is_422(personal_client, text):
    c = _keyed(personal_client)
    _propose(QUOTED)
    assert _point(c, text=text).status_code == 422


def test_post_own_point_wrong_mode_is_refused(personal_client):
    c = _keyed(personal_client)
    _propose(QUOTED)
    assert _point(c, mode="sample").status_code == 409
