"""Flight School's skills web: every node and link, as one graph for the screen
(web_graph), and the numbers for its Overview (overview).

The rule: the graph never carries stored text, meaning no bullet text, example text,
level-event evidence, proposal quotes, drafts or recommendation links. It has ids, kinds,
levels, months, counts, skill names, the regulator's public competency and category
names, and for a recommendation its title, provider, price and hours.

Nodes are the overview, 7 category hubs, 34 competencies, one per skill and one per piece
of evidence (a bullet for each skill it names, an example, or a recommendation that isn't
dismissed). The latest month is the one finished last, not the highest: "grew", "new" and
"fresh" are about it. The next competency is the one not yet ready that most skills link
to; a tie goes to one the newest open recommendation's skill links to, then to the
earlier one in the regulator's list.

Everything comes back in a fixed order, so the screen can lay out the same web the same
way every time.
"""

import sqlite3
from datetime import date, timedelta
from fractions import Fraction

from aicity.competencies import CATEGORIES, COMPETENCIES
from aicity.db import with_transaction
from aicity.flight_competencies import competency_statuses

# How strongly each kind of link pulls in the layout. 0 is drawn but doesn't pull.
_OVERVIEW_HUB = 0
_COMPETENCY_HUB = 0.9
_SKILL_HUB = 0.35
_EVIDENCE_ANCHOR = 0.8


def web_graph(conn: sqlite3.Connection) -> dict:
    """The whole skills web, read from one snapshot of the database."""
    return with_transaction(conn, lambda: _build(conn))


def overview(conn: sqlite3.Connection, today: date, reminder_day: int) -> dict:
    """The Overview panel's numbers, read from one snapshot. No stored text but the
    resume's version label.

    levels_this_year adds up the rises in skill levels from this year's log months: a
    new skill's first level isn't a rise, and a fall isn't taken off. next_log_due
    (reminder_day is 1 to 28) can be in the past, meaning the log is due now.
    """
    return with_transaction(conn, lambda: _overview(conn, today, reminder_day))


def _overview(conn: sqlite3.Connection, today: date, reminder_day: int) -> dict:
    def one(sql: str, *params: str):
        row = conn.execute(sql, params).fetchone()
        return None if row is None else row[0]

    ready = {
        r[0] for r in conn.execute("SELECT competency_id FROM fs_examples WHERE status = 'ready'")
    }
    # The categories in order, so max and min give a tie to the lower number.
    categories = []
    for number in CATEGORIES:
        ids = [c.id for c in COMPETENCIES if c.category == number]
        categories.append({"category": number, "ready": len(ready & set(ids)), "total": len(ids)})

    def share(category: dict) -> Fraction:
        return Fraction(category["ready"], category["total"])

    return {
        "ready": len(ready),
        "total": len(COMPETENCIES),
        "skills": one("SELECT count(*) FROM fs_skills"),
        # A level change belongs to its proposal's month, as in the web.
        "levels_this_year": one(
            "SELECT coalesce(sum(e.to_level - e.from_level), 0) FROM fs_level_events e "
            "JOIN fs_proposals p ON p.id = e.proposal_id "
            "WHERE e.to_level > e.from_level AND substr(p.month, 1, 4) = ?",
            f"{today.year:04}",
        ),
        "months_logged": one("SELECT count(*) FROM fs_months WHERE status = 'done'"),
        "last_month": _done_months(conn)[0],
        "next_log_due": _next_log_due(conn, today, reminder_day).isoformat(),
        "study_minutes": one(
            "SELECT coalesce(sum(minutes), 0) FROM fs_study WHERE substr(day, 1, 7) = ?",
            f"{today:%Y-%m}",
        ),
        "resume_label": one("SELECT label FROM fs_resume_versions ORDER BY id DESC LIMIT 1"),
        "strongest": max(categories, key=share) if ready else None,
        "thinnest": min(categories, key=share),
    }


def _next_log_due(conn: sqlite3.Connection, today: date, reminder_day: int) -> date:
    """This month's reminder day while last month isn't done, otherwise next month's."""
    first = today.replace(day=1)
    last_month = f"{first - timedelta(days=1):%Y-%m}"
    row = conn.execute("SELECT status FROM fs_months WHERE month = ?", (last_month,)).fetchone()
    if row is not None and row[0] == "done":
        first = (first + timedelta(days=31)).replace(day=1)
    return first.replace(day=reminder_day)


def _build(conn: sqlite3.Connection) -> dict:
    latest, previous_done, latest_done = _done_months(conn)
    skills = conn.execute("SELECT id, name, category, level FROM fs_skills ORDER BY id").fetchall()
    supports, pairs = _skill_links(conn)
    examples = conn.execute(
        "SELECT id, competency_id, month, status FROM fs_examples ORDER BY id"
    ).fetchall()
    # Newest last. Dismissed ones are never read.
    recs = conn.execute(
        "SELECT id, skill_id, kind, title, provider, free, price, hours, status, created_at "
        "FROM fs_recommendations WHERE status IN ('open', 'sent', 'done') ORDER BY id"
    ).fetchall()

    evidence = _bullet_evidence(conn, latest)
    for example_id, competency_id, month, _status in examples:
        fresh = latest is not None and month == latest
        evidence.append(_evidence(f"e{example_id}", "example", month, fresh, f"c{competency_id}"))
    open_recs = []  # (skill id, Rec), oldest first
    for rec_id, skill_id, kind, title, provider, free, price, hours, status, created in recs:
        fresh = (
            latest is not None
            and (previous_done is None or created > previous_done)
            and created <= latest_done
        )
        evidence.append(_evidence(f"r{rec_id}", kind, None, fresh, f"s{skill_id}"))
        if status == "open":
            rec = {
                "id": rec_id,
                "kind": kind,
                "title": title,
                "provider": provider,
                "free": bool(free),
                "price": price,
                "hours": hours,
            }
            open_recs.append((skill_id, rec))

    statuses = competency_statuses((e[1], e[3]) for e in examples)
    ready = {competency_id for competency_id, status in statuses.items() if status == "ready"}
    next_ = _next_competency(ready, supports, open_recs)
    next_id = None if next_ is None else next_["competency"]
    skill_nodes = _skill_nodes(conn, skills, latest, evidence, supports, open_recs)

    nodes = [
        {"id": "o", "kind": "overview"},
        *(
            {"id": f"h{number}", "kind": "hub", "category": number, "name": name}
            for number, name in CATEGORIES.items()
        ),
        *(
            {
                "id": f"c{c.id}",
                "kind": "competency",
                "category": c.category,
                "name": c.name,
                "short": c.short,
                "status": statuses[c.id],
                "next": c.id == next_id,
            }
            for c in COMPETENCIES
        ),
        *skill_nodes,
        *evidence,
    ]
    links = [
        *(_link("o", f"h{number}", _OVERVIEW_HUB) for number in CATEGORIES),
        *(_link(f"c{c.id}", f"h{c.category}", _COMPETENCY_HUB) for c in COMPETENCIES),
        *(_link(f"s{s[0]}", f"h{s[2]}", _SKILL_HUB) for s in skills),
        *(
            _link(f"s{skill_id}", f"c{competency_id}", strength)
            for skill_id, linked in supports.items()
            for competency_id, strength in linked.items()
        ),
        *(_link(f"s{a}", f"s{b}", strength) for a, b, strength in pairs),
        *(_link(e["id"], e["anchor"], _EVIDENCE_ANCHOR) for e in evidence),
    ]
    return {
        "latest_month": latest,
        "nodes": nodes,
        "links": links,
        "next": next_,
        "stats": {
            "ready": len(ready),
            "total": len(COMPETENCIES),
            "grew": sum(n["grew"] for n in skill_nodes),
            "skills": len(skill_nodes),
        },
    }


def _done_months(conn: sqlite3.Connection) -> tuple[str | None, str | None, str | None]:
    """(latest done month, when the one before it was done, when it was done)."""
    # Stamps are to the second; rowid settles a tie (these rows are never deleted).
    rows = conn.execute(
        "SELECT month, done_at FROM fs_months WHERE status = 'done' "
        "ORDER BY done_at DESC, rowid DESC LIMIT 2"
    ).fetchall()
    if not rows:
        return None, None, None
    latest, latest_done = rows[0]
    return latest, rows[1][1] if len(rows) > 1 else None, latest_done


def _skill_links(conn: sqlite3.Connection) -> tuple[dict, list]:
    """({skill id: {competency id: strength}}, [(skill, other skill, strength)]).

    A link stored twice (for a skill pair, in either direction) counts once, at its
    highest strength.
    """
    supports: dict[int, dict[str, float]] = {}
    for skill_id, competency_id, strength in conn.execute(
        "SELECT skill_id, competency_id, max(strength) FROM fs_skill_links "
        "WHERE competency_id IS NOT NULL GROUP BY 1, 2 ORDER BY min(id)"
    ):
        supports.setdefault(skill_id, {})[competency_id] = strength
    pairs = conn.execute(
        "SELECT min(skill_id, other_skill_id), max(skill_id, other_skill_id), max(strength) "
        "FROM fs_skill_links WHERE other_skill_id IS NOT NULL GROUP BY 1, 2 ORDER BY 1, 2"
    ).fetchall()
    return supports, pairs


def _bullet_evidence(conn: sqlite3.Connection, latest: str | None) -> list[dict]:
    """One point for each skill a bullet names; names that match no skill are left out."""
    # Names match the way the store matches them (COLLATE NOCASE). DISTINCT: a bullet
    # may name one skill twice.
    rows = conn.execute(
        "SELECT DISTINCT b.id, s.id, b.month FROM fs_bullets b "
        "JOIN json_each(b.links_json, '$.skills') named "
        "JOIN fs_skills s ON s.name = named.value COLLATE NOCASE "
        "ORDER BY b.id, s.id"
    )
    return [
        _evidence(
            f"b{bullet_id}-{skill_id}",
            "bullet",
            month,
            latest is not None and month == latest,
            f"s{skill_id}",
        )
        for bullet_id, skill_id, month in rows
    ]


def _skill_nodes(
    conn: sqlite3.Connection,
    skills: list,
    latest: str | None,
    evidence: list[dict],
    supports: dict,
    open_recs: list,
) -> list[dict]:
    # A level change belongs to its proposal's month (as the month's progress check has
    # it). One with no proposal belongs to no month, and the join leaves it out.
    events = conn.execute(
        "SELECT e.skill_id, e.from_level, e.to_level FROM fs_level_events e "
        "JOIN fs_proposals p ON p.id = e.proposal_id WHERE p.month = ?",
        (latest,),
    ).fetchall()
    first = {skill_id for skill_id, old, _new in events if old is None}
    # A skill that is new this month hasn't grown, even if it also went up a level.
    grew = {skill_id for skill_id, old, new in events if old is not None and new > old} - first
    top_recs = dict(open_recs)  # the newest wins
    nodes = []
    for skill_id, name, category, level in skills:
        node_id = f"s{skill_id}"
        own = [e for e in evidence if e["anchor"] == node_id]
        nodes.append(
            {
                "id": node_id,
                "kind": "skill",
                "category": category,
                "name": name,
                "level": level,
                "grew": skill_id in grew,
                "new": skill_id in first,
                "evidence": len(own),
                "fresh": sum(e["fresh"] for e in own),
                "supports": len(supports.get(skill_id, {})),
                "top_rec": top_recs.get(skill_id),
            }
        )
    return nodes


def _next_competency(ready: set[str], supports: dict, open_recs: list) -> dict | None:
    """The competency to work on next, or None when all are ready."""
    skills_for: dict[str, set[int]] = {}
    for skill_id, linked in supports.items():
        for competency_id in linked:
            skills_for.setdefault(competency_id, set()).add(skill_id)
    newest_skill = open_recs[-1][0] if open_recs else None
    waiting = [c for c in COMPETENCIES if c.id not in ready]
    if not waiting:
        return None
    # min keeps the first of equals, so a full tie goes by place in the list.
    chosen = min(
        waiting,
        key=lambda c: (
            -len(skills_for.get(c.id, ())),
            newest_skill not in skills_for.get(c.id, ()),
        ),
    )
    linked = skills_for.get(chosen.id, set())
    rec = next((r for skill_id, r in reversed(open_recs) if skill_id in linked), None)
    return {"competency": chosen.id, "name": chosen.name, "short": chosen.short, "rec": rec}


def _evidence(node_id: str, kind: str, month: str | None, fresh: bool, anchor: str) -> dict:
    return {
        "id": node_id,
        "kind": "evidence",
        "evidence": kind,
        "month": month,
        "fresh": fresh,
        "anchor": anchor,
    }


def _link(a: str, b: str, strength: float) -> dict:
    return {"a": a, "b": b, "strength": strength}
