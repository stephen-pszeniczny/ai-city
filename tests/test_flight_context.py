"""Tests for src/aicity/flight_context.py: the context text the model reads and the local
run (made-up text only; the model is always a fake transport)."""

import json
from datetime import UTC, datetime

import httpx
import pytest

from aicity import config, flight_context
from aicity.db import DbKind, db_path, open_database
from aicity.flight_context import context_text, run_local, visible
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


# --- Hidden characters ------------------------------------------------------------------

# Right-to-left override, zero-width space, zero-width joiner, line separator.
HIDDEN = [
    ("\u202e", "\\u202e"),
    ("\u200b", "\\u200b"),
    ("\u200d", "\\u200d"),
    ("\u2028", "\\u2028"),
]


@pytest.mark.parametrize(
    ("char", "shown"),
    [
        *HIDDEN,
        ("\u200c", "\\u200c"),  # the other joiner: no exception either
        ("\u2029", "\\u2029"),  # paragraph separator
        ("\n", "\\n"),
        ("\r", "\\r"),
        ("\x1b", "\\x1b"),
        ("\x9b", "\\x9b"),
        ("\U000e0041", "\\U000e0041"),
    ],
)
def test_visible_spells_out_hidden_characters(char, shown):
    assert visible(f"a{char}b") == f"a{shown}b"


def test_visible_keeps_ordinary_text_and_tabs():
    text = "Caf\xe9\tcost $40 — done \U0001f527 \xa0 \\n"
    assert visible(text) == text


@pytest.mark.parametrize(("char", "shown"), [*HIDDEN, ("\n", "\\n")])
def test_context_text_spells_out_every_stored_line(store, monkeypatch, char, shown):
    bad = f"bad{char}text"
    ids = store.add_proposals(
        "2026-10",
        [
            {"kind": "new_skill", "payload": {**SKILL["payload"], "name": "Skill"}},
            {
                "kind": "recommendation",
                "payload": {
                    "skill": "Skill",
                    "kind": "task",
                    "title": "T",
                    "provider": "",
                    "url": None,
                    "price": "",
                    "free": True,
                },
            },
        ],
    )
    for pid in ids:
        store.decide(pid, "accept")
    # Straight into the tables: whatever is stored, the printed line must be safe.
    store.conn.execute("UPDATE fs_skills SET name = ?", (bad,))
    store.conn.execute("UPDATE fs_recommendations SET title = ?", (bad,))
    sections = [{"title": bad, "items": [{"id": 7, "text": bad}]}]
    monkeypatch.setattr(flight_context, "resume_sections", lambda *a, **k: sections)
    text = context_text(store)
    ok = f"bad{shown}text"
    lines = text.split("\n")
    assert f"- {ok} (category 1, level 2)" in lines
    assert f"- {ok}: {ok}" in lines
    assert f"## {ok}" in lines and f"7: {ok}" in lines
    assert bad not in text
    assert store.skills()[0]["name"] == bad  # saved data is never changed


def test_the_local_model_gets_the_escaped_context_and_the_notes_as_saved(store, monkeypatch):
    monkeypatch.setattr(
        flight_context,
        "resume_sections",
        lambda *a, **k: [{"title": "Work", "items": [{"id": 1, "text": "a\u202eb"}]}],
    )
    notes = "Made-up\u200bnotes."
    store.save_draft("2026-10", notes)
    seen = fake_model(monkeypatch)
    run_local(store, "2026-10", "m")
    sent = json.loads(seen["requests"][0].content)["messages"][1]["content"]
    assert "1: a\\u202eb" in sent and "\u202e" not in sent
    # The notes go as saved: quotes are looked up in the saved write-up.
    assert sent.endswith(notes)


def test_a_draft_changed_during_the_run_is_refused_only_with_only_if_draft(store, monkeypatch):
    store.save_draft("2026-10", "Made-up notes.")
    fake_model(monkeypatch, during=lambda: store.save_draft("2026-10", "Edited made-up notes."))
    with pytest.raises(FlightConflict, match="changed during analysis"):
        run_local(store, "2026-10", "m", only_if_draft=True)
    assert store.pending() == [] and store.month_status("2026-10")["status"] == "draft"


def test_the_command_line_run_saves_even_if_the_draft_changed(store, monkeypatch):
    store.save_draft("2026-10", "Made-up notes.")
    fake_model(monkeypatch, during=lambda: store.save_draft("2026-10", "Edited made-up notes."))
    assert len(run_local(store, "2026-10", "m")) == 1


@pytest.mark.parametrize(
    "code",
    [
        0x034F,  # combining grapheme joiner
        0x115F,  # Hangul fillers
        0x1160,
        0x3164,
        0xFFA0,
        0xE0000,  # the tag block
        0xE0041,
        0xE007F,
        0xE0080,
        0xE0100,  # supplementary variation selectors
        0xE01EF,
        0xE000,  # private use
        0x10FFFD,
        0x0378,  # unassigned
        0xFFFF,
        0xE01F0,
    ],
)
def test_visible_spells_out_other_invisible_and_unreadable_code_points(code):
    shown = chr(code).encode("unicode_escape").decode()
    assert shown.startswith("\\")
    assert visible(f"a{chr(code)}b") == f"a{shown}b"


def test_visible_keeps_the_emoji_variation_selector():
    text = "❤" + chr(0xFE0F) + " e" + chr(0x0301)
    assert visible(text) == text
