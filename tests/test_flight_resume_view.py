"""The Resume screen's read model (src/aicity/flight_resume_view.py).

Every resume here is made up. What matters: the header (the name and contact details)
never reaches the view, and the changed lines compare the newest version with the one
before it.
"""

import json
from datetime import UTC, datetime

import pytest

from aicity.db import DbKind, open_database
from aicity.flight_resume import (
    Section,
    apply_resume_change,
    bump_version,
    confirm_import,
    resume_sections,
)
from aicity.flight_resume_view import CHANGED_MAX, HEADER_TITLE, resume_view

NOW = datetime(2026, 11, 15, 15, 0, tzinfo=UTC)
NAME = "Robin Madeup"
CONTACT = "robin@example.com"
SECTIONS = [
    Section(NAME, [CONTACT, "Made-up Town"], header=True),
    Section("Experience", ["Sorted made-up parts", "Labelled example bins"]),
    Section("Skills", ["Spreadsheets"]),
]


@pytest.fixture
def conn(tmp_path):
    c = open_database(tmp_path / "sample.db", DbKind.SAMPLE)
    yield c
    c.close()


def item_id(conn, text: str) -> int:
    return next(i["id"] for s in resume_sections(conn) for i in s["items"] if i["text"] == text)


def change(conn, action, text="", *, section=None, of=None):
    payload = {"action": action, "text": text, "section": section}
    if of is not None:
        payload["item"] = item_id(conn, of)
    apply_resume_change(conn, payload, now=NOW)


def test_before_the_import(conn):
    assert resume_view(conn, []) == {
        "imported": False,
        "label": None,
        "versions": 0,
        "sections": [],
        "changed": [],
        "platforms_to_update": [],
    }


def test_the_first_version_has_nothing_added_or_changed(conn):
    confirm_import(conn, SECTIONS, now=NOW)
    assert resume_view(conn, ["Platform B"]) == {
        "imported": True,
        "label": "v1 Nov 2026",
        "versions": 1,
        "sections": [
            {"title": HEADER_TITLE, "header": True, "items": 2, "added": 0},
            {"title": "Experience", "header": False, "items": 2, "added": 0},
            {"title": "Skills", "header": False, "items": 1, "added": 0},
        ],
        "changed": [],
        "platforms_to_update": ["Platform B"],
    }


def test_an_add_a_replace_and_a_remove(conn):
    confirm_import(conn, SECTIONS, now=NOW)
    change(conn, "add", "Timed example runs", section="Experience")
    change(conn, "replace", "Sorted and counted made-up parts", of="Sorted made-up parts")
    change(conn, "remove", of="Labelled example bins")
    change(conn, "add", "Made-up certificate", section="Certifications")
    bump_version(conn, "2026-11", now=NOW)

    view = resume_view(conn, [])
    assert (view["label"], view["versions"]) == ("v2 Nov 2026", 2)
    assert [(s["title"], s["items"], s["added"]) for s in view["sections"]] == [
        (HEADER_TITLE, 2, 0),
        ("Experience", 2, 1),
        ("Skills", 1, 0),
        ("Certifications", 1, 1),
    ]
    assert view["changed"] == [
        {"change": "replace", "section": "Experience", "text": "Sorted and counted made-up parts"},
        {"change": "add", "section": "Experience", "text": "Timed example runs"},
        {"change": "remove", "section": "Experience", "text": "Labelled example bins"},
        {"change": "add", "section": "Certifications", "text": "Made-up certificate"},
    ]


def test_only_the_last_two_versions_are_compared(conn):
    confirm_import(conn, SECTIONS, now=NOW)
    change(conn, "add", "Timed example runs", section="Experience")
    bump_version(conn, "2026-11", now=NOW)
    change(conn, "add", "Charts", section="Skills")
    bump_version(conn, "2026-12", now=NOW)
    view = resume_view(conn, [])
    assert view["changed"] == [{"change": "add", "section": "Skills", "text": "Charts"}]
    assert [s["added"] for s in view["sections"]] == [0, 0, 1]


def test_a_change_not_yet_in_a_version_is_counted_but_not_listed(conn):
    confirm_import(conn, SECTIONS, now=NOW)
    change(conn, "add", "Charts", section="Skills")  # its month isn't finished yet
    view = resume_view(conn, [])
    assert view["sections"][2] == {"title": "Skills", "header": False, "items": 2, "added": 0}
    assert view["changed"] == []


def test_the_header_never_reaches_the_view(conn):
    confirm_import(conn, SECTIONS, now=NOW)
    header = resume_sections(conn)[0]
    first, second = (i["id"] for i in header["items"])
    # The app refuses to change the header, so change the rows directly: one line
    # replaced, one removed and one added.
    conn.execute("UPDATE fs_resume_items SET text = 'new-robin@example.com' WHERE id = ?", (first,))
    conn.execute(
        "UPDATE fs_resume_items SET archived_at = '2026-11-15T15:00:00Z' WHERE id = ?", (second,)
    )
    conn.execute(
        "INSERT INTO fs_resume_items (section_id, position, text, updated_at) "
        "VALUES (?, 5, '555-0100 made up', '2026-11-15T15:00:00Z')",
        (header["id"],),
    )
    bump_version(conn, "2026-11", now=NOW)

    view = resume_view(conn, [])
    assert view["sections"][0] == {"title": HEADER_TITLE, "header": True, "items": 2, "added": 0}
    assert view["changed"] == []
    sent = json.dumps(view)
    for private in (NAME, "Robin", "example.com", "Made-up Town", "555-0100"):
        assert private not in sent


def test_changed_lines_are_capped(conn):
    confirm_import(conn, SECTIONS, now=NOW)
    for n in range(CHANGED_MAX + 3):
        change(conn, "add", f"Made-up line {n}", section="Experience")
    bump_version(conn, "2026-11", now=NOW)
    view = resume_view(conn, [])
    assert CHANGED_MAX == 12
    assert [c["text"] for c in view["changed"]] == [f"Made-up line {n}" for n in range(12)]
    assert view["sections"][1]["added"] == 15  # the count isn't capped


def test_the_view_reads_in_one_transaction(conn):
    confirm_import(conn, SECTIONS, now=NOW)
    outside: list[str] = []
    selects: list[str] = []

    def trace(sql: str) -> None:
        if sql.lstrip().upper().startswith("SELECT"):
            selects.append(sql)
            if not conn.in_transaction:
                outside.append(sql)

    conn.set_trace_callback(trace)
    resume_view(conn, [])
    assert selects
    assert outside == []
