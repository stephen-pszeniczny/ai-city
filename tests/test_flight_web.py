"""The Flight School skills web graph.

Every log, skill and example here is made up.
"""

import json
from collections import Counter
from datetime import UTC, date, datetime, timedelta

import pytest

from aicity.competencies import CATEGORIES, COMPETENCIES
from aicity.db import DbKind, open_database
from aicity.flight_store import FlightStore
from aicity.flight_web import overview, web_graph
from aicity.tasks import TaskStore

NOW = datetime(2026, 12, 2, 15, 0, tzinfo=UTC)


@pytest.fixture
def conn(tmp_path):
    c = open_database(tmp_path / "sample.db", DbKind.SAMPLE)
    yield c
    c.close()


@pytest.fixture
def now():
    """The clock's time; a test moves it with now[0] += ..."""
    return [NOW]


@pytest.fixture
def store(conn, now):
    tasks = TaskStore(conn, stale_after_days=7, clock=lambda: now[0])
    return FlightStore(conn, tasks, clock=lambda: now[0])


def item(proposal_kind, /, **payload):
    return {"kind": proposal_kind, "payload": payload}


def skill(name, *competencies, category=1, level=2, related=()):
    return item(
        "new_skill",
        name=name,
        category=category,
        level=level,
        related=list(related),
        competencies=list(competencies),
    )


def bullet(*skills, text="Tidied an imaginary workshop"):
    return item("bullet", text=text, skills=list(skills), competencies=[])


def example(competency="2.2", situation="S", action="A", outcome="O"):
    return item(
        "example", competency=competency, situation=situation, action=action, outcome=outcome
    )


def level(name, to, evidence=""):
    return item("level_change", skill=name, to=to, evidence=evidence)


def rec(skill_name, title="Practice drill", kind="task", **extra):
    payload = {
        "skill": skill_name,
        "kind": kind,
        "title": title,
        "provider": "",
        "url": None,
        "price": "",
        "free": True,
        **extra,
    }
    return {"kind": "recommendation", "payload": payload}


def accept(store, *items, month="2026-11"):
    """Propose a batch and accept each in order; the last decision closes the month."""
    for pid in store.add_proposals(month, list(items)):
        store.decide(pid, "accept")


def nodes(graph, kind):
    return [n for n in graph["nodes"] if n["kind"] == kind]


def by_id(graph):
    return {n["id"]: n for n in graph["nodes"]}


def skill_node(graph, name):
    [found] = [n for n in nodes(graph, "skill") if n["name"] == name]
    return found


def skill_id(conn, name):
    return conn.execute("SELECT id FROM fs_skills WHERE name = ?", (name,)).fetchone()[0]


def links_between(graph, a, b):
    return [x["strength"] for x in graph["links"] if {x["a"], x["b"]} == {a, b}]


# --- The frame --------------------------------------------------------------------


def test_empty_database_still_has_the_frame(conn):
    g = web_graph(conn)
    kinds = Counter(n["kind"] for n in g["nodes"])
    assert kinds == {"overview": 1, "hub": 7, "competency": 34}
    assert g["latest_month"] is None
    assert g["stats"] == {"ready": 0, "total": 34, "grew": 0, "skills": 0}
    assert g["next"] == {
        "competency": "1.1",
        "name": COMPETENCIES[0].name,
        "short": COMPETENCIES[0].short,
        "rec": None,
    }
    assert [n["id"] for n in g["nodes"] if n.get("next")] == ["c1.1"]


def test_frame_nodes_and_links(conn):
    g = web_graph(conn)
    assert set(g) == {"latest_month", "nodes", "links", "next", "stats"}
    assert g["nodes"][0] == {"id": "o", "kind": "overview"}
    assert nodes(g, "hub") == [
        {"id": f"h{n}", "kind": "hub", "category": n, "name": CATEGORIES[n]} for n in range(1, 8)
    ]
    assert [n["id"] for n in nodes(g, "competency")] == [f"c{c.id}" for c in COMPETENCIES]
    assert by_id(g)["c2.1"] == {
        "id": "c2.1",
        "kind": "competency",
        "category": 2,
        "name": COMPETENCIES[10].name,
        "short": "Verbal communication",
        "status": "none",
        "next": False,
    }
    for n in range(1, 8):
        assert links_between(g, "o", f"h{n}") == [0]
    for c in COMPETENCIES:
        assert links_between(g, f"c{c.id}", f"h{c.category}") == [0.9]
    assert len(g["links"]) == 7 + 34


# --- Skills and links ---------------------------------------------------------------


def test_skill_node_and_its_links(store, conn):
    accept(store, skill("Welding", "1.4", category=3, level=4))
    sid = f"s{skill_id(conn, 'Welding')}"
    g = web_graph(conn)
    assert by_id(g)[sid] == {
        "id": sid,
        "kind": "skill",
        "category": 3,
        "name": "Welding",
        "level": 4,
        "grew": False,
        "new": True,
        "evidence": 0,
        "fresh": 0,
        "supports": 1,
        "top_rec": None,
    }
    assert links_between(g, sid, "h3") == [0.35]
    assert links_between(g, sid, "c1.4") == [0.5]
    assert g["stats"]["skills"] == 1


def test_skill_pairs_are_deduplicated(store, conn):
    accept(store, skill("Alpha"), skill("Beta", related=["Alpha"]))
    a, b = skill_id(conn, "Alpha"), skill_id(conn, "Beta")
    for one, other, strength in ((a, b, 0.8), (b, a, 0.3)):
        conn.execute(
            "INSERT INTO fs_skill_links (skill_id, other_skill_id, strength) VALUES (?, ?, ?)",
            (one, other, strength),
        )
    assert links_between(web_graph(conn), f"s{a}", f"s{b}") == [0.8]


def test_a_repeated_competency_link_is_drawn_once(store, conn):
    accept(store, skill("Alpha", "1.4", "1.4"))
    g = web_graph(conn)
    node = skill_node(g, "Alpha")
    assert node["supports"] == 1
    assert links_between(g, node["id"], "c1.4") == [0.5]


# --- Evidence -----------------------------------------------------------------------


def test_bullet_draws_one_point_per_matched_skill_case_insensitive(store, conn):
    accept(
        store,
        skill("Python"),
        skill("Soldering"),
        bullet("python", "PYTHON", "Nowhere", "soldering"),
        bullet("Nowhere"),
        bullet(),
    )
    python, soldering = skill_id(conn, "Python"), skill_id(conn, "Soldering")
    first = conn.execute("SELECT min(id) FROM fs_bullets").fetchone()[0]
    g = web_graph(conn)
    assert [(n["id"], n["anchor"]) for n in nodes(g, "evidence")] == [
        (f"b{first}-{python}", f"s{python}"),
        (f"b{first}-{soldering}", f"s{soldering}"),
    ]
    assert nodes(g, "evidence")[0] == {
        "id": f"b{first}-{python}",
        "kind": "evidence",
        "evidence": "bullet",
        "month": "2026-11",
        "fresh": True,
        "anchor": f"s{python}",
    }
    assert links_between(g, f"b{first}-{python}", f"s{python}") == [0.8]
    assert skill_node(g, "Python")["evidence"] == 1


def test_a_bullet_stored_without_links_is_not_drawn(store, conn):
    accept(store, skill("Python"))
    conn.execute("INSERT INTO fs_bullets (month, text) VALUES ('2026-11', 'Swept up')")
    assert nodes(web_graph(conn), "evidence") == []


def test_examples_hang_from_their_competency(store, conn):
    accept(store, example("4.1"))
    eid = f"e{store.examples()[0]['id']}"
    g = web_graph(conn)
    assert nodes(g, "evidence") == [
        {
            "id": eid,
            "kind": "evidence",
            "evidence": "example",
            "month": "2026-11",
            "fresh": True,
            "anchor": "c4.1",
        }
    ]
    assert links_between(g, eid, "c4.1") == [0.8]


def test_an_example_with_no_month_is_never_fresh(conn):
    conn.execute(
        "INSERT INTO fs_examples (competency_id, situation, action, outcome, status, updated_at) "
        "VALUES ('1.3', 'x', 'y', 'z', 'draft', '2026-12-01T14:00:00Z')"
    )
    # No month is done either: a missing month must not match a missing latest month.
    [node] = nodes(web_graph(conn), "evidence")
    assert (node["month"], node["fresh"]) == (None, False)


def test_nothing_is_fresh_before_a_month_is_done(store, conn):
    ids = store.add_proposals(
        "2026-11", [skill("Alpha"), bullet("Alpha"), example(), rec("Alpha"), bullet()]
    )
    for pid in ids[:-1]:
        store.decide(pid, "accept")
    g = web_graph(conn)
    assert g["latest_month"] is None
    assert [n["fresh"] for n in nodes(g, "evidence")] == [False, False, False]
    assert skill_node(g, "Alpha")["fresh"] == 0
    assert skill_node(g, "Alpha")["new"] is False


def test_fresh_evidence_belongs_to_the_latest_month(store, conn, now):
    accept(store, skill("Alpha"), bullet("Alpha"), rec("Alpha", "Old drill"), month="2026-10")
    g = web_graph(conn)
    # The only done month: its evidence is fresh, the recommendation too.
    assert [n["fresh"] for n in nodes(g, "evidence")] == [True, True]
    now[0] += timedelta(days=30)
    accept(store, bullet("Alpha"), rec("Alpha", "New drill", kind="course"))
    now[0] += timedelta(days=1)
    # Made after the latest month was done (an open month's accepted recommendation).
    ids = store.add_proposals("2026-12", [rec("Alpha", "Later drill"), bullet()])
    store.decide(ids[0], "accept")
    g = web_graph(conn)
    assert [(n["evidence"], n["month"], n["fresh"], n["id"][0]) for n in nodes(g, "evidence")] == [
        ("bullet", "2026-10", False, "b"),
        ("bullet", "2026-11", True, "b"),
        ("task", None, False, "r"),
        ("course", None, True, "r"),
        ("task", None, False, "r"),
    ]
    node = skill_node(g, "Alpha")
    assert (node["evidence"], node["fresh"]) == (5, 2)


def test_dismissed_recommendations_are_not_drawn(store, conn):
    accept(
        store,
        skill("Alpha", "1.4"),
        rec("Alpha", "Kept open"),
        rec("Alpha", "Sent along"),
        rec("Alpha", "Finished", kind="course"),
        rec("Alpha", "Dropped"),
    )
    ids = {r["title"]: r["id"] for r in store.recommendations()}
    store.send_recommendation(ids["Sent along"])
    for title, status in (("Finished", "done"), ("Dropped", "dismissed")):
        conn.execute("UPDATE fs_recommendations SET status = ? WHERE id = ?", (status, ids[title]))
    g = web_graph(conn)
    assert [n["id"] for n in nodes(g, "evidence")] == [
        f"r{ids[t]}" for t in ("Kept open", "Sent along", "Finished")
    ]
    node = skill_node(g, "Alpha")
    assert node["evidence"] == 3
    # Only an open one can be the top one, even though newer ones exist.
    assert node["top_rec"]["id"] == ids["Kept open"]


def test_top_rec_is_the_newest_open_one_without_its_link(store, conn):
    accept(
        store,
        skill("Alpha", "1.4"),
        rec("Alpha", "First"),
        rec(
            "Alpha",
            "Second",
            kind="course",
            provider="Made-up Academy",
            url="https://example.com/course",
            price="$10",
            free=False,
            hours=6,
        ),
    )
    g = web_graph(conn)
    expected = {
        "id": store.recommendations()[-1]["id"],
        "kind": "course",
        "title": "Second",
        "provider": "Made-up Academy",
        "free": False,
        "price": "$10",
        "hours": 6.0,
    }
    assert skill_node(g, "Alpha")["top_rec"] == expected
    assert skill_node(g, "Alpha")["top_rec"]["free"] is False
    assert g["next"]["rec"] == expected


# --- The latest month, grew and new ---------------------------------------------------


def test_latest_month_is_the_last_finished_not_the_highest(store, conn, now):
    accept(store, example(), month="2026-10")
    now[0] += timedelta(days=1)
    accept(store, example(), month="2026-09")
    assert web_graph(conn)["latest_month"] == "2026-09"


def test_latest_month_tie_goes_to_the_month_row_made_later(store, conn):
    accept(store, example(), month="2026-10")
    accept(store, example(), month="2026-09")
    assert web_graph(conn)["latest_month"] == "2026-09"


def test_grew_and_new_count_only_the_latest_month(store, conn, now):
    accept(store, skill("Earlier"), skill("Riser"), skill("Faller", level=3), month="2026-09")
    now[0] += timedelta(days=30)
    accept(store, level("Earlier", 3), month="2026-10")
    now[0] += timedelta(days=30)
    accept(store, level("Riser", 3), level("Faller", 2), skill("Fresh"))
    # An event that came from no proposal belongs to no month.
    conn.execute(
        "INSERT INTO fs_level_events (skill_id, from_level, to_level, at) "
        "VALUES (?, 1, 5, '2027-01-30T15:00:00Z')",
        (skill_id(conn, "Earlier"),),
    )
    g = web_graph(conn)
    assert g["latest_month"] == "2026-11"
    assert {n["name"]: (n["grew"], n["new"]) for n in nodes(g, "skill")} == {
        "Earlier": (False, False),
        "Riser": (True, False),
        "Faller": (False, False),
        "Fresh": (False, True),
    }
    assert g["stats"] == {"ready": 0, "total": 34, "grew": 1, "skills": 4}


def test_a_skill_new_and_levelled_in_the_latest_month_did_not_grow(store, conn, now):
    accept(store, skill("Riser"), month="2026-10")
    now[0] += timedelta(days=30)
    accept(store, skill("Fresh"), level("Fresh", 3), level("Riser", 3))
    g = web_graph(conn)
    fresh = skill_node(g, "Fresh")
    assert (fresh["level"], fresh["grew"], fresh["new"]) == (3, False, True)
    assert g["stats"]["grew"] == 1  # Riser only


# --- Competencies and the next one ----------------------------------------------------


def test_competency_status_ready_draft_none(store, conn):
    accept(store, example("1.4"), example("1.4"), example("2.2"))
    store.set_example_status(store.examples()[0]["id"], "ready")
    g = web_graph(conn)
    assert [by_id(g)[f"c{c}"]["status"] for c in ("1.4", "2.2", "3.1")] == [
        "ready",
        "draft",
        "none",
    ]
    assert g["stats"]["ready"] == 1


def test_next_prefers_most_linked_skills_then_list_order(store, conn):
    accept(
        store,
        skill("Alpha", "3.4", "4.1"),
        skill("Beta", "3.4", "4.1"),
        skill("Gamma", "1.5", "1.5", "1.5"),
    )
    g = web_graph(conn)
    # 3.4 and 4.1 both have two skills; 1.5's repeated links are still one skill.
    assert g["next"] == {
        "competency": "3.4",
        "name": by_id(g)["c3.4"]["name"],
        "short": "Financial awareness",
        "rec": None,
    }
    assert [n["id"] for n in g["nodes"] if n.get("next")] == ["c3.4"]


def test_next_skips_ready_competencies_but_not_drafts(store, conn):
    accept(store, skill("Alpha", "3.4"), skill("Beta", "3.4", "4.1"), example("3.4"))
    assert web_graph(conn)["next"]["competency"] == "3.4"
    store.set_example_status(store.examples()[0]["id"], "ready")
    assert web_graph(conn)["next"]["competency"] == "4.1"


def test_next_tie_goes_to_the_newest_open_recommendations_skill(store, conn):
    accept(
        store,
        skill("Alpha", "1.4"),
        skill("Beta", "4.1"),
        skill("Gamma", "6.1"),
        rec("Alpha", "Older open"),
        rec("Beta", "Newest open"),
        rec("Gamma", "Newer but dismissed"),
    )
    conn.execute(
        "UPDATE fs_recommendations SET status = 'dismissed' WHERE title = 'Newer but dismissed'"
    )
    next_ = web_graph(conn)["next"]
    assert next_["competency"] == "4.1"
    assert next_["rec"]["title"] == "Newest open"


def test_next_rec_is_the_newest_open_one_linked_to_it(store, conn):
    accept(
        store,
        skill("Alpha", "3.4"),
        skill("Beta", "3.4"),
        skill("Gamma", "6.1"),
        rec("Alpha", "For alpha"),
        rec("Beta", "For beta"),
        rec("Gamma", "Elsewhere"),
    )
    next_ = web_graph(conn)["next"]
    assert next_["competency"] == "3.4"
    assert next_["rec"]["title"] == "For beta"


def test_next_tie_uses_list_position_not_string_order(store, conn):
    accept(store, skill("Alpha", "1.10", "1.2"))
    assert web_graph(conn)["next"]["competency"] == "1.2"


def test_no_next_when_all_34_are_ready(store, conn):
    accept(store, *[example(c.id) for c in COMPETENCIES])
    for ex in store.examples():
        store.set_example_status(ex["id"], "ready")
    g = web_graph(conn)
    assert g["next"] is None
    assert not any(n.get("next") for n in g["nodes"])
    assert g["stats"]["ready"] == 34


# --- Privacy --------------------------------------------------------------------------


def test_graph_never_contains_stored_text(store, conn):
    bullet_text = "BULLET-TEXT catalogued the moon rocks"
    parts = ["SITUATION-TEXT lunar depot", "ACTION-TEXT I sorted crates", "OUTCOME-TEXT all tidy"]
    evidence = "EVIDENCE-TEXT ran the crater survey"
    url = "https://example.com/URL-TEXT"
    quote = "SOURCE-QUOTE from an invented diary"
    draft = "DRAFT-TEXT an invented dump"
    store.save_draft("2026-11", draft)
    accept(
        store,
        skill("Rock sorting", "1.4"),
        bullet("Rock sorting", text=bullet_text),
        example("1.4", *parts),
        level("Rock sorting", 3, evidence),
        rec("Rock sorting", "Geology basics", kind="course", url=url, source=quote),
    )
    g = web_graph(conn)
    body = json.dumps(g)
    # The rows behind every kind of node are there, so the check below means something.
    assert Counter(n["evidence"] for n in nodes(g, "evidence")) == {
        "bullet": 1,
        "example": 1,
        "course": 1,
    }
    for text in [bullet_text, *parts, evidence, url, quote, draft]:
        assert text not in body


def test_reading_the_graph_leaves_no_transaction_open(conn):
    web_graph(conn)
    assert not conn.in_transaction


# --- The overview numbers -------------------------------------------------------------


def ready_up(store, *competencies, month="2026-11"):
    """One example for each id (repeats allowed), every one marked ready."""
    before = {e["id"] for e in store.examples()}
    accept(store, *[example(c) for c in competencies], month=month)
    for ex in store.examples():
        if ex["id"] not in before:
            store.set_example_status(ex["id"], "ready")


def category_size(number):
    return sum(c.category == number for c in COMPETENCIES)


def ids_in(number, count):
    return [c.id for c in COMPETENCIES if c.category == number][:count]


def test_overview_empty(conn):
    o = overview(conn, date(2026, 12, 2), 1)
    assert o["last_month"] is None and o["strongest"] is None and o["resume_label"] is None
    assert o["next_log_due"] == "2026-12-01"
    assert o == {
        "ready": 0,
        "total": 34,
        "skills": 0,
        "levels_this_year": 0,
        "months_logged": 0,
        "last_month": None,
        "next_log_due": "2026-12-01",
        "study_minutes": 0,
        "resume_label": None,
        "strongest": None,
        "thinnest": {"category": 1, "ready": 0, "total": category_size(1)},
    }


def test_overview_counts(store, conn, now):
    accept(store, skill("Alpha"), skill("Beta"), month="2026-09")
    now[0] += timedelta(days=1)
    # Two ready examples for one competency count once; a draft doesn't count.
    ready_up(store, "2.1", "2.1", month="2026-10")
    now[0] += timedelta(days=1)
    accept(store, example("3.4"), month="2026-08")
    store.add_proposals("2026-11", [bullet()])  # proposed, not done
    for day, minutes in (("2026-11-30", 500), ("2026-12-01", 25), ("2026-12-31", 40)):
        store.log_study(day, minutes)
    store.log_study("2025-12-05", 300)  # the same month a year earlier
    o = overview(conn, date(2026, 12, 2), 1)
    assert (o["ready"], o["total"], o["skills"]) == (1, 34, 2)
    assert o["months_logged"] == 3
    assert o["study_minutes"] == 65
    # The month finished last, not the highest: the same one the web graph names.
    assert o["last_month"] == "2026-08" == web_graph(conn)["latest_month"]


def test_resume_label_is_the_newest_version(conn):
    for label in ("v2 Nov 2026", "v1 Oct 2026"):
        conn.execute(
            "INSERT INTO fs_resume_versions (label, snapshot_json, created_at) "
            "VALUES (?, '[]', '2026-11-01T12:00:00Z')",
            (label,),
        )
    assert overview(conn, date(2026, 12, 2), 1)["resume_label"] == "v1 Oct 2026"


def test_next_log_due_can_be_later_this_month_or_already_past(conn):
    assert overview(conn, date(2026, 12, 2), 5)["next_log_due"] == "2026-12-05"
    assert overview(conn, date(2026, 12, 20), 5)["next_log_due"] == "2026-12-05"


def test_next_log_due_moves_on_when_last_month_is_done(store, conn):
    accept(store, bullet(), month="2026-11")
    assert overview(conn, date(2026, 12, 2), 3)["next_log_due"] == "2027-01-03"
    assert overview(conn, date(2026, 12, 31), 3)["next_log_due"] == "2027-01-03"


def test_next_log_due_looks_at_the_month_before_not_the_latest_done(store, conn):
    accept(store, bullet(), month="2026-09")
    assert overview(conn, date(2026, 12, 2), 3)["next_log_due"] == "2026-12-03"


def test_strongest_and_thinnest_go_by_share_ready(store, conn):
    # One ready in each of two categories of different sizes, the rest with none.
    ordered = sorted(range(1, 8), key=category_size)
    small, big = ordered[0], ordered[-1]
    assert category_size(small) < category_size(big)
    ready_up(store, *ids_in(small, 1), *ids_in(big, 1))
    o = overview(conn, date(2026, 12, 2), 1)
    assert o["strongest"] == {"category": small, "ready": 1, "total": category_size(small)}
    untouched = min(set(range(1, 8)) - {small, big})
    assert o["thinnest"] == {"category": untouched, "ready": 0, "total": category_size(untouched)}


def test_strongest_and_thinnest_ties_go_to_the_lower_category(store, conn):
    # 7 and 2 are fully ready (a tie at the top); every other category has none.
    ready_up(store, *ids_in(7, category_size(7)), *ids_in(2, category_size(2)))
    o = overview(conn, date(2026, 12, 2), 1)
    assert o["strongest"] == {
        "category": 2,
        "ready": category_size(2),
        "total": category_size(2),
    }
    assert o["thinnest"] == {"category": 1, "ready": 0, "total": category_size(1)}


def test_levels_this_year_counts_only_rises_from_this_years_months(store, conn, now):
    accept(store, skill("Alpha", level=1), skill("Faller", level=4), month="2025-11")
    # A 2025 month reviewed in 2026 belongs to 2025.
    now[0] = datetime(2026, 1, 5, 15, 0, tzinfo=UTC)
    accept(store, level("Alpha", 2), month="2025-12")
    # 2026: up two, a fall (not taken off), and a new skill (not a rise).
    accept(store, level("Alpha", 4), level("Faller", 2), skill("Fresh", level=5), month="2026-01")
    accept(store, level("Alpha", 5), month="2026-02")
    # An event that came from no proposal belongs to no month.
    conn.execute(
        "INSERT INTO fs_level_events (skill_id, from_level, to_level, at) "
        "VALUES (?, 1, 5, '2026-03-01T15:00:00Z')",
        (skill_id(conn, "Alpha"),),
    )
    assert overview(conn, date(2026, 12, 2), 1)["levels_this_year"] == 3


def test_reading_the_overview_leaves_no_transaction_open(conn):
    overview(conn, date(2026, 12, 2), 1)
    assert not conn.in_transaction
