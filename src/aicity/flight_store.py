"""Flight School: monthly drafts, proposals, and what accepting a proposal does.

A month (YYYY-MM) holds the owner's draft dump. The model's suggestions arrive as
proposals (checked by flight_proposals.py). Nothing is applied until the owner decides:
accept applies the payload, edit applies his edited payload (checked again), reject
applies nothing. A proposal can be decided once. An edit of a resume change can't change
its action or item.

Applying: bullet -> fs_bullets; example -> a draft competency example (the owner marks
it ready); new_skill -> a skill with its links (related skills that don't exist yet are
skipped) and a first level event; level_change -> the skill's new level and an event;
recommendation -> an open recommendation; resume_change -> applied to the master resume
at once if it has been imported. Before the import, an addition is applied when it is
(flight_resume.py), and a replace or remove can't be accepted (there's no text to show
the owner). A month with an applied resume change bumps the resume version.

Only ready examples count towards coverage. Accepting never makes one ready, only
set_example_status does, and editing an example's text leaves its status alone. An edit
may name the revision of the text it started from (example_revision), and is then refused
if the stored text has changed since; a status change doesn't change the revision.

A month is done when it has a decided proposal and none pending: its progress check is
saved and its Mission Control to-do is completed, in the same transaction. The check's
"new" competencies are how far the ready total has risen since the last check made
(whichever month that was), never below 0, so an example marked ready after its month
closed counts in the next check. Skill names match without regard to capitals. Stamps
are UTC like 2026-11-29T15:00:00Z.
"""

import hashlib
import json
import re
import sqlite3
import unicodedata
from collections.abc import Callable
from datetime import UTC, date, datetime

from aicity.belt_events import BeltEventStore
from aicity.competencies import COMPETENCIES, LIMITS
from aicity.db import with_transaction
from aicity.flight_proposals import (
    FlightConflict,
    FlightError,
    FlightNotFound,
    validate_payload,
)
from aicity.flight_resume import apply_resume_change, bump_version, record_applied, resume_imported
from aicity.tasks import TaskStore, utc_now

__all__ = ["FlightConflict", "FlightError", "FlightNotFound", "FlightStore"]

DRAFT_MAX = 20_000
# The source text that marks a point the owner added himself (shown as "Added by you").
OWN_SOURCE = "Added by you"
TARGET_MAX = 3000
_MONTH = re.compile(r"\d{4}-(0[1-9]|1[0-2])")
_STAMP_FORMAT = "%Y-%m-%dT%H:%M:%SZ"
_LINK_STRENGTH = 0.5


class FlightStore:
    """All Flight School reads and writes for one open database."""

    def __init__(
        self,
        conn: sqlite3.Connection,
        tasks: TaskStore,
        *,
        clock: Callable[[], datetime] = utc_now,
    ) -> None:
        self._conn = conn
        self._tasks = tasks
        self._clock = clock

    @property
    def conn(self) -> sqlite3.Connection:
        return self._conn

    # --- Drafts -----------------------------------------------------------------

    def save_draft(self, month: str, text: str, *, lock_once_proposed: bool = False) -> str:
        """Save the month's write-up. Returns the saved stamp.

        lock_once_proposed refuses a month that has proposals (or is done), so the words
        their quotes came from aren't overwritten. The command line doesn't set it: it
        may still add to a proposed month's draft.
        """
        check_month(month)
        if not isinstance(text, str) or len(text) > DRAFT_MAX:
            raise FlightError(f"The draft can be at most {DRAFT_MAX} characters.")
        try:
            text.encode()
        except UnicodeEncodeError:
            raise FlightError(
                "The draft has a broken character (half of an emoji or symbol pair)."
            ) from None

        def work() -> str:
            # Checked under the write lock: another program can't add proposals between
            # this check and the write.
            if lock_once_proposed and self.month_status(month)["status"] in ("proposed", "done"):
                raise FlightConflict("The write-up is locked once it's been analysed.")
            self._ensure_open_month(month)
            stamp = self._stamp()
            self._conn.execute(
                "UPDATE fs_months SET draft = ?, updated_at = ? WHERE month = ?",
                (text, stamp, month),
            )
            return stamp

        return with_transaction(self._conn, work, immediate=True)

    def draft(self, month: str) -> str:
        check_month(month)
        row = self._conn.execute("SELECT draft FROM fs_months WHERE month = ?", (month,)).fetchone()
        return "" if row is None else row[0]

    def month_status(self, month: str) -> dict:
        check_month(month)
        row = self._conn.execute(
            "SELECT status, todo_task_id FROM fs_months WHERE month = ?", (month,)
        ).fetchone()
        counts = dict(
            self._conn.execute(
                "SELECT status = 'pending', count(*) FROM fs_proposals WHERE month = ? GROUP BY 1",
                (month,),
            ).fetchall()
        )
        return {
            "status": None if row is None else row[0],
            "pending": counts.get(1, 0),
            "decided": counts.get(0, 0),
            "todo_task_id": None if row is None else row[1],
        }

    # --- Proposals --------------------------------------------------------------

    def add_proposals(
        self,
        month: str,
        items: list[dict],
        *,
        only_if_draft: bool = False,
        analysed_draft: str | None = None,
    ) -> list[int]:
        """Save already-validated proposals for a month (it becomes 'proposed').

        only_if_draft refuses a month that isn't an unanalysed draft. The command line's
        propose doesn't set it: it may add more proposals to a proposed month.
        analysed_draft, if given, is the write-up the proposals came from: a different
        stored one is refused.
        """
        check_month(month)

        def work() -> list[int]:
            # Checked under the write lock, like the draft lock in save_draft.
            if only_if_draft and self.month_status(month)["status"] != "draft":
                raise FlightConflict("This month has already been analysed.")
            if analysed_draft is not None and self.draft(month) != analysed_draft:
                raise FlightConflict("The write-up changed during analysis; run it again.")
            self._ensure_open_month(month)
            stamp = self._stamp()
            ids = [
                self._conn.execute(
                    "INSERT INTO fs_proposals (month, kind, payload_json, status, created_at) "
                    "VALUES (?, ?, ?, 'pending', ?)",
                    (month, i["kind"], json.dumps(i["payload"]), stamp),
                ).lastrowid
                for i in items
            ]
            self._conn.execute(
                "UPDATE fs_months SET status = 'proposed', updated_at = ? WHERE month = ?",
                (stamp, month),
            )
            return ids

        return with_transaction(self._conn, work, immediate=True)

    def add_own_point(self, month: str, text: str) -> int:
        """Add the owner's own point to a month under review, as a pending bullet.

        It is decided like any other proposal (Reject is its undo), so nothing reaches the
        Archive unseen. Only a month still being reviewed ('proposed') takes one.
        """
        check_month(month)
        if any(unicodedata.category(ch) in ("Cc", "Cf") for ch in text):
            raise FlightError("A point is one line of plain text: no control characters.")
        payload = validate_payload(
            "bullet", {"text": text, "skills": [], "competencies": [], "source": OWN_SOURCE}
        )

        def work() -> int:
            if self.month_status(month)["status"] != "proposed":
                raise FlightConflict("Only a month still being reviewed takes a new point.")
            return self._conn.execute(
                "INSERT INTO fs_proposals (month, kind, payload_json, status, created_at) "
                "VALUES (?, 'bullet', ?, 'pending', ?)",
                (month, json.dumps(payload), self._stamp()),
            ).lastrowid

        return with_transaction(self._conn, work, immediate=True)

    def pending(self, month: str | None = None) -> list[dict]:
        sql = "SELECT id, month, kind, payload_json FROM fs_proposals WHERE status = 'pending'"
        params: tuple = ()
        if month is not None:
            check_month(month)
            sql += " AND month = ?"
            params = (month,)
        rows = self._conn.execute(sql + " ORDER BY id", params).fetchall()
        return [
            {"id": r[0], "month": r[1], "kind": r[2], "payload": json.loads(r[3])} for r in rows
        ]

    def decide(self, proposal_id: int, action: str, payload: dict | None = None) -> None:
        if action not in ("accept", "edit", "reject"):
            raise FlightError("Decide with accept, edit or reject.")
        row = self._conn.execute(
            "SELECT month, kind, payload_json, status FROM fs_proposals WHERE id = ?",
            (proposal_id,),
        ).fetchone()
        if row is None:
            raise FlightNotFound("No proposal with that id.")
        month, kind, stored, status = row
        if status != "pending":
            raise FlightConflict("That proposal has already been decided.")
        if action == "edit":
            if payload is None:
                raise FlightError("An edit needs the edited proposal.")
            applied = validate_payload(kind, payload)
            if kind == "resume_change":
                original = json.loads(stored)
                if any(applied[key] != original[key] for key in ("action", "item")):
                    raise FlightError(
                        "An edit can't change which resume change this is (its action or "
                        "item). Reject it and propose a new one."
                    )
        else:
            applied = json.loads(stored)

        def work() -> None:
            stamp = self._stamp()
            new_status = {"accept": "accepted", "edit": "edited", "reject": "rejected"}[action]
            updated = self._conn.execute(
                "UPDATE fs_proposals SET status = ?, decided_at = ?, payload_json = ? "
                "WHERE id = ? AND status = 'pending'",
                (new_status, stamp, json.dumps(applied), proposal_id),
            )
            if updated.rowcount != 1:
                # Another program decided it between the check above and this write.
                raise FlightConflict("That proposal has already been decided.")
            if action != "reject":
                _APPLY[kind](self, month, proposal_id, applied, stamp)
                if kind == "resume_change":
                    # Route and time only, in this same transaction (a refusal undoes it).
                    BeltEventStore(self._conn, self._clock).record("career>jobs")
            self._finish_if_done(month, stamp)

        with_transaction(self._conn, work, immediate=True)

    # --- Reading ----------------------------------------------------------------

    def skills(self) -> list[dict]:
        rows = self._conn.execute(
            "SELECT id, name, category, level FROM fs_skills ORDER BY name COLLATE NOCASE"
        ).fetchall()
        return [{"id": r[0], "name": r[1], "category": r[2], "level": r[3]} for r in rows]

    def examples(self) -> list[dict]:
        rows = self._conn.execute(
            "SELECT id, competency_id, month, situation, action, outcome, status "
            "FROM fs_examples ORDER BY id"
        ).fetchall()
        keys = ("id", "competency_id", "month", "situation", "action", "outcome", "status")
        return [dict(zip(keys, r, strict=True)) for r in rows]

    def example(self, example_id: int) -> dict:
        """One example: the keys of examples() and updated_at."""
        row = self._conn.execute(
            "SELECT id, competency_id, month, situation, action, outcome, status, updated_at "
            "FROM fs_examples WHERE id = ?",
            (example_id,),
        ).fetchone()
        if row is None:
            raise FlightNotFound("No example with that id.")
        keys = (
            "id",
            "competency_id",
            "month",
            "situation",
            "action",
            "outcome",
            "status",
            "updated_at",
        )
        return dict(zip(keys, row, strict=True))

    def coverage(self) -> tuple[int, int]:
        ready = self._conn.execute(
            "SELECT count(DISTINCT competency_id) FROM fs_examples WHERE status = 'ready'"
        ).fetchone()[0]
        return ready, len(COMPETENCIES)

    def recommendations(self) -> list[dict]:
        rows = self._conn.execute(
            "SELECT r.id, s.name, r.kind, r.title, r.provider, r.url, r.price, r.free, r.status, "
            "r.hours "
            "FROM fs_recommendations r JOIN fs_skills s ON s.id = r.skill_id ORDER BY r.id"
        ).fetchall()
        keys = (
            "id",
            "skill",
            "kind",
            "title",
            "provider",
            "url",
            "price",
            "free",
            "status",
            "hours",
        )
        return [dict(zip(keys, r, strict=True)) for r in rows]

    # --- Examples ---------------------------------------------------------------

    def edit_example(
        self,
        example_id: int,
        situation: str,
        action: str,
        outcome: str,
        *,
        expected_revision: str | None = None,
    ) -> None:
        """Replace an example's text. Its status stays as it was.

        expected_revision, if given, is the revision of the text the edit started from: if
        the stored text has changed since, nothing is saved.
        """
        parts = {"situation": situation, "action": action, "outcome": outcome}
        texts = [_example_text(part, value) for part, value in parts.items()]

        def work() -> None:
            # Read and written under one write lock, so no save can land in between.
            row = self._conn.execute(
                "SELECT situation, action, outcome FROM fs_examples WHERE id = ?", (example_id,)
            ).fetchone()
            if row is None:
                raise FlightNotFound("No example with that id.")
            if expected_revision is not None and example_revision(*row) != expected_revision:
                raise FlightConflict(
                    "This example changed since you opened it; close and reopen it."
                )
            self._conn.execute(
                "UPDATE fs_examples SET situation = ?, action = ?, outcome = ?, updated_at = ? "
                "WHERE id = ?",
                (*texts, self._stamp(), example_id),
            )

        with_transaction(self._conn, work, immediate=True)

    def set_example_status(self, example_id: int, status: str) -> None:
        if status not in ("draft", "ready"):
            raise FlightError("An example is either draft or ready.")
        self._update_example(
            "UPDATE fs_examples SET status = ?, updated_at = ? WHERE id = ?",
            (status, self._stamp(), example_id),
        )

    # --- Study ------------------------------------------------------------------

    def study_target(self) -> int:
        row = self._conn.execute(
            "SELECT minutes_per_week FROM fs_study_target ORDER BY id DESC LIMIT 1"
        ).fetchone()
        return 0 if row is None else row[0]

    def set_study_target(self, minutes: int) -> None:
        if type(minutes) is not int or not 0 <= minutes <= TARGET_MAX:
            raise FlightError(f"The weekly target must be 0 to {TARGET_MAX} minutes.")
        self._write(
            "INSERT INTO fs_study_target (minutes_per_week, changed_at) VALUES (?, ?)",
            (minutes, self._stamp()),
        )

    def log_study(self, day: str, minutes: int, skill: str | None = None) -> None:
        try:
            date.fromisoformat(day)
        except (TypeError, ValueError):
            raise FlightError("The day must look like 2026-11-29.") from None
        if type(minutes) is not int or not 1 <= minutes <= 600:
            raise FlightError("Minutes must be a whole number from 1 to 600.")
        skill_id = None if skill is None else self._skill_id(skill)
        self._write(
            "INSERT INTO fs_study (day, minutes, skill_id, created_at) VALUES (?, ?, ?, ?)",
            (day, minutes, skill_id, self._stamp()),
        )

    # --- Recommendations --------------------------------------------------------

    def send_recommendation(self, rec_id: int) -> int:
        """Make a to-do from an open recommendation, once. Returns the task's id."""

        def work() -> int:
            # Read under the write lock, so two sends at once can't both find it open.
            row = self._conn.execute(
                "SELECT title, status FROM fs_recommendations WHERE id = ?", (rec_id,)
            ).fetchone()
            if row is None:
                raise FlightNotFound("No recommendation with that id.")
            if row[1] != "open":
                raise FlightConflict("Only an open recommendation can be sent to the to-do list.")
            task = self._tasks.create(title=row[0], category="personal")
            self._conn.execute(
                "UPDATE fs_recommendations SET status = 'sent', task_id = ? WHERE id = ?",
                (task.id, rec_id),
            )
            return task.id

        return with_transaction(self._conn, work, immediate=True)

    # --- Applying ---------------------------------------------------------------

    def _apply_bullet(self, month: str, pid: int, p: dict, stamp: str) -> None:
        links = {"skills": p["skills"], "competencies": p["competencies"]}
        self._conn.execute(
            "INSERT INTO fs_bullets (month, text, links_json, proposal_id) VALUES (?, ?, ?, ?)",
            (month, p["text"], json.dumps(links), pid),
        )

    def _apply_example(self, month: str, pid: int, p: dict, stamp: str) -> None:
        self._conn.execute(
            "INSERT INTO fs_examples (competency_id, month, situation, action, outcome, status, "
            "proposal_id, updated_at) VALUES (?, ?, ?, ?, ?, 'draft', ?, ?)",
            (p["competency"], month, p["situation"], p["action"], p["outcome"], pid, stamp),
        )

    def _apply_new_skill(self, month: str, pid: int, p: dict, stamp: str) -> None:
        if self._find_skill(p["name"]) is not None:
            raise FlightConflict("A skill with that name already exists.")
        skill_id = self._conn.execute(
            "INSERT INTO fs_skills (name, category, level, created_at) VALUES (?, ?, ?, ?)",
            (p["name"], p["category"], p["level"], stamp),
        ).lastrowid
        for name in p["related"]:
            other = self._find_skill(name)
            if other is not None and other != skill_id:
                self._conn.execute(
                    "INSERT INTO fs_skill_links (skill_id, other_skill_id, strength) "
                    "VALUES (?, ?, ?)",
                    (skill_id, other, _LINK_STRENGTH),
                )
        for cid in p["competencies"]:
            self._conn.execute(
                "INSERT INTO fs_skill_links (skill_id, competency_id, strength) VALUES (?, ?, ?)",
                (skill_id, cid, _LINK_STRENGTH),
            )
        self._conn.execute(
            "INSERT INTO fs_level_events (skill_id, from_level, to_level, evidence, proposal_id, "
            "at) VALUES (?, NULL, ?, '', ?, ?)",
            (skill_id, p["level"], pid, stamp),
        )

    def _apply_level_change(self, month: str, pid: int, p: dict, stamp: str) -> None:
        skill_id = self._skill_id(p["skill"])
        old = self._conn.execute(
            "SELECT level FROM fs_skills WHERE id = ?", (skill_id,)
        ).fetchone()[0]
        self._conn.execute("UPDATE fs_skills SET level = ? WHERE id = ?", (p["to"], skill_id))
        self._conn.execute(
            "INSERT INTO fs_level_events (skill_id, from_level, to_level, evidence, proposal_id, "
            "at) VALUES (?, ?, ?, ?, ?, ?)",
            (skill_id, old, p["to"], p["evidence"], pid, stamp),
        )

    def _apply_recommendation(self, month: str, pid: int, p: dict, stamp: str) -> None:
        self._conn.execute(
            "INSERT INTO fs_recommendations (skill_id, kind, title, provider, url, price, free, "
            "hours, status, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'open', ?)",
            (
                self._skill_id(p["skill"]),
                p["kind"],
                p["title"],
                p["provider"],
                p["url"],
                p["price"],
                int(p["free"]),
                p.get("hours"),
                stamp,
            ),
        )

    def _apply_resume_change(self, month: str, pid: int, p: dict, stamp: str) -> None:
        """Applied at once if the resume exists; an addition otherwise waits for the import
        (flight_resume.py). Runs inside decide's transaction, so a refusal undoes it all."""
        if resume_imported(self._conn):
            now = self._clock()
            apply_resume_change(self._conn, p, now=now)
            record_applied(self._conn, pid, now=now)
        elif p["action"] != "add":
            raise FlightConflict(
                "Import your resume first (flight.py resume-import), or reject this change."
            )

    # --- Helpers ----------------------------------------------------------------

    def _finish_if_done(self, month: str, stamp: str) -> None:
        status = self.month_status(month)
        if status["status"] == "done" or status["pending"] or not status["decided"]:
            return
        ready, _total = self.coverage()
        new = max(0, ready - self._last_checked_ready())
        changes = [
            {"skill": r[0], "from": r[1], "to": r[2]}
            for r in self._conn.execute(
                "SELECT s.name, e.from_level, e.to_level FROM fs_level_events e "
                "JOIN fs_skills s ON s.id = e.skill_id JOIN fs_proposals p ON p.id = e.proposal_id "
                "WHERE p.month = ? ORDER BY e.id",
                (month,),
            )
        ]
        minutes = self._conn.execute(
            "SELECT coalesce(sum(minutes), 0) FROM fs_study WHERE substr(day, 1, 7) = ?", (month,)
        ).fetchone()[0]
        changed_resume = self._conn.execute(
            "SELECT 1 FROM fs_resume_applied a JOIN fs_proposals p ON p.id = a.proposal_id "
            "WHERE p.month = ? LIMIT 1",
            (month,),
        ).fetchone()
        label = bump_version(self._conn, month, now=self._clock()) if changed_resume else None
        self._conn.execute(
            "INSERT INTO fs_progress (month, competencies_ready, competencies_new, "
            "level_changes_json, study_minutes, resume_label, made_at) "
            "VALUES (?, ?, ?, ?, ?, ?, ?)",
            (month, ready, new, json.dumps(changes), minutes, label, stamp),
        )
        self._conn.execute(
            "UPDATE fs_months SET status = 'done', done_at = ?, updated_at = ? WHERE month = ?",
            (stamp, stamp, month),
        )
        if status["todo_task_id"] is not None:
            todo = self._tasks.get(status["todo_task_id"])
            if todo.status == "open":
                self._tasks.complete(todo.id)

    def _last_checked_ready(self) -> int:
        """The ready total saved by the last check made (not the nearest earlier month)."""
        # Stamps are to the second; rowid settles a tie (these rows are never deleted).
        row = self._conn.execute(
            "SELECT competencies_ready FROM fs_progress ORDER BY made_at DESC, rowid DESC LIMIT 1"
        ).fetchone()
        return 0 if row is None else row[0]

    def _ensure_open_month(self, month: str) -> None:
        row = self._conn.execute(
            "SELECT status FROM fs_months WHERE month = ?", (month,)
        ).fetchone()
        if row is None:
            self._conn.execute(
                "INSERT INTO fs_months (month, status, updated_at) VALUES (?, 'draft', ?)",
                (month, self._stamp()),
            )
        elif row[0] == "done":
            raise FlightConflict("That month is already done.")

    def _find_skill(self, name: str) -> int | None:
        try:
            row = self._conn.execute(
                "SELECT id FROM fs_skills WHERE name = ? COLLATE NOCASE", (name.strip(),)
            ).fetchone()
        except UnicodeEncodeError:  # half of a surrogate pair: no saved name has one
            return None
        return None if row is None else row[0]

    def _skill_id(self, name: str) -> int:
        found = self._find_skill(name)
        if found is None:
            raise FlightError("No skill by that name yet; accept its new skill proposal first.")
        return found

    def _update_example(self, sql: str, params: tuple) -> None:
        changed = with_transaction(
            self._conn, lambda: self._conn.execute(sql, params).rowcount, immediate=True
        )
        if not changed:
            raise FlightNotFound("No example with that id.")

    def _write(self, sql: str, params: tuple) -> None:
        with_transaction(self._conn, lambda: self._conn.execute(sql, params), immediate=True)

    def _stamp(self) -> str:
        now = self._clock()
        if now.tzinfo is None:
            raise ValueError("The clock must return a timezone-aware time.")
        return now.astimezone(UTC).strftime(_STAMP_FORMAT)


_APPLY = {
    "bullet": FlightStore._apply_bullet,
    "example": FlightStore._apply_example,
    "new_skill": FlightStore._apply_new_skill,
    "level_change": FlightStore._apply_level_change,
    "recommendation": FlightStore._apply_recommendation,
    "resume_change": FlightStore._apply_resume_change,
}


def example_revision(situation: str, action: str, outcome: str) -> str:
    """Names one version of an example's text. Not the stamp: two saves can share a second."""
    # As a JSON list, so text moved from one part to the next gives another revision.
    return hashlib.sha256(json.dumps([situation, action, outcome]).encode()).hexdigest()


def _example_text(part: str, value: str) -> str:
    if not isinstance(value, str):
        raise FlightError(f"{part} must be text.")
    value = value.strip()
    if not 1 <= len(value) <= LIMITS[part]:
        raise FlightError(f"{part} needs 1 to {LIMITS[part]} characters.")
    try:
        value.encode()
    except UnicodeEncodeError:
        raise FlightError(
            f"{part} has a broken character (half of an emoji or symbol pair)."
        ) from None
    return value


def check_month(month: str) -> None:
    if not isinstance(month, str) or not _MONTH.fullmatch(month):
        raise FlightError("A month must look like 2026-11.")
