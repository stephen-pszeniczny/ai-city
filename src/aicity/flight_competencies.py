"""The Competencies screen's read model: where each of the 34 competencies stands.

A competency is "ready" if any of its examples is ready, else "draft" if it has any
example, else "none". The skills web (flight_web.py) lights its competencies by the same
rule. The list view carries no example text, only each example's lengths (code points
after trimming, as the limits count them); the text comes one example at a time.
"""

from collections.abc import Iterable
from datetime import date

from aicity.competencies import CATEGORIES, COMPETENCIES, LIMITS, competency
from aicity.flight_store import FlightStore, example_revision


def competency_statuses(rows: Iterable[tuple[str, str]]) -> dict[str, str]:
    """All 34 statuses, in official order, from (competency id, example status) pairs."""
    ready, started = set(), set()
    for competency_id, status in rows:
        started.add(competency_id)
        if status == "ready":
            ready.add(competency_id)
    return {
        c.id: "ready" if c.id in ready else "draft" if c.id in started else "none"
        for c in COMPETENCIES
    }


HISTORY_MONTHS = 6


def _months_ending(today: date) -> list[str]:
    """The last six months as YYYY-MM, oldest first, the last being today's."""
    year, month = today.year, today.month
    out = []
    for _ in range(HISTORY_MONTHS):
        out.append(f"{year:04d}-{month:02d}")
        month -= 1
        if month == 0:
            year, month = year - 1, 12
    return out[::-1]


def ready_history(rows: Iterable[tuple[str, str | None, str]], today: date) -> dict[int, list[int]]:
    """Per category, how many competencies were ready by the end of each of the last six months.

    rows are (competency id, month or None, updated_at) of the examples that are ready now.
    A competency counts from its earliest ready example's month (else the day it was saved).
    It is an estimate: it can't know about a competency that was ready and then wasn't.
    """
    first: dict[str, str] = {}
    for competency_id, month, updated_at in rows:
        when = month or updated_at[:7]
        if competency_id not in first or when < first[competency_id]:
            first[competency_id] = when
    months = _months_ending(today)
    category_of = {c.id: c.category for c in COMPETENCIES}
    result = {number: [0] * HISTORY_MONTHS for number in CATEGORIES}
    for competency_id, when in first.items():
        for i, month in enumerate(months):
            if when <= month:
                result[category_of[competency_id]][i] += 1
    return result


def competencies_view(store: FlightStore, today: date | None = None) -> dict:
    """The 34 by category, each with its examples oldest first. No example text.

    "ready" and "drafts" both count competencies, not examples.
    """
    today = today or date.today()
    examples = store.examples()  # one read, so statuses, counts and lists agree
    ready_rows = store.conn.execute(
        "SELECT competency_id, month, updated_at FROM fs_examples WHERE status = 'ready'"
    ).fetchall()
    history = ready_history(ready_rows, today)
    statuses = competency_statuses((e["competency_id"], e["status"]) for e in examples)
    listed: dict[str, list[dict]] = {}
    for e in examples:
        listed.setdefault(e["competency_id"], []).append(
            {
                "id": e["id"],
                "status": e["status"],
                "month": e["month"],
                "lengths": {part: len(e[part].strip()) for part in LIMITS},
            }
        )
    values = list(statuses.values())
    return {
        "ready": values.count("ready"),
        "total": len(COMPETENCIES),
        "drafts": values.count("draft"),
        "limits": dict(LIMITS),
        "history_months": _months_ending(today),
        "categories": [
            {
                "category": number,
                "name": name,
                "history": history[number],
                "competencies": [
                    {
                        "id": c.id,
                        "short": c.short,
                        "status": statuses[c.id],
                        "examples": listed.get(c.id, []),
                    }
                    for c in COMPETENCIES
                    if c.category == number
                ],
            }
            for number, name in CATEGORIES.items()
        ],
    }


def example_view(store: FlightStore, example_id: int) -> dict:
    """One example with its text. Raises FlightNotFound.

    "revision" goes back with a save, which is refused if the text has changed since.
    """
    e = store.example(example_id)
    about = competency(e["competency_id"])
    return {
        "id": e["id"],
        "competency_id": about.id,
        "short": about.short,
        "official": about.name,
        "status": e["status"],
        "month": e["month"],
        "situation": e["situation"],
        "action": e["action"],
        "outcome": e["outcome"],
        "updated_at": e["updated_at"],
        "revision": example_revision(e["situation"], e["action"], e["outcome"]),
        "limits": dict(LIMITS),
    }
