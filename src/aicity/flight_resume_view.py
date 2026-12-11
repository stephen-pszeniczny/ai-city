"""The Resume screen's read model. Reads only.

The header (the name and contact details) never reaches the view: its stored title is the
owner's name, so it is sent as "Name and contact" with a count, and its lines are never
among the changed ones. Only the Word export (flight_resume.py) holds it.

"sections" and their "items" counts are the current resume, the one the export writes.
"added" and "changed" compare the newest version with the one before it, by item id:
a new id is an add, the same id with new text a replace, a missing id a remove. So a
change made since the newest version (its month isn't finished) shows in "items" only.
Changed lines follow the newest version's section order; in each section, adds and
replaces in item order, then removes.
"""

import json
import sqlite3
from datetime import datetime

from aicity.db import with_transaction
from aicity.flight_resume import resume_imported, resume_sections

HEADER_TITLE = "Name and contact"
CHANGED_MAX = 12


def resume_view(conn: sqlite3.Connection, platforms_to_update: list[str]) -> dict:
    """What the Resume screen shows. platforms_to_update is passed through: it comes
    from Opportunity Office (jobs_store.label_out_of_date)."""
    # One transaction, so a change from another program can't land between the reads.
    return with_transaction(conn, lambda: _read(conn, platforms_to_update))


def _read(conn: sqlite3.Connection, platforms_to_update: list[str]) -> dict:
    versions = conn.execute("SELECT count(*) FROM fs_resume_versions").fetchone()[0]
    newest = conn.execute(
        "SELECT label, snapshot_json FROM fs_resume_versions ORDER BY id DESC LIMIT 2"
    ).fetchall()
    added: dict[int, int] = {}  # section id -> lines new in the newest version
    changed: list[dict] = []
    if len(newest) == 2:
        added, changed = _compare(json.loads(newest[1][1]), json.loads(newest[0][1]))
    first_seen, last_changed = _first_seen(conn)
    return {
        "imported": resume_imported(conn),
        "label": newest[0][0] if newest else None,
        "versions": versions,
        "sections": [
            {
                "title": HEADER_TITLE if s["header"] else s["title"],
                "header": s["header"],
                "items": len(s["items"]),
                "added": 0 if s["header"] else added.get(s["id"], 0),
                "items_detail": [] if s["header"] else [_detail(i, first_seen) for i in s["items"]],
            }
            for s in resume_sections(conn)
        ],
        "changed": changed[:CHANGED_MAX],
        "last_changed": last_changed,
        "platforms_to_update": platforms_to_update,
    }


def _label_month(label: str, created_at: str) -> str:
    """The log month a version's label names ("v2 Nov 2026" is 2026-11): a month's log is
    finished the month after, so the day it was saved would name the wrong one."""
    try:
        return datetime.strptime(label.split(" ", 1)[1], "%b %Y").strftime("%Y-%m")
    except (IndexError, ValueError):
        return created_at[:7]


def _first_seen(conn: sqlite3.Connection) -> tuple[dict[int, tuple[str, str, bool]], str | None]:
    """Per item id: the first version holding it, that version's month and whether it is the
    first version (the Word import). Also the newest version's date."""
    seen: dict[int, tuple[str, str, bool]] = {}
    stamp = None
    rows = conn.execute(
        "SELECT label, snapshot_json, created_at FROM fs_resume_versions ORDER BY id"
    ).fetchall()
    for n, (label, snapshot, created_at) in enumerate(rows):
        stamp = created_at
        for section in json.loads(snapshot):
            if section["header"]:
                continue
            for item in section["items"]:
                seen.setdefault(item["id"], (label, _label_month(label, created_at), n == 0))
    return seen, stamp[:10] if stamp else None


def _detail(item: dict, first_seen: dict[int, tuple[str, str, bool]]) -> dict:
    version, month, imported = first_seen.get(item["id"], (None, None, False))
    return {
        "text": item["text"],
        "added_version": version,
        "added_month": month,
        "source": "imported" if imported else "log",
    }


def _compare(before: list[dict], after: list[dict]) -> tuple[dict[int, int], list[dict]]:
    """Lines added per section id, and every changed line outside the header."""
    old = {i["id"]: i["text"] for s in before for i in s["items"]}
    old_by_section = {s["id"]: s for s in before}
    kept = {i["id"] for s in after for i in s["items"]}
    added: dict[int, int] = {}
    changed: list[dict] = []
    # A section is never deleted, so every older section is in the newer version too.
    for section in after:
        earlier = old_by_section.get(section["id"], {"header": False, "items": []})
        if section["header"] or earlier["header"]:
            continue
        lines = []
        for item in section["items"]:
            if item["id"] not in old:
                lines.append(("add", item["text"]))
                added[section["id"]] = added.get(section["id"], 0) + 1
            elif item["text"] != old[item["id"]]:
                lines.append(("replace", item["text"]))
        lines += [("remove", i["text"]) for i in earlier["items"] if i["id"] not in kept]
        changed += [
            {"change": kind, "section": section["title"], "text": text} for kind, text in lines
        ]
    return added, changed
