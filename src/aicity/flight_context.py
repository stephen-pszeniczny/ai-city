"""What Flight School shows a model about the record so far, and the local-model run.

The context (skills, the 34 competencies, open recommendations, the resume's items without
its header) is read by Claude Code through scripts/flight.py and by the local model.
"""

import httpx

from aicity.competencies import CATEGORIES, COMPETENCIES
from aicity.flight_local import analyse_local
from aicity.flight_resume import resume_sections
from aicity.flight_store import FlightStore


def context_text(store: FlightStore) -> str:
    lines = ["SKILLS"]
    lines += [
        f"- {s['name']} (category {s['category']}, level {s['level']})" for s in store.skills()
    ]
    examples = store.examples()
    ready = {e["competency_id"] for e in examples if e["status"] == "ready"}
    started = {e["competency_id"] for e in examples}
    lines.append("COMPETENCIES")
    for c in COMPETENCIES:
        mark = "ready" if c.id in ready else "draft" if c.id in started else "empty"
        lines.append(f"[{mark}] {c.id} {CATEGORIES[c.category]}: {c.name}")
    lines.append("OPEN RECOMMENDATIONS")
    lines += [
        f"- {r['skill']}: {r['title']}" for r in store.recommendations() if r["status"] == "open"
    ]
    lines.append("RESUME (section, then item id: text; the name and contact details are left out)")
    for s in resume_sections(store.conn, include_header=False):
        lines.append(f"## {s['title']}")
        lines += [f"{item['id']}: {item['text']}" for item in s["items"]]
    return "\n".join(lines)


def run_local(
    store: FlightStore, month: str, model: str, *, only_if_draft: bool = False
) -> list[int]:
    """Run the local model on the month's draft and save its proposals. Returns their ids.

    The model can take minutes and no lock is held meanwhile. only_if_draft refuses
    (FlightConflict, nothing saved) if proposals reached the month during that time.
    """
    draft = store.draft(month)
    context = context_text(store)
    # trust_env=False: a proxy setting must never carry the month's notes past this Mac.
    with httpx.Client(trust_env=False) as client:
        items = analyse_local(draft, context, model, client)
    return store.add_proposals(month, items, only_if_draft=only_if_draft)
