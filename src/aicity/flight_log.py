"""The Monthly log view: one month's write-up and the proposals waiting on it.

Reads only. The month shown is the oldest one still being reviewed (status 'proposed'),
so an unfinished review stays reachable; with none, it's the month before today
(current_log_month). Each waiting proposal gets a display category (its colour) and its
source quote, lifted out of the payload and looked up in the write-up. A quote that isn't
found is flagged; it never blocks a decision. A resume replace or remove also carries the
item's text and section as they are now, so nothing is changed or removed unseen; never
for a line of the resume's header (name and contact details), which can't be accepted.
"""

import json
from datetime import date, timedelta

from aicity.competencies import LIMITS, competency
from aicity.db import with_transaction
from aicity.flight_proposals import KINDS
from aicity.flight_store import DRAFT_MAX, OWN_SOURCE, FlightStore

_DECIDED = ("accepted", "edited", "rejected")


def log_month(today: date) -> str:
    """The month before today's, as YYYY-MM."""
    return (today.replace(day=1) - timedelta(days=1)).isoformat()[:7]


def current_log_month(store: FlightStore, today: date) -> str:
    """The oldest month still being reviewed, or else last month."""
    oldest = store.conn.execute(
        "SELECT min(month) FROM fs_months WHERE status = 'proposed'"
    ).fetchone()[0]
    return log_month(today) if oldest is None else oldest


def quote_found(source: str, draft: str) -> bool:
    """Whether the quote is in the write-up, ignoring capitals and runs of spaces."""
    wanted = _flat(source)
    return bool(wanted) and wanted in _flat(draft)


def log_view(store: FlightStore, today: date) -> dict:
    # One transaction, so a change from another program can't land between the reads.
    return with_transaction(store.conn, lambda: _read(store, current_log_month(store, today)))


def _read(store: FlightStore, month: str) -> dict:
    status = store.month_status(month)["status"]
    draft = store.draft(month)
    skills = {s["name"].lower(): s for s in store.skills()}
    # Read whole, not looked up by id: a proposed id can be too big for the database.
    # The header's lines are left out, so a proposal naming one shows as not in the resume:
    # they are the name and contact details (and the section's title is the owner's name).
    resume = {
        item_id: (text, section)
        for item_id, text, section in store.conn.execute(
            "SELECT i.id, i.text, s.title FROM fs_resume_items i "
            "JOIN fs_resume_sections s ON s.id = i.section_id "
            "WHERE i.archived_at IS NULL AND s.header = 0"
        )
    }
    counts = {kind: {"decided": 0, "total": 0} for kind in KINDS}
    decided = dict.fromkeys(_DECIDED, 0)
    for kind, state, number in store.conn.execute(
        "SELECT kind, status, count(*) FROM fs_proposals WHERE month = ? GROUP BY kind, status",
        (month,),
    ):
        counts[kind]["total"] += number
        if state != "pending":
            counts[kind]["decided"] += number
            decided[state] += number
    return {
        "month": month,
        "status": status,
        "draft": draft,
        "draft_max": DRAFT_MAX,
        "limits": dict(LIMITS),
        "pending": [_card(p, draft, skills, resume) for p in store.pending(month)],
        "counts": counts,
        "decided": decided,
        "summary": _summary(store, month) if status == "done" else None,
    }


def _card(
    proposal: dict, draft: str, skills: dict[str, dict], resume: dict[int, tuple[str, str]]
) -> dict:
    kind = proposal["kind"]
    # The quote travels beside the payload, so an edit of the payload can't change it.
    payload = dict(proposal["payload"])
    source = payload.pop("source", None)
    own = source == OWN_SOURCE  # a point the owner added himself: no quote to look up
    if own:
        source = None
    card = {
        "id": proposal["id"],
        "kind": kind,
        "payload": payload,
        "category": _category(kind, payload, skills),
        "source": source,
        "quote_found": None if source is None else quote_found(source, draft),
        "own": own,
    }
    if kind == "example":
        card["competency_short"] = competency(payload["competency"]).short
    elif kind == "level_change":
        skill = _skill(payload["skill"], skills)
        card["current_level"] = None if skill is None else skill["level"]
    elif kind == "resume_change" and payload["action"] != "add":
        now = resume.get(payload["item"], (None, None))
        card["current_item_text"], card["current_item_section"] = now
    return card


def _category(kind: str, payload: dict, skills: dict[str, dict]) -> int | None:
    """The competency category (1-7) the proposal is shown under, if it has one."""
    if kind == "example":
        return competency(payload["competency"]).category
    if kind == "new_skill":
        return payload["category"]
    if kind == "bullet" and payload["competencies"]:
        return competency(payload["competencies"][0]).category
    if kind == "bullet":
        name = payload["skills"][0] if payload["skills"] else None
    elif kind in ("level_change", "recommendation"):
        name = payload["skill"]
    else:
        name = None
    skill = None if name is None else _skill(name, skills)
    return None if skill is None else skill["category"]


def _skill(name: str, skills: dict[str, dict]) -> dict | None:
    return skills.get(name.strip().lower())


def _summary(store: FlightStore, month: str) -> dict | None:
    """The finished month's progress check, plus how many bullets it added."""
    row = store.conn.execute(
        "SELECT competencies_new, level_changes_json, study_minutes, resume_label "
        "FROM fs_progress WHERE month = ?",
        (month,),
    ).fetchone()
    if row is None:
        return None
    bullets = store.conn.execute(
        "SELECT count(*) FROM fs_bullets WHERE month = ?", (month,)
    ).fetchone()[0]
    return {
        "competencies_new": row[0],
        "level_changes": json.loads(row[1]),
        "bullets": bullets,
        "study_minutes": row[2],
        "resume_label": row[3],
    }


def _flat(text: str) -> str:
    return " ".join(text.split()).casefold()
