"""The engineering regulator's competency list (34 competencies in 7 categories)."""

import pytest

from aicity.competencies import CATEGORIES, COMPETENCIES, LIMITS, competency


def test_seven_categories():
    assert sorted(CATEGORIES) == [1, 2, 3, 4, 5, 6, 7]
    assert CATEGORIES[2] == "Communication"


def test_thirty_four_competencies_with_matching_categories():
    assert len(COMPETENCIES) == 34
    assert len({c.id for c in COMPETENCIES}) == 34
    for c in COMPETENCIES:
        assert int(c.id.split(".")[0]) == c.category
    counts = [sum(c.category == n for c in COMPETENCIES) for n in range(1, 8)]
    assert counts == [10, 3, 5, 2, 6, 5, 3]


def test_order_and_lookup():
    assert [c.id for c in COMPETENCIES][:3] == ["1.1", "1.2", "1.3"]
    assert COMPETENCIES[9].id == "1.10"
    assert competency("7.3").category == 7
    with pytest.raises(KeyError):
        competency("9.9")


def test_professional_standards():
    marked = [c.id for c in COMPETENCIES if c.professional_standards]
    assert marked == ["1.1", "1.6", "1.9", "2.3", "5.1", "6.2"]


def test_limits():
    assert LIMITS == {"situation": 300, "action": 1650, "outcome": 300}


def test_names_are_clean():
    for c in COMPETENCIES:
        assert 10 < len(c.name) < 200
        assert "standards competency" not in c.name
        assert c.name == " ".join(c.name.split())


SHORT_NAMES = {
    "1.1": "Codes and standards", "1.2": "Design constraints", "1.3": "Technical risk",
    "1.4": "Engineering design", "1.5": "Verifying results", "1.6": "Safety codes",
    "1.7": "Systems thinking", "1.8": "Project life cycle", "1.9": "Peer review and QA",
    "1.10": "Drawings and documents", "2.1": "Verbal communication",
    "2.2": "Written communication", "2.3": "Document review", "3.1": "Project management",
    "3.2": "Planning responsibility", "3.3": "Resource limits", "3.4": "Financial awareness",
    "3.5": "Seeking feedback", "4.1": "Collaboration", "4.2": "Resolving differences",
    "5.1": "Code of Ethics", "5.2": "Scope of practice", "5.3": "Conflict of interest",
    "5.4": "Accountability", "5.5": "Stamp and seal", "5.6": "Self-awareness",
    "6.1": "Protecting the public", "6.2": "Engineering and the public",
    "6.3": "Regulatory bodies", "6.4": "Sustainability guidelines",
    "6.5": "Applying sustainability", "7.1": "Professional development",
    "7.2": "Knowledge gaps", "7.3": "Development plan",
}  # fmt: skip


def test_short_names_are_the_owners_approved_list():
    assert {c.id: c.short for c in COMPETENCIES} == SHORT_NAMES


def test_short_names_are_short_and_unique():
    shorts = [c.short for c in COMPETENCIES]
    assert len(set(shorts)) == 34
    assert all(1 <= len(s) <= 30 and s == s.strip() for s in shorts)
