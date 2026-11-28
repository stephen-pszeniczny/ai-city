"""Flight School proposals: the shape every model suggestion must have before it's saved."""

import pytest

from aicity.flight_proposals import FlightError, validate_payload, validate_proposals

GOOD = {
    "bullet": {
        "text": "Reviewed a ventilation design with two other disciplines",
        "skills": ["Design review"],
        "competencies": ["1.4", "4.1"],
    },
    "example": {"competency": "2.2", "situation": "S", "action": "I wrote…", "outcome": "O"},
    "new_skill": {
        "name": "Design review",
        "category": 1,
        "level": 2,
        "related": ["Python"],
        "competencies": ["1.9"],
    },
    "level_change": {"skill": "Python", "to": 3, "evidence": "Automated a calculation"},
    "recommendation": {
        "skill": "Python",
        "kind": "course",
        "title": "Python for engineers",
        "provider": "Example U",
        "url": "https://example.com/c",
        "price": "Free",
        "free": True,
    },
    "resume_change": {
        "section": "Experience",
        "action": "add",
        "item": None,
        "text": "Reviewed designs across disciplines",
    },
}


@pytest.mark.parametrize("kind", list(GOOD))
def test_good_payloads(kind):
    assert validate_payload(kind, GOOD[kind]) == GOOD[kind]


def test_a_good_file():
    items = [{"kind": k, "payload": p} for k, p in GOOD.items()]
    assert validate_proposals(items) == items


@pytest.mark.parametrize(
    ("kind", "change", "field"),
    [
        ("example", {"action": "x" * 1651}, "action"),
        ("example", {"situation": "x" * 301}, "situation"),
        ("example", {"competency": "9.9"}, "competency"),
        ("new_skill", {"level": 7}, "level"),
        ("new_skill", {"category": 0}, "category"),
        ("level_change", {"to": 0}, "to"),
        ("recommendation", {"url": "http://example.com"}, "url"),
        ("recommendation", {"free": "yes"}, "free"),
        ("bullet", {"text": ""}, "text"),
        ("bullet", {"competencies": ["1.99"]}, "competencies"),
        ("resume_change", {"action": "rewrite"}, "action"),
        ("resume_change", {"action": "replace", "item": None}, "item"),
        ("bullet", {"extra": 1}, "extra"),
    ],
)
def test_bad_payloads_name_the_field(kind, change, field):
    with pytest.raises(FlightError, match=field):
        validate_payload(kind, {**GOOD[kind], **change})


def test_missing_field():
    payload = dict(GOOD["bullet"])
    del payload["text"]
    with pytest.raises(FlightError, match="text"):
        validate_payload("bullet", payload)


def test_one_bad_item_refuses_the_whole_file_and_names_it():
    items = [
        {"kind": "bullet", "payload": GOOD["bullet"]},
        {"kind": "example", "payload": {**GOOD["example"], "outcome": "x" * 301}},
    ]
    with pytest.raises(FlightError, match="item 2") as err:
        validate_proposals(items)
    assert "xxx" not in str(err.value)  # never echoes the text


@pytest.mark.parametrize(
    "data",
    [{}, "text", None, [{"kind": "poem", "payload": {}}], [{"kind": "bullet"}], [[]]],
)
def test_bad_file_shapes(data):
    with pytest.raises(FlightError):
        validate_proposals(data)


def test_empty_file_is_refused():
    with pytest.raises(FlightError, match="no proposals"):
        validate_proposals([])


@pytest.mark.parametrize("kind", list(GOOD))
def test_source_quote_is_optional_on_every_kind(kind):
    with_source = {**GOOD[kind], "source": "  finished a statistics course  "}
    assert validate_payload(kind, with_source)["source"] == "finished a statistics course"
    assert "source" not in validate_payload(kind, GOOD[kind])


@pytest.mark.parametrize("quote", ["x" * 300, "  " + "x" * 300 + "  "])
def test_source_may_be_300_characters_after_stripping(quote):
    assert validate_payload("bullet", {**GOOD["bullet"], "source": quote})["source"] == "x" * 300


@pytest.mark.parametrize("bad", ["", "   ", "x" * 301, 7, None])
def test_bad_source_is_refused(bad):
    with pytest.raises(FlightError, match=r"^source (must be text|needs 1 to 300 characters)"):
        validate_payload("bullet", {**GOOD["bullet"], "source": bad})


def test_recommendation_hours_are_optional():
    good = GOOD["recommendation"]
    assert validate_payload("recommendation", {**good, "hours": 6})["hours"] == 6
    assert validate_payload("recommendation", {**good, "hours": 0.25})["hours"] == 0.25
    assert validate_payload("recommendation", {**good, "hours": 500})["hours"] == 500
    assert "hours" not in validate_payload("recommendation", good)


@pytest.mark.parametrize("bad", [0, 0.2, 501, True, "6", None])
def test_bad_hours_are_refused(bad):
    with pytest.raises(FlightError, match=r"^hours must be a number from 0\.25 to 500"):
        validate_payload("recommendation", {**GOOD["recommendation"], "hours": bad})


def test_hours_only_on_recommendations():
    with pytest.raises(FlightError, match="unknown field"):
        validate_payload("bullet", {**GOOD["bullet"], "hours": 2})


def test_an_older_file_without_source_or_hours_still_validates():
    data = [{"kind": k, "payload": p} for k, p in GOOD.items()]
    assert [i["payload"] for i in validate_proposals(data)] == list(GOOD.values())


BROKEN = "payload has a broken character (half of an emoji or symbol pair)."


@pytest.mark.parametrize(
    ("kind", "change"),
    [
        ("bullet", {"text": "a unique sentence \ud83d"}),
        ("bullet", {"skills": ["\udfff"]}),
        ("bullet", {"source": "a unique sentence \ud800"}),
        ("example", {"\ud800": "a unique sentence"}),
    ],
    ids=["value", "name-in-a-list", "source", "key"],
)
def test_a_lone_surrogate_is_refused_without_echoing_the_text(kind, change):
    payload = {**GOOD[kind], **change}
    with pytest.raises(FlightError) as err:
        validate_payload(kind, payload)
    assert str(err.value) == BROKEN
    with pytest.raises(FlightError) as err:
        validate_proposals([{"kind": kind, "payload": payload}])
    assert str(err.value) == f"Proposal item 1: {BROKEN}"


def test_a_payload_nested_too_deeply_is_refused():
    deep: list = []
    for _ in range(200_000):
        deep = [deep]
    with pytest.raises(FlightError) as err:
        validate_payload("bullet", {**GOOD["bullet"], "skills": deep})
    assert str(err.value) == "payload is nested too deeply."


def test_non_ascii_text_and_emoji_are_accepted():
    text = "Caf\u00e9 \u2014 25 \u00b0C \U0001f600"
    assert validate_payload("bullet", {**GOOD["bullet"], "text": text})["text"] == text
