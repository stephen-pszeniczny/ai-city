"""Tests for the Monthly log view (src/aicity/flight_log.py).

Every log, skill and example here is made up.
"""

from datetime import UTC, date, datetime

import pytest

from aicity.competencies import LIMITS
from aicity.db import DbKind, open_database
from aicity.flight_log import current_log_month, log_month, log_view, quote_found
from aicity.flight_proposals import KINDS
from aicity.flight_store import DRAFT_MAX, FlightStore
from aicity.tasks import TaskStore

NOW = datetime(2026, 12, 2, 15, 0, tzinfo=UTC)
TODAY = date(2026, 12, 2)


@pytest.fixture
def conn(tmp_path):
    c = open_database(tmp_path / "sample.db", DbKind.SAMPLE)
    yield c
    c.close()


@pytest.fixture
def store(conn):
    tasks = TaskStore(conn, stale_after_days=7, clock=lambda: NOW)
    return FlightStore(conn, tasks, clock=lambda: NOW)


def item(proposal_kind, /, **payload):
    return {"kind": proposal_kind, "payload": payload}


def skill(name, category, level=2):
    return item("new_skill", name=name, category=category, level=level, related=[], competencies=[])


def bullet(skills=(), competencies=(), **extra):
    return item(
        "bullet",
        text="Checked a made-up widget",
        skills=list(skills),
        competencies=list(competencies),
        **extra,
    )


def level_change(name, to=3, **extra):
    return item("level_change", skill=name, to=to, evidence="", **extra)


def recommendation(name):
    return item(
        "recommendation",
        skill=name,
        kind="course",
        title="Widget basics",
        provider="",
        url=None,
        price="Free",
        free=True,
    )


EXAMPLE = item("example", competency="2.2", situation="S", action="I wrote", outcome="O")
RESUME = item("resume_change", section="Experience", action="add", item=None, text="Widgets")


def known_skill(store, name="Design review", category=4, level=2, month="2026-09"):
    """A skill accepted in an earlier month."""
    [pid] = store.add_proposals(month, [skill(name, category, level)])
    store.decide(pid, "accept")


@pytest.mark.parametrize(
    ("today", "month"),
    [
        (date(2027, 1, 1), "2026-12"),
        (date(2027, 1, 31), "2026-12"),
        (date(2026, 12, 31), "2026-11"),
        (date(2026, 3, 31), "2026-02"),
    ],
)
def test_log_month_is_the_month_before(today, month):
    assert log_month(today) == month


@pytest.mark.parametrize(
    ("source", "found"),
    [
        ("checked the widget", True),
        ("  checked   the\n widget ", True),
        ("CHECKED The Widget", True),
        ("checked a gadget", False),
        ("", False),
        ("  \n ", False),
    ],
)
def test_quote_found(source, found):
    assert quote_found(source, "Monday: I  Checked\nthe widget twice.") is found


def test_a_quote_is_not_found_in_an_empty_draft():
    assert quote_found("widget", "") is False


def test_empty_month(store):
    assert log_view(store, TODAY) == {
        "month": "2026-11",
        "status": None,
        "draft": "",
        "draft_max": DRAFT_MAX,
        "limits": LIMITS,
        "pending": [],
        "counts": {kind: {"decided": 0, "total": 0} for kind in KINDS},
        "decided": {"accepted": 0, "edited": 0, "rejected": 0},
        "summary": None,
    }


def test_a_draft_month(store):
    store.save_draft("2026-11", "Checked the widget.")
    view = log_view(store, TODAY)
    assert (view["status"], view["draft"]) == ("draft", "Checked the widget.")
    assert view["summary"] is None


def test_a_proposed_months_categories(store):
    known_skill(store, "Design review", 4)
    known_skill(store, "Welding", 6, month="2026-08")
    cases = [
        (EXAMPLE, 2),
        (skill("New thing", 5), 5),
        (level_change("design REVIEW"), 4),
        (level_change("Nope"), None),
        (recommendation("WELDING"), 6),
        (recommendation("Nope"), None),
        (bullet(["Welding"], ["3.1", "7.1"]), 3),  # the competency comes first
        (bullet(["welding", "Design review"]), 6),  # then the first named skill
        (bullet(["Nope", "Welding"]), None),  # only the first named skill
        (bullet(), None),
        (RESUME, None),
    ]
    ids = store.add_proposals("2026-11", [proposal for proposal, _ in cases])
    view = log_view(store, TODAY)
    assert view["status"] == "proposed"
    assert [p["id"] for p in view["pending"]] == ids  # oldest first
    assert [p["category"] for p in view["pending"]] == [category for _, category in cases]


def test_extra_fields_are_only_on_their_own_kind(store):
    known_skill(store, "Design review", 4, level=2)
    store.add_proposals(
        "2026-11",
        [EXAMPLE, level_change("DESIGN review", to=4), level_change("Nope"), bullet()],
    )
    example, change, unknown, other = log_view(store, TODAY)["pending"]
    base = {"id", "kind", "payload", "category", "source", "quote_found", "own"}
    assert set(example) == base | {"competency_short"}
    assert example["competency_short"] == "Written communication"
    assert set(change) == base | {"current_level"}
    assert change["current_level"] == 2
    assert unknown["current_level"] is None
    assert set(other) == base


def resume_change(action, item_id, text="New widgets"):
    return item("resume_change", section="Experience", action=action, item=item_id, text=text)


def test_a_resume_replace_or_remove_shows_the_items_current_text(store, conn):
    stamp = "2026-12-01T00:00:00Z"
    conn.execute("INSERT INTO fs_resume_sections (id, position, title) VALUES (1, 0, 'Projects')")
    conn.executemany(
        "INSERT INTO fs_resume_items (id, section_id, position, text, archived_at, updated_at) "
        "VALUES (?, 1, ?, ?, ?, ?)",
        [(5, 0, "Sorted made-up widgets", None, stamp), (6, 1, "Old widgets", stamp, stamp)],
    )
    store.add_proposals(
        "2026-11",
        [
            resume_change("replace", 5),
            resume_change("remove", 5, text=""),
            resume_change("remove", 99),  # no such item
            resume_change("replace", 6),  # archived: no longer current
            resume_change("replace", 2**70),  # too big for the database to look up
            RESUME,  # an add changes no item
        ],
    )
    *changes, added = log_view(store, TODAY)["pending"]
    assert [p["current_item_text"] for p in changes] == [
        "Sorted made-up widgets",
        "Sorted made-up widgets",
        None,
        None,
        None,
    ]
    # The section the item is really in, whatever the proposal calls it ("Experience").
    assert [p["current_item_section"] for p in changes] == [
        "Projects",
        "Projects",
        None,
        None,
        None,
    ]
    assert "current_item_text" not in added and "current_item_section" not in added


def test_the_quote_is_lifted_out_and_checked(store):
    store.save_draft("2026-11", "Monday I checked the\n widget.")
    store.add_proposals(
        "2026-11",
        [bullet(source="CHECKED the widget"), bullet(source="painted a fence"), bullet()],
    )
    pending = log_view(store, TODAY)["pending"]
    assert [(p["source"], p["quote_found"]) for p in pending] == [
        ("CHECKED the widget", True),
        ("painted a fence", False),
        (None, None),
    ]
    assert all("source" not in p["payload"] for p in pending)
    assert pending[0]["payload"] == bullet()["payload"]
    # Only the view drops it; the stored proposal keeps its quote.
    assert store.pending("2026-11")[0]["payload"]["source"] == "CHECKED the widget"


def test_counts_cover_this_month_only(store):
    known_skill(store)  # 2026-09: not counted
    store.add_proposals("2026-12", [RESUME])  # a later month, also waiting: not shown
    ids = store.add_proposals("2026-11", [bullet(), bullet(), bullet(), EXAMPLE])
    store.decide(ids[0], "accept")
    store.decide(ids[1], "reject")
    store.decide(ids[3], "edit", {**EXAMPLE["payload"], "outcome": "Better"})
    view = log_view(store, TODAY)
    assert view["counts"] == {kind: {"decided": 0, "total": 0} for kind in KINDS} | {
        "bullet": {"decided": 2, "total": 3},
        "example": {"decided": 1, "total": 1},
    }
    assert view["decided"] == {"accepted": 1, "edited": 1, "rejected": 1}
    assert [p["id"] for p in view["pending"]] == [ids[2]]
    assert view["summary"] is None


def test_a_done_month_has_its_summary(store):
    known_skill(store, "Design review", 4, level=2)
    store.log_study("2026-11-20", 45)
    ids = store.add_proposals(
        "2026-11", [bullet(), bullet(), bullet(), level_change("Design review", to=3)]
    )
    store.decide(ids[0], "accept")
    store.decide(ids[1], "accept")
    store.decide(ids[2], "reject")
    store.decide(ids[3], "accept")
    view = log_view(store, TODAY)
    assert (view["status"], view["pending"]) == ("done", [])
    assert view["summary"] == {
        "competencies_new": 0,
        "level_changes": [{"skill": "Design review", "from": 2, "to": 3}],
        "bullets": 2,
        "study_minutes": 45,
        "resume_label": None,
    }


def test_the_log_month_is_last_month_when_nothing_is_waiting(store):
    store.save_draft("2026-09", "An old draft that was never analysed")
    assert current_log_month(store, TODAY) == "2026-11"


def test_an_unfinished_review_stays_after_the_calendar_moves_on(store):
    store.save_draft("2026-09", "September's words.")
    [september] = store.add_proposals("2026-09", [bullet(source="september's words")])
    store.add_proposals("2026-10", [bullet()])  # newer, also waiting
    assert current_log_month(store, TODAY) == "2026-09"  # the oldest comes first
    view = log_view(store, TODAY)
    assert (view["month"], view["status"]) == ("2026-09", "proposed")
    assert view["draft"] == "September's words."
    assert [p["id"] for p in view["pending"]] == [september]
    assert view["pending"][0]["quote_found"] is True
    assert view["counts"]["bullet"] == {"decided": 0, "total": 1}


def test_finishing_the_old_months_returns_to_last_month(store):
    [september] = store.add_proposals("2026-09", [bullet()])
    [october] = store.add_proposals("2026-10", [bullet()])
    store.decide(september, "accept")
    assert log_view(store, TODAY)["month"] == "2026-10"
    store.decide(october, "reject")
    view = log_view(store, TODAY)
    assert (view["month"], view["status"], view["pending"]) == ("2026-11", None, [])


def test_an_own_point_is_marked_and_has_no_quote(store):
    store.add_proposals("2026-11", [bullet()])
    store.add_own_point("2026-11", "Wrote a short guide for a tool")
    first, own = log_view(store, TODAY)["pending"]
    assert (first["own"], own["own"]) == (False, True)
    assert own["source"] is None and own["quote_found"] is None
    assert "source" not in own["payload"]
