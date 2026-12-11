"""The Competencies read model (src/aicity/flight_competencies.py).

Every example here is made up.
"""

import hashlib
import json
from collections import Counter
from datetime import UTC, datetime

import pytest

from aicity.competencies import CATEGORIES, COMPETENCIES, LIMITS, competency
from aicity.db import DbKind, open_database
from aicity.flight_competencies import competencies_view, competency_statuses, example_view
from aicity.flight_store import FlightConflict, FlightError, FlightNotFound, FlightStore
from aicity.tasks import TaskStore

NOW = datetime(2026, 12, 2, 15, 0, tzinfo=UTC)


@pytest.fixture
def store(tmp_path):
    conn = open_database(tmp_path / "sample.db", DbKind.SAMPLE)
    yield FlightStore(
        conn, TaskStore(conn, stale_after_days=7, clock=lambda: NOW), clock=lambda: NOW
    )
    conn.close()


def add_example(
    store, competency_id="1.3", month="2026-10", situation="S", action="A", outcome="O"
) -> int:
    payload = {
        "competency": competency_id,
        "situation": situation,
        "action": action,
        "outcome": outcome,
    }
    [pid] = store.add_proposals(month, [{"kind": "example", "payload": payload}])
    store.decide(pid, "accept")
    return store.examples()[-1]["id"]


def row(view, competency_id) -> dict:
    [found] = [c for g in view["categories"] for c in g["competencies"] if c["id"] == competency_id]
    return found


def test_empty_database_lists_all_34_as_none(store):
    view = competencies_view(store)
    assert (view["ready"], view["total"], view["drafts"]) == (0, 34, 0)
    assert [g["category"] for g in view["categories"]] == [1, 2, 3, 4, 5, 6, 7]
    assert [g["name"] for g in view["categories"]] == list(CATEGORIES.values())
    assert [len(g["competencies"]) for g in view["categories"]] == [10, 3, 5, 2, 6, 5, 3]
    listed = [c for g in view["categories"] for c in g["competencies"]]
    assert [(c["id"], c["short"]) for c in listed] == [(c.id, c.short) for c in COMPETENCIES]
    assert all(c["status"] == "none" and c["examples"] == [] for c in listed)


def test_a_draft_example_makes_its_competency_a_draft(store):
    first = add_example(store)
    view = competencies_view(store)
    assert (view["ready"], view["drafts"]) == (0, 1)
    assert row(view, "1.3")["status"] == "draft"
    assert row(view, "1.3")["examples"] == [
        {
            "id": first,
            "status": "draft",
            "month": "2026-10",
            "lengths": {"situation": 1, "action": 1, "outcome": 1},
        }
    ]
    assert row(view, "1.4")["status"] == "none"


def test_drafts_counts_competencies_not_examples(store):
    add_example(store)
    add_example(store, month="2026-11")
    add_example(store, "2.1", month="2026-09")
    assert competencies_view(store)["drafts"] == 2


def test_one_ready_example_makes_the_competency_ready(store):
    first = add_example(store)
    second = add_example(store, month="2026-11")
    store.set_example_status(second, "ready")
    view = competencies_view(store)
    assert row(view, "1.3")["status"] == "ready"
    assert (view["ready"], view["drafts"]) == (1, 0)
    assert view["ready"] == store.coverage()[0]
    assert [(e["id"], e["status"]) for e in row(view, "1.3")["examples"]] == [
        (first, "draft"),
        (second, "ready"),
    ]


def test_lengths_are_trimmed_code_points(store):
    example_id = add_example(store)
    store.conn.execute(  # stored untrimmed, so the view's own trim is what's measured
        "UPDATE fs_examples SET situation = ?, action = ?, outcome = ? WHERE id = ?",
        ("  ab\U0001f680 \n", "\té ", "four", example_id),
    )
    [listed] = row(competencies_view(store), "1.3")["examples"]
    assert listed["lengths"] == {"situation": 3, "action": 1, "outcome": 4}


def test_the_list_carries_no_example_text(store):
    add_example(
        store,
        situation="Imaginary situation zebra-9",
        action="I did the walrus-4 thing",
        outcome="Made-up outcome otter-7",
    )
    sent = json.dumps(competencies_view(store))
    for phrase in ("zebra-9", "walrus-4", "otter-7"):
        assert phrase not in sent


def test_limits_come_from_the_engine(store):
    example_id = add_example(store)
    assert competencies_view(store)["limits"] == LIMITS
    assert example_view(store, example_id)["limits"] == LIMITS


def test_competency_statuses_covers_all_34_in_order():
    statuses = competency_statuses(
        [("1.3", "draft"), ("1.3", "ready"), ("1.3", "draft"), ("2.1", "draft")]
    )
    assert list(statuses) == [c.id for c in COMPETENCIES]
    assert (statuses["1.3"], statuses["2.1"], statuses["7.3"]) == ("ready", "draft", "none")
    assert Counter(statuses.values()) == {"none": 32, "ready": 1, "draft": 1}


def test_example_view_has_the_text_and_the_official_wording(store):
    example_id = add_example(store, situation="S one", action="I acted", outcome="O one")
    assert example_view(store, example_id) == {
        "id": example_id,
        "competency_id": "1.3",
        "short": "Technical risk",
        "official": competency("1.3").name,
        "status": "draft",
        "month": "2026-10",
        "situation": "S one",
        "action": "I acted",
        "outcome": "O one",
        "updated_at": "2026-12-02T15:00:00Z",
        "revision": hashlib.sha256(json.dumps(["S one", "I acted", "O one"]).encode()).hexdigest(),
        "limits": LIMITS,
    }


def test_the_revision_follows_the_text_not_the_status(store):
    example_id = add_example(store)
    first = example_view(store, example_id)["revision"]
    store.set_example_status(example_id, "ready")
    assert example_view(store, example_id)["revision"] == first
    store.edit_example(example_id, "S", "A", "Other")
    assert example_view(store, example_id)["revision"] != first


def test_moving_text_between_parts_changes_the_revision(store):
    one = add_example(store, situation="ab", action="c")
    two = add_example(store, month="2026-11", situation="a", action="bc")
    assert example_view(store, one)["revision"] != example_view(store, two)["revision"]


def test_a_second_save_in_the_same_second_is_refused(store):
    """The clock never moves here, so a stamp couldn't tell the two saves apart."""
    example_id = add_example(store)
    opened = example_view(store, example_id)["revision"]
    store.edit_example(example_id, "S", "First save", "O", expected_revision=opened)
    with pytest.raises(FlightConflict, match="changed since you opened it"):
        store.edit_example(example_id, "S", "Second save", "O", expected_revision=opened)
    assert store.example(example_id)["action"] == "First save"


def test_a_missing_example_is_not_found(store):
    with pytest.raises(FlightNotFound):
        store.example(999)
    with pytest.raises(FlightNotFound):
        example_view(store, 999)
    with pytest.raises(FlightNotFound):
        store.edit_example(999, "S", "A", "O", expected_revision="0" * 64)


@pytest.mark.parametrize("part", ["situation", "action", "outcome"])
def test_a_broken_character_is_refused(store, part):
    example_id = add_example(store)
    before = store.example(example_id)
    parts = {"situation": "S", "action": "A", "outcome": "O", part: "half \ud83d"}
    with pytest.raises(FlightError, match="broken character"):
        store.edit_example(example_id, **parts)
    assert store.example(example_id) == before


# --- Progress per category --------------------------------------------------------------------

from datetime import date

TODAY = date(2026, 12, 11)


def ready_example(store, competency_id, month="2026-10"):
    example_id = add_example(store, competency_id, month=month)
    store.set_example_status(example_id, "ready")
    return example_id


def history(view, category):
    return next(g for g in view["categories"] if g["category"] == category)["history"]


def test_history_is_cumulative_and_has_six_months(store):
    ready_example(store, "1.1", "2026-08")
    ready_example(store, "1.2", "2026-10")
    view = competencies_view(store, TODAY)
    assert view["history_months"] == [
        "2026-07",
        "2026-08",
        "2026-09",
        "2026-10",
        "2026-11",
        "2026-12",
    ]
    assert history(view, 1) == [0, 1, 1, 2, 2, 2]


def test_a_month_with_nothing_ready_is_zero(store):
    ready_example(store, "2.1", "2026-12")
    assert history(competencies_view(store, TODAY), 2) == [0, 0, 0, 0, 0, 1]


def test_ready_before_the_window_counts_from_the_start(store):
    ready_example(store, "1.1", "2026-01")
    assert history(competencies_view(store, TODAY), 1) == [1, 1, 1, 1, 1, 1]


def test_an_example_set_back_to_draft_stops_counting(store):
    example_id = ready_example(store, "1.1", "2026-09")
    store.set_example_status(example_id, "draft")
    assert history(competencies_view(store, TODAY), 1) == [0] * 6


def test_history_with_no_examples_is_six_zeros(store):
    view = competencies_view(store, TODAY)
    assert all(g["history"] == [0] * 6 for g in view["categories"])


def test_two_ready_examples_for_one_competency_count_once(store):
    ready_example(store, "1.1", "2026-09")
    ready_example(store, "1.1", "2026-10")
    assert history(competencies_view(store, TODAY), 1) == [0, 0, 1, 1, 1, 1]


def test_ready_without_a_month_uses_when_it_was_saved(store):
    example_id = ready_example(store, "1.1", "2026-10")
    store.conn.execute("UPDATE fs_examples SET month = NULL WHERE id = ?", (example_id,))
    store.conn.commit()
    assert history(competencies_view(store, TODAY), 1) == [0, 0, 0, 0, 0, 1]  # saved 2026-12-02
