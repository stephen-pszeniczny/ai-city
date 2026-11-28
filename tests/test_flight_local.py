"""Flight School's local-model path (Ollama on this Mac). A fake Ollama answers; no real model."""

import json

import httpx
import pytest

from aicity.flight_local import OLLAMA_URL, RULES, analyse_local
from aicity.flight_proposals import FlightError

GOOD = [
    {
        "kind": "example",
        "payload": {"competency": "2.1", "situation": "S", "action": "A", "outcome": "O"},
    }
]


def client_answering(content=None, *, status=200, raise_exc=None, seen=None):
    def handler(request: httpx.Request) -> httpx.Response:
        if seen is not None:
            seen.append(request)
        if raise_exc is not None:
            raise raise_exc(request)
        return httpx.Response(status, json={"message": {"role": "assistant", "content": content}})

    return httpx.Client(transport=httpx.MockTransport(handler))


def test_a_good_answer_becomes_validated_proposals():
    seen = []
    items = analyse_local(
        "Did things.", "CONTEXT", "some-model:8b", client_answering(json.dumps(GOOD), seen=seen)
    )
    assert items == GOOD
    [req] = seen
    assert req.url.host == "127.0.0.1" and str(req.url) == OLLAMA_URL
    body = json.loads(req.content)
    assert body["model"] == "some-model:8b" and body["stream"] is False
    assert "Did things." in json.dumps(body) and "CONTEXT" in json.dumps(body)
    assert "Only what" in body["messages"][0]["content"]  # the rules go in the system prompt


def test_rules_ask_for_source_and_hours():
    rules = " ".join(RULES.split())
    assert (
        'Every payload may include "source": the exact words from the notes it came from, '
        "at most 300 characters. Copy them exactly; never invent a quote. "
        "Pick words with no names or identifiers; if none fit, leave source out. "
        "Never alter a quote to make it fit."
    ) in rules
    assert 'A recommendation may include "hours": a number from 0.25 to 500.' in rules
    assert (
        "Leave source or hours out entirely when there is none; never send them as null or empty."
    ) in rules


def test_an_object_wrapping_the_list_is_accepted():
    answer = json.dumps({"proposals": GOOD})
    assert analyse_local("x", "", "m", client_answering(answer)) == GOOD


@pytest.mark.parametrize(
    "content", ["not json", json.dumps([{"kind": "poem", "payload": {}}]), json.dumps({"other": 1})]
)
def test_an_unusable_answer_saves_nothing(content):
    with pytest.raises(FlightError, match="couldn't be used. Nothing was saved."):
        analyse_local("x", "", "m", client_answering(content))


UNUSABLE = "The local model's answer couldn't be used. Nothing was saved."


def bullet_answer(text, *, ensure_ascii=True):
    payload = {"text": text, "skills": [], "competencies": []}
    return json.dumps([{"kind": "bullet", "payload": payload}], ensure_ascii=ensure_ascii)


@pytest.mark.parametrize(
    "content",
    [
        "[" * 200_000,
        '{"a":' * 200_000,
        bullet_answer("a unique sentence \ud83d"),
    ],
    ids=["deep-list", "deep-object", "lone-surrogate"],
)
def test_deep_nesting_or_a_lone_surrogate_is_unusable(content):
    with pytest.raises(FlightError) as err:
        analyse_local("x", "", "m", client_answering(content))
    assert str(err.value) == UNUSABLE


@pytest.mark.parametrize("ensure_ascii", [True, False], ids=["escaped-pair", "raw"])
def test_emoji_and_non_ascii_text_are_accepted(ensure_ascii):
    text = "Caf\u00e9 \u2014 done \U0001f600"
    content = bullet_answer(text, ensure_ascii=ensure_ascii)
    assert ("\\ud83d\\ude00" in content) is ensure_ascii
    [item] = analyse_local("x", "", "m", client_answering(content))
    assert item["payload"]["text"] == text


def test_ollama_not_running():
    def refuse(request):
        return httpx.ConnectError("refused", request=request)

    with pytest.raises(FlightError, match="Start Ollama first."):
        analyse_local("x", "", "m", client_answering(raise_exc=refuse))


def test_ollama_error_status():
    with pytest.raises(FlightError, match="Ollama"):
        analyse_local("x", "", "m", client_answering("[]", status=404))


def test_empty_draft_is_refused():
    with pytest.raises(FlightError, match="draft"):
        analyse_local("   ", "", "m", client_answering(json.dumps(GOOD)))
