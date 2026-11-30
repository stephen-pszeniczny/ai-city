"""What Flight School shows a model about the record so far, and the local-model run.

The context (skills, the 34 competencies, open recommendations, the resume's items without
its header) is read by Claude Code through scripts/flight.py and by the local model.
Stored text shown to either one goes through visible(): saved data is never changed, only
what is shown.
"""

import unicodedata

import httpx

from aicity.competencies import CATEGORIES, COMPETENCIES
from aicity.flight_local import analyse_local
from aicity.flight_resume import resume_sections
from aicity.flight_store import FlightStore

# Invisible code points that Unicode doesn't class as control or format characters: the
# combining grapheme joiner, the Hangul fillers, and the tag block with the supplementary
# variation selectors. U+FE0F, which many emoji need, isn't here.
_INVISIBLE = frozenset({0x034F, 0x115F, 0x1160, 0x3164, 0xFFA0, *range(0xE0000, 0xE01F0)})
# Control, format, line and paragraph separators, private use and unassigned.
_HIDDEN_CATEGORIES = ("Cc", "Cf", "Zl", "Zp", "Co", "Cn")


def visible(text: str) -> str:
    """Spell out as codes (like \\u202e) control and invisible characters, line or paragraph
    separators and private-use or unassigned code points, so stored text can't drive the
    terminal, start a line of its own or hide words in what a model reads. Tabs are kept; a
    newline is spelled out, so split text that has real lines before calling this."""
    return "".join(c.encode("unicode_escape").decode() if _hidden(c) else c for c in text)


def _hidden(c: str) -> bool:
    if c == "\t":
        return False
    return ord(c) in _INVISIBLE or unicodedata.category(c) in _HIDDEN_CATEGORIES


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
    # Each entry is one line, so stored text can't add lines of its own.
    return "\n".join(visible(line) for line in lines)


def run_local(
    store: FlightStore, month: str, model: str, *, only_if_draft: bool = False
) -> list[int]:
    """Run the local model on the month's draft and save its proposals. Returns their ids.

    The model can take minutes and no database lock is held meanwhile. only_if_draft
    refuses (FlightConflict, nothing saved) if proposals reached the month, or its draft
    changed, during that time.
    """
    draft = store.draft(month)
    context = context_text(store)
    # trust_env=False: a proxy setting must never carry the month's notes past this Mac.
    with httpx.Client(trust_env=False) as client:
        items = analyse_local(draft, context, model, client)
    return store.add_proposals(
        month, items, only_if_draft=only_if_draft, analysed_draft=draft if only_if_draft else None
    )
