"""Tests for src/aicity/flight_context.py: the context text the model reads and the local
run (made-up text only; the model is always a fake transport)."""

import json
from datetime import UTC, datetime

import httpx
import pytest

from aicity import config, flight_context
from aicity.db import DbKind, db_path, open_database
from aicity.flight_context import context_text, run_local
from aicity.flight_local import OLLAMA_URL
from aicity.flight_store import FlightConflict, FlightError, FlightStore
from aicity.tasks import TaskStore

NOW = datetime(2026, 11, 29, 15, 0, tzinfo=UTC)
EXAMPLE = {
    "kind": "example",
    "payload": {"competency": "2.1", "situation": "S", "action": "A", "outcome": "O"},
}
SKILL = {
    "kind": "new_skill",
    "payload": {
        "name": "Design review",
        "category": 1,
        "level": 2,
        "related": [],
        "competencies": [],
    },
}


@pytest.fixture
def store(tmp_path, monkeypatch):
    monkeypatch.setenv(config.DATA_DIR_ENV, str(tmp_path))
    conn = open_database(db_path(DbKind.PERSONAL), DbKind.PERSONAL)
    yield FlightStore(conn, TaskStore(conn, stale_after_days=7), clock=lambda: NOW)
    conn.close()


def fake_model(monkeypatch, answer=None, *, during=None):
    """Swap the HTTP client for one that answers itself. Returns what was built and sent."""
    seen = {"kwargs": [], "requests": []}
    real = httpx.Client

    def handler(request: httpx.Request) -> httpx.Response:
        seen["requests"].append(request)
        if during is not None:
            during()
        content = json.dumps([EXAMPLE]) if answer is None else answer
        return httpx.Response(200, json={"message": {"content": content}})

    def client(**kwargs):
        seen["kwargs"].append(kwargs)
        return real(transport=httpx.MockTransport(handler), **kwargs)

    monkeypatch.setattr(flight_context.httpx, "Client", client)
    return seen


def test_context_text_has_every_section(store):
    ids = store.add_proposals("2026-10", [SKILL])
    store.decide(ids[0], "accept")
    text = context_text(store)
    assert text.startswith("SKILLS\n- Design review (category 1, level 2)\nCOMPETENCIES\n")
    assert "[empty] 2.1 " in text
    assert "OPEN RECOMMENDATIONS" in text and "RESUME (section, then item id: text;" in text


def test_run_local_asks_this_mac_only_and_saves_the_answer(store, monkeypatch):
    store.save_draft("2026-10", "I checked a made-up part.")
    seen = fake_model(monkeypatch)
    ids = run_local(store, "2026-10", "some-model:8b")
    assert seen["kwargs"] == [{"trust_env": False}]
    [request] = seen["requests"]
    assert str(request.url) == OLLAMA_URL and request.url.host == "127.0.0.1"
    body = json.loads(request.content)
    assert body["model"] == "some-model:8b"
    sent = body["messages"][1]["content"]
    assert context_text(store) in sent and sent.endswith("I checked a made-up part.")
    assert [p["id"] for p in store.pending("2026-10")] == ids and len(ids) == 1


def test_a_bad_answer_saves_nothing(store, monkeypatch):
    store.save_draft("2026-10", "Made-up notes.")
    fake_model(monkeypatch, "not json")
    with pytest.raises(FlightError, match="couldn't be used"):
        run_local(store, "2026-10", "m")
    assert store.pending() == [] and store.month_status("2026-10")["status"] == "draft"


def _from_elsewhere(decide=False):
    """Another program (its own connection) adds proposals while the model is running."""
    conn = open_database(db_path(DbKind.PERSONAL), DbKind.PERSONAL)
    try:
        other = FlightStore(conn, TaskStore(conn, stale_after_days=7), clock=lambda: NOW)
        ids = other.add_proposals("2026-10", [SKILL])
        if decide:
            other.decide(ids[0], "reject")
    finally:
        conn.close()


@pytest.mark.parametrize("decide", [False, True], ids=["proposed", "done"])
def test_only_if_draft_refuses_when_proposals_arrived_during_the_run(store, monkeypatch, decide):
    store.save_draft("2026-10", "Made-up notes.")
    fake_model(monkeypatch, during=lambda: _from_elsewhere(decide))
    with pytest.raises(FlightConflict, match="already been analysed"):
        run_local(store, "2026-10", "m", only_if_draft=True)
    rows = store.conn.execute("SELECT kind FROM fs_proposals").fetchall()
    assert [tuple(r) for r in rows] == [("new_skill",)]


def test_without_only_if_draft_a_proposed_month_can_still_gain_proposals(store):
    store.add_proposals("2026-10", [SKILL])
    store.add_proposals("2026-10", [EXAMPLE])
    assert len(store.pending("2026-10")) == 2


def test_only_if_draft_refuses_a_month_with_no_draft_and_leaves_no_row(store):
    with pytest.raises(FlightConflict, match="already been analysed"):
        store.add_proposals("2026-10", [EXAMPLE], only_if_draft=True)
    assert store.month_status("2026-10")["status"] is None and store.pending() == []
