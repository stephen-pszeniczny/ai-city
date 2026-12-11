"""Flight School store: drafts, proposals and what accepting them does.

Every log, skill and example here is made up.
"""

import re
import threading
from concurrent.futures import ThreadPoolExecutor
from datetime import UTC, datetime, timedelta

import pytest

from aicity import flight_store
from aicity.competencies import LIMITS
from aicity.db import DbKind, open_database
from aicity.flight_store import FlightConflict, FlightError, FlightNotFound, FlightStore
from aicity.tasks import TaskStore

NOW = datetime(2026, 12, 2, 15, 0, tzinfo=UTC)


@pytest.fixture
def conn(tmp_path):
    c = open_database(tmp_path / "sample.db", DbKind.SAMPLE)
    yield c
    c.close()


@pytest.fixture
def tasks(conn):
    return TaskStore(conn, stale_after_days=7, clock=lambda: NOW)


@pytest.fixture
def store(conn, tasks):
    return FlightStore(conn, tasks, clock=lambda: NOW)


def item(proposal_kind, /, **payload):
    return {"kind": proposal_kind, "payload": payload}


SKILL = item(
    "new_skill", name="Design review", category=1, level=2, related=[], competencies=["1.9"]
)
BULLET = item(
    "bullet",
    text="Reviewed a design with two other disciplines",
    skills=["Design review"],
    competencies=["4.1"],
)
EXAMPLE = item("example", competency="2.2", situation="S", action="I wrote", outcome="O")


def propose(store, *items, month="2026-11"):
    return store.add_proposals(month, list(items))


# --- Drafts -----------------------------------------------------------------------


def test_save_and_read_a_draft(store):
    store.save_draft("2026-11", "Did a load review.")
    assert store.draft("2026-11") == "Did a load review."
    assert store.month_status("2026-11")["status"] == "draft"


def test_unknown_month_has_an_empty_draft(store):
    assert store.draft("2026-10") == ""


@pytest.mark.parametrize("month", ["2026-13", "Nov 2026", "2026-1"])
def test_bad_month(store, month):
    with pytest.raises(FlightError):
        store.save_draft(month, "x")


def test_draft_too_long(store):
    with pytest.raises(FlightError):
        store.save_draft("2026-11", "x" * 20001)


def test_save_draft_returns_the_saved_stamp(store, conn):
    stamp = store.save_draft("2026-11", "Did a load review.")
    assert stamp == "2026-12-02T15:00:00Z"
    assert conn.execute("SELECT updated_at FROM fs_months").fetchone()[0] == stamp


def test_a_locking_save_works_while_the_month_is_a_draft(store):
    store.save_draft("2026-11", "One", lock_once_proposed=True)  # no month yet
    store.save_draft("2026-11", "Two", lock_once_proposed=True)
    assert store.draft("2026-11") == "Two"


@pytest.mark.parametrize("decided", [False, True], ids=["proposed", "done"])
def test_a_locking_save_is_refused_once_proposals_exist(store, decided):
    store.save_draft("2026-11", "The words the quotes came from.")
    [pid] = propose(store, EXAMPLE)
    if decided:
        store.decide(pid, "accept")
    with pytest.raises(FlightConflict, match="locked once it's been analysed"):
        store.save_draft("2026-11", "Overwritten", lock_once_proposed=True)
    assert store.draft("2026-11") == "The words the quotes came from."


def test_a_plain_save_still_changes_a_proposed_months_draft(store):
    propose(store, EXAMPLE)
    store.save_draft("2026-11", "Added by the helper")
    assert store.draft("2026-11") == "Added by the helper"


def test_a_locking_save_sees_proposals_another_program_just_added(tmp_path):
    """The lock is checked under the write lock, not before it."""
    path = tmp_path / "sample.db"
    mine = open_database(path, DbKind.SAMPLE)
    theirs = open_database(path, DbKind.SAMPLE)
    try:

        def store_on(c):
            return FlightStore(c, TaskStore(c, stale_after_days=7), clock=lambda: NOW)

        store_on(mine).save_draft("2026-11", "Original")
        added = []

        def add_just_before_the_write_lock(sql: str) -> None:
            if sql.startswith("BEGIN IMMEDIATE") and not added:
                added.append(True)
                propose(store_on(theirs), EXAMPLE)

        mine.set_trace_callback(add_just_before_the_write_lock)
        with pytest.raises(FlightConflict, match="locked"):
            store_on(mine).save_draft("2026-11", "Overwritten", lock_once_proposed=True)
        mine.set_trace_callback(None)
        assert added
        assert store_on(mine).draft("2026-11") == "Original"
    finally:
        mine.close()
        theirs.close()


def test_a_draft_with_half_a_character_is_refused(store):
    with pytest.raises(FlightError, match="broken character"):
        store.save_draft("2026-11", "bad \ud800")


# --- Proposals and deciding --------------------------------------------------------


def test_add_proposals_marks_the_month_proposed(store):
    ids = propose(store, BULLET, EXAMPLE)
    assert len(ids) == 2
    assert store.month_status("2026-11")["status"] == "proposed"
    assert [p["kind"] for p in store.pending("2026-11")] == ["bullet", "example"]


def test_accept_applies_each_kind(store, conn):
    ids = propose(
        store,
        SKILL,
        BULLET,
        EXAMPLE,
        item("level_change", skill="design REVIEW", to=3, evidence="Led two reviews"),
        item(
            "recommendation",
            skill="Design review",
            kind="course",
            title="Review basics",
            provider="",
            url=None,
            price="Free",
            free=True,
        ),
    )
    for pid in ids:
        store.decide(pid, "accept")
    [skill] = store.skills()
    assert (skill["name"], skill["level"], skill["category"]) == ("Design review", 3, 1)
    assert conn.execute("SELECT text FROM fs_bullets").fetchone()[0].startswith("Reviewed")
    assert [(e["competency_id"], e["status"]) for e in store.examples()] == [("2.2", "draft")]
    assert conn.execute("SELECT count(*) FROM fs_level_events").fetchone()[0] == 2
    assert conn.execute("SELECT status FROM fs_recommendations").fetchone()[0] == "open"


def test_edit_applies_the_edited_payload(store):
    [pid] = propose(store, EXAMPLE)
    store.decide(pid, "edit", {**EXAMPLE["payload"], "outcome": "Better outcome"})
    assert store.examples()[0]["outcome"] == "Better outcome"


def test_edit_is_validated_again(store):
    [pid] = propose(store, EXAMPLE)
    with pytest.raises(FlightError, match="outcome"):
        store.decide(pid, "edit", {**EXAMPLE["payload"], "outcome": "x" * 301})
    assert store.pending("2026-11")  # still waiting


def test_reject_applies_nothing(store):
    [pid] = propose(store, EXAMPLE)
    store.decide(pid, "reject")
    assert store.examples() == []


def test_deciding_twice_is_refused(store):
    [pid, _other] = propose(store, EXAMPLE, BULLET)
    store.decide(pid, "accept")
    with pytest.raises(FlightConflict):
        store.decide(pid, "accept")
    with pytest.raises(FlightConflict):
        store.decide(pid, "reject")
    assert len(store.examples()) == 1


def test_unknown_proposal_and_action(store):
    with pytest.raises(FlightNotFound):
        store.decide(999, "accept")
    [pid] = propose(store, EXAMPLE)
    with pytest.raises(FlightError):
        store.decide(pid, "maybe")


def test_level_change_for_unknown_skill(store):
    [pid] = propose(store, item("level_change", skill="Nope", to=2, evidence=""))
    with pytest.raises(FlightError, match="new skill"):
        store.decide(pid, "accept")


def test_new_skill_then_level_change_in_one_batch(store):
    [skill, change] = propose(
        store, SKILL, item("level_change", skill="Design review", to=4, evidence="")
    )
    store.decide(skill, "accept")
    store.decide(change, "accept")
    assert store.skills()[0]["level"] == 4


def test_duplicate_new_skill_is_refused(store):
    [a, b] = propose(
        store, SKILL, {**SKILL, "payload": {**SKILL["payload"], "name": "DESIGN review"}}
    )
    store.decide(a, "accept")
    with pytest.raises(FlightConflict):
        store.decide(b, "accept")


def test_resume_change_is_recorded_only(store, conn):
    [pid] = propose(
        store,
        item(
            "resume_change", section="Experience", action="add", item=None, text="Reviewed designs"
        ),
    )
    store.decide(pid, "accept")
    status = conn.execute("SELECT status FROM fs_proposals WHERE id = ?", (pid,)).fetchone()[0]
    assert status == "accepted"


NEEDS_IMPORT = "Import your resume first (flight.py resume-import), or reject this change."


def resume_edit(action):
    return item("resume_change", section="Experience", action=action, item=3, text="New words")


@pytest.mark.parametrize("action", ["replace", "remove"])
@pytest.mark.parametrize("decision", ["accept", "edit"])
def test_a_resume_replace_or_remove_needs_the_resume_imported(store, conn, action, decision):
    [pid] = propose(store, resume_edit(action))
    payload = resume_edit(action)["payload"] if decision == "edit" else None
    with pytest.raises(FlightConflict) as refused:
        store.decide(pid, decision, payload)
    assert str(refused.value) == NEEDS_IMPORT
    # Nothing was saved: it still waits, and the month isn't finished.
    row = conn.execute("SELECT status, decided_at FROM fs_proposals WHERE id = ?", (pid,))
    assert row.fetchone() == ("pending", None)
    assert store.month_status("2026-11")["status"] == "proposed"


@pytest.mark.parametrize("action", ["replace", "remove"])
def test_a_resume_replace_or_remove_can_be_rejected_before_the_import(store, action):
    [pid] = propose(store, resume_edit(action))
    store.decide(pid, "reject")
    assert store.month_status("2026-11")["status"] == "done"


def test_an_edit_cant_turn_an_addition_into_a_replacement_before_the_import(store):
    added = item("resume_change", section="Experience", action="add", item=None, text="Widgets")
    [pid] = propose(store, added)
    with pytest.raises(FlightError, match="can't change which resume change"):
        store.decide(pid, "edit", resume_edit("replace")["payload"])
    assert [p["id"] for p in store.pending()] == [pid]


def test_done_month_refuses_new_drafts_and_proposals(store):
    [pid] = propose(store, EXAMPLE)
    store.decide(pid, "accept")
    with pytest.raises(FlightConflict):
        store.save_draft("2026-11", "more")
    with pytest.raises(FlightConflict):
        propose(store, BULLET)


# --- A month finishing --------------------------------------------------------------


def test_month_done_saves_progress_and_completes_the_todo(store, tasks, conn):
    todo = tasks.create(title="Log last month for Flight School", category="personal")
    conn.execute(
        "INSERT INTO fs_months (month, status, todo_task_id, updated_at) "
        "VALUES ('2026-11', 'draft', ?, '2026-12-01T14:00:00Z')",
        (todo.id,),
    )
    store.log_study("2026-11-20", 45)
    ids = propose(
        store, SKILL, EXAMPLE, item("level_change", skill="Design review", to=3, evidence="")
    )
    for pid in ids[:-1]:
        store.decide(pid, "accept")
    assert store.month_status("2026-11")["status"] == "proposed"
    # Marked ready before the last decision, so the month's progress check counts it.
    [ex] = store.examples()
    store.set_example_status(ex["id"], "ready")
    store.decide(ids[-1], "accept")
    assert store.month_status("2026-11")["status"] == "done"
    row = conn.execute(
        "SELECT competencies_ready, competencies_new, level_changes_json, "
        "study_minutes FROM fs_progress WHERE month = '2026-11'"
    ).fetchone()
    assert row[:2] == (1, 1)
    assert '"to": 3' in row[2]
    assert row[3] == 45
    assert tasks.get(todo.id).status == "done"


def test_all_rejected_still_finishes_the_month(store):
    [pid] = propose(store, EXAMPLE)
    store.decide(pid, "reject")
    assert store.month_status("2026-11")["status"] == "done"


# --- Examples: drafts until the owner marks them ready -----------------------------


def accepted_example(store):
    [pid] = propose(store, EXAMPLE)
    store.decide(pid, "accept")
    [ex] = store.examples()
    return ex


def test_an_accepted_example_is_a_draft_and_doesnt_count(store):
    accepted_example(store)
    assert [e["status"] for e in store.examples()] == ["draft"]
    assert store.coverage() == (0, 34)


def test_an_edited_then_accepted_example_is_a_draft(store):
    [pid] = propose(store, EXAMPLE)
    store.decide(pid, "edit", {**EXAMPLE["payload"], "outcome": "Better outcome"})
    assert [e["status"] for e in store.examples()] == ["draft"]


def test_marking_an_example_ready_counts_it(store):
    ex = accepted_example(store)
    store.set_example_status(ex["id"], "ready")
    assert store.coverage() == (1, 34)
    store.set_example_status(ex["id"], "draft")
    assert store.coverage() == (0, 34)


@pytest.mark.parametrize("status", ["draft", "ready"])
def test_editing_keeps_the_status(store, status):
    ex = accepted_example(store)
    store.set_example_status(ex["id"], status)
    store.edit_example(ex["id"], " New S ", "I did more\n", "\tBetter O")
    [after] = store.examples()
    assert (after["situation"], after["action"], after["outcome"], after["status"]) == (
        "New S",
        "I did more",
        "Better O",
        status,
    )


@pytest.mark.parametrize("part", ["situation", "action", "outcome"])
def test_edit_limits(store, part):
    ex = accepted_example(store)
    parts = {"situation": "S", "action": "I", "outcome": "O"}
    limit = LIMITS[part]
    message = re.escape(f"{part} needs 1 to {limit} characters.")
    for bad in ("x" * (limit + 1), " "):
        with pytest.raises(FlightError, match=message):
            store.edit_example(ex["id"], **{**parts, part: bad})
    with pytest.raises(FlightError, match=re.escape(f"{part} must be text.")):
        store.edit_example(ex["id"], **{**parts, part: None})
    assert store.examples() == [ex]  # a refused edit changes nothing
    store.edit_example(ex["id"], **{**parts, part: f" {'x' * limit} "})
    assert store.examples()[0][part] == "x" * limit


def test_unknown_example_status_is_refused(store):
    ex = accepted_example(store)
    with pytest.raises(FlightError, match=re.escape("An example is either draft or ready.")):
        store.set_example_status(ex["id"], "done")
    assert store.examples() == [ex]


def test_unknown_example(store):
    message = re.escape("No example with that id.")
    with pytest.raises(FlightNotFound, match=message):
        store.edit_example(999, "S", "I", "O")
    with pytest.raises(FlightNotFound, match=message):
        store.set_example_status(999, "ready")


@pytest.mark.parametrize("change", ["edit", "status"])
def test_changing_an_example_stamps_it(store, conn, tasks, change):
    ex = accepted_example(store)
    later = FlightStore(conn, tasks, clock=lambda: datetime(2026, 12, 5, 9, 30, tzinfo=UTC))
    if change == "edit":
        later.edit_example(ex["id"], "S", "I", "O")
    else:
        later.set_example_status(ex["id"], "ready")
    stamp = conn.execute("SELECT updated_at FROM fs_examples").fetchone()[0]
    assert stamp == "2026-12-05T09:30:00Z"


# --- The progress check's "+N": new since the last check made ----------------------


def log_month(store, month, competency="2.2"):
    """Accept one example, which closes the month. Returns the new (draft) example's id."""
    payload = {**EXAMPLE["payload"], "competency": competency}
    [pid] = propose(store, {"kind": "example", "payload": payload}, month=month)
    store.decide(pid, "accept")
    assert store.month_status(month)["status"] == "done"
    return store.examples()[-1]["id"]


def check_of(conn, month):
    """(competencies_ready, competencies_new) saved for that month."""
    return conn.execute(
        "SELECT competencies_ready, competencies_new FROM fs_progress WHERE month = ?", (month,)
    ).fetchone()


def test_first_check_with_only_drafts_has_nothing_ready_or_new(store, conn):
    log_month(store, "2026-11")
    assert check_of(conn, "2026-11") == (0, 0)


def test_first_check_with_one_ready_counts_it_as_new(store, conn):
    [example, other] = propose(store, EXAMPLE, BULLET)
    store.decide(example, "accept")
    store.set_example_status(store.examples()[0]["id"], "ready")
    store.decide(other, "reject")
    assert check_of(conn, "2026-11") == (1, 1)


def test_ready_after_a_month_closes_counts_in_the_next_check(store, conn):
    first = log_month(store, "2026-10")
    store.set_example_status(first, "ready")
    log_month(store, "2026-11", "1.4")
    assert check_of(conn, "2026-10") == (0, 0)  # a saved check never changes
    assert check_of(conn, "2026-11") == (1, 1)


def test_nothing_newly_ready_gives_no_new(store, conn):
    first = log_month(store, "2026-09")
    store.set_example_status(first, "ready")
    log_month(store, "2026-10", "1.4")
    log_month(store, "2026-11", "1.5")
    assert check_of(conn, "2026-10") == (1, 1)
    assert check_of(conn, "2026-11") == (1, 0)


def test_new_is_never_negative(store, conn):
    first = log_month(store, "2026-08")
    second = log_month(store, "2026-09", "1.4")
    store.set_example_status(first, "ready")
    store.set_example_status(second, "ready")
    log_month(store, "2026-10", "1.5")
    store.set_example_status(second, "draft")
    log_month(store, "2026-11", "1.6")
    assert check_of(conn, "2026-10") == (2, 2)
    assert check_of(conn, "2026-11") == (1, 0)
    # The lower total is what the following check is measured from.
    store.set_example_status(second, "ready")
    log_month(store, "2026-12", "1.7")
    assert check_of(conn, "2026-12") == (2, 1)


@pytest.mark.parametrize("days_apart", [1, 0], ids=["different stamps", "same stamp"])
def test_months_logged_out_of_order_compare_with_the_last_check_made(conn, tasks, days_apart):
    made = [NOW]
    store = FlightStore(conn, tasks, clock=lambda: made[0])

    def log(month, competency):
        example = log_month(store, month, competency)
        made[0] += timedelta(days=days_apart)
        return example

    first = log("2026-07", "1.3")
    second = log("2026-08", "1.4")
    third = log("2026-06", "1.5")
    store.set_example_status(first, "ready")
    log("2026-11", "1.6")
    store.set_example_status(second, "ready")
    log("2026-09", "1.7")  # an earlier month, logged after November
    log("2026-10", "1.8")
    store.set_example_status(third, "ready")
    log("2026-12", "1.9")
    assert check_of(conn, "2026-11") == (1, 1)
    assert check_of(conn, "2026-09") == (2, 1)
    assert check_of(conn, "2026-10") == (2, 0)
    # October was made last. November, the nearest earlier month, had only 1 ready.
    assert check_of(conn, "2026-12") == (3, 1)


# --- Coverage, study, recommendations ------------------------------------------------


def test_coverage_counts_each_competency_once(store):
    ids = propose(
        store,
        EXAMPLE,
        EXAMPLE,
        item("example", competency="1.4", situation="S", action="A", outcome="O"),
    )
    for pid in ids:
        store.decide(pid, "accept")
    for ex in store.examples():
        store.set_example_status(ex["id"], "ready")
    assert store.coverage() == (2, 34)


def test_study_target_history_and_logging_without_a_target(store, conn):
    assert store.study_target() == 0
    store.log_study("2026-12-01", 30)
    store.set_study_target(120)
    store.set_study_target(60)
    assert store.study_target() == 60
    assert conn.execute("SELECT count(*) FROM fs_study_target").fetchone()[0] == 2
    with pytest.raises(FlightError):
        store.set_study_target(-1)
    with pytest.raises(FlightError):
        store.log_study("2026-12-01", 0)
    with pytest.raises(FlightError):
        store.log_study("2026-12-01", 30, skill="Nope")


def test_send_recommendation_makes_one_todo(store, tasks):
    ids = propose(
        store,
        SKILL,
        item(
            "recommendation",
            skill="Design review",
            kind="task",
            title="Shadow a peer review",
            provider="",
            url=None,
            price="",
            free=True,
        ),
    )
    for pid in ids:
        store.decide(pid, "accept")
    [rec] = store.recommendations()
    task_id = store.send_recommendation(rec["id"])
    assert tasks.get(task_id).title == "Shadow a peer review"
    assert tasks.get(task_id).category == "personal"
    with pytest.raises(FlightConflict):
        store.send_recommendation(rec["id"])


def test_recommendation_hours_are_kept(store):
    ids = propose(
        store,
        SKILL,
        item(
            "recommendation",
            skill="Design review",
            kind="course",
            title="Basics",
            provider="",
            url=None,
            price="",
            free=True,
            hours=6,
        ),
    )
    for pid in ids:
        store.decide(pid, "accept")
    assert [r["hours"] for r in store.recommendations()] == [6.0]


def test_recommendation_without_hours(store):
    ids = propose(
        store,
        SKILL,
        item(
            "recommendation",
            skill="Design review",
            kind="task",
            title="Practice",
            provider="",
            url=None,
            price="",
            free=True,
        ),
    )
    for pid in ids:
        store.decide(pid, "accept")
    assert [r["hours"] for r in store.recommendations()] == [None]


@pytest.mark.parametrize(("first", "bullets"), [("reject", 0), ("accept", 1)])
def test_a_decision_that_loses_the_race_changes_nothing(
    store, conn, tasks, tmp_path, monkeypatch, first, bullets
):
    # Two programs read "pending" at once; the other one decides before this one can write.
    [_skill, pid] = propose(store, SKILL, BULLET)
    store.decide(_skill, "accept")
    other_conn = open_database(tmp_path / "sample.db", DbKind.SAMPLE)
    other_tasks = TaskStore(other_conn, stale_after_days=7, clock=lambda: NOW)
    other = FlightStore(other_conn, other_tasks, clock=lambda: NOW)
    real = flight_store.with_transaction
    raced = []

    def after_the_other(c, work, **kwargs):
        if c is conn and not raced:
            raced.append(True)
            other.decide(pid, first)
        return real(c, work, **kwargs)

    monkeypatch.setattr(flight_store, "with_transaction", after_the_other)
    try:
        with pytest.raises(FlightConflict, match="already been decided"):
            store.decide(pid, "accept")
    finally:
        other_conn.close()
    assert raced == [True]
    assert conn.execute("SELECT count(*) FROM fs_bullets").fetchone()[0] == bullets
    assert conn.execute("SELECT count(*) FROM fs_progress").fetchone()[0] == 1
    expected = {"reject": "rejected", "accept": "accepted"}[first]
    row = conn.execute("SELECT status FROM fs_proposals WHERE id = ?", (pid,)).fetchone()
    assert row[0] == expected


def test_two_overlapping_sends_make_one_todo(store, conn, tmp_path, monkeypatch):
    # Both are held at the door of their transaction, so anything read before it is stale.
    for pid in propose(
        store,
        SKILL,
        item(
            "recommendation",
            skill="Design review",
            kind="task",
            title="Practise an imaginary review",
            provider="",
            url=None,
            price="",
            free=True,
        ),
    ):
        store.decide(pid, "accept")
    [rec_id] = [r["id"] for r in store.recommendations()]
    barrier = threading.Barrier(2, timeout=5)
    real = flight_store.with_transaction
    held = threading.local()

    def together(c, work, **kwargs):
        if not getattr(held, "done", False):  # once each, not for the calls nested inside
            held.done = True
            barrier.wait()
        return real(c, work, **kwargs)

    monkeypatch.setattr(flight_store, "with_transaction", together)

    def send() -> int | str:  # its own connection, as two requests have
        own = open_database(tmp_path / "sample.db", DbKind.SAMPLE)
        try:
            tasks = TaskStore(own, stale_after_days=7, clock=lambda: NOW)
            return FlightStore(own, tasks, clock=lambda: NOW).send_recommendation(rec_id)
        except FlightConflict as exc:
            return str(exc)
        finally:
            own.close()

    with ThreadPoolExecutor(max_workers=2) as pool:
        futures = [pool.submit(send) for _ in range(2)]
        results = [f.result(timeout=15) for f in futures]  # raises a thread's own error
    sent = [r for r in results if isinstance(r, int)]
    refused = [r for r in results if isinstance(r, str)]
    assert refused == ["Only an open recommendation can be sent to the to-do list."]
    [task_id] = sent
    rows = conn.execute(
        "SELECT id FROM tasks WHERE title = 'Practise an imaginary review'"
    ).fetchall()
    assert rows == [(task_id,)]
    assert conn.execute(
        "SELECT status, task_id FROM fs_recommendations WHERE id = ?", (rec_id,)
    ).fetchone() == ("sent", task_id)


# --- Your own points during the review ------------------------------------------------------


def test_add_own_point_makes_a_pending_bullet(store):
    store.add_proposals("2026-11", [BULLET])
    pid = store.add_own_point("2026-11", "  Wrote a short guide for a tool  ")
    pending = {p["id"]: p for p in store.pending("2026-11")}
    assert pending[pid]["kind"] == "bullet"
    assert pending[pid]["payload"] == {
        "text": "Wrote a short guide for a tool",
        "skills": [],
        "competencies": [],
        "source": flight_store.OWN_SOURCE,
    }
    assert store.month_status("2026-11")["status"] == "proposed"


@pytest.mark.parametrize("setup", ["none", "draft", "done"])
def test_add_own_point_refused_unless_month_is_proposed(store, setup):
    if setup == "draft":
        store.save_draft("2026-11", "Did a load review.")
    elif setup == "done":
        [pid] = store.add_proposals("2026-11", [BULLET])
        store.decide(pid, "accept")
        assert store.month_status("2026-11")["status"] == "done"
    with pytest.raises(FlightConflict):
        store.add_own_point("2026-11", "Something I did")


@pytest.mark.parametrize("text", ["", "   ", "x" * 301, "half \ud800 pair"])
def test_add_own_point_validates_text(store, text):
    store.add_proposals("2026-11", [BULLET])
    with pytest.raises(FlightError):
        store.add_own_point("2026-11", text)


def test_an_own_point_can_be_accepted_into_the_archive(store, conn):
    store.add_proposals("2026-11", [BULLET])
    pid = store.add_own_point("2026-11", "Wrote a short guide for a tool")
    store.decide(pid, "accept")
    assert conn.execute("SELECT text FROM fs_bullets WHERE proposal_id = ?", (pid,)).fetchone() == (
        "Wrote a short guide for a tool",
    )
