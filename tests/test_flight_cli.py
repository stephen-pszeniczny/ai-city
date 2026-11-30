"""scripts/flight.py: the helper /flight-log uses from Claude Code (made-up text only)."""

import importlib.util
import io
import json
import time
from datetime import UTC, date, datetime
from pathlib import Path

import pytest

from aicity import config, flight_context
from aicity.db import DbKind, db_path, open_database
from aicity.flight_store import FlightStore
from aicity.tasks import TaskStore

SCRIPT = Path(__file__).resolve().parents[1] / "scripts" / "flight.py"
spec = importlib.util.spec_from_file_location("flight_cli", SCRIPT)
flight = importlib.util.module_from_spec(spec)
spec.loader.exec_module(flight)

EXAMPLE = {
    "kind": "example",
    "payload": {"competency": "2.1", "situation": "S", "action": "A", "outcome": "O"},
}
SKILL = {
    "kind": "new_skill",
    "payload": {
        "name": "Design review",
        "category": 1,
        "level": 2,
        "related": [],
        "competencies": [],
    },
}


@pytest.fixture
def personal(tmp_path, monkeypatch):
    monkeypatch.setenv(config.DATA_DIR_ENV, str(tmp_path))
    open_database(db_path(DbKind.PERSONAL), DbKind.PERSONAL).close()
    return tmp_path


def run(argv, stdin="", monkeypatch=None):
    out = io.StringIO()
    err = io.StringIO()
    code = flight.main(argv, stdin=io.StringIO(stdin), stdout=out, stderr=err)
    return code, out.getvalue(), err.getvalue()


def mark_ready(example_id):
    """The owner's own step, done on the store so these tests don't lean on the command."""
    conn = open_database(db_path(DbKind.PERSONAL), DbKind.PERSONAL)
    try:
        tasks = TaskStore(conn, stale_after_days=7)
        FlightStore(conn, tasks).set_example_status(example_id, "ready")
    finally:
        conn.close()


def stored_examples():
    conn = open_database(db_path(DbKind.PERSONAL), DbKind.PERSONAL)
    try:
        return FlightStore(conn, TaskStore(conn, stale_after_days=7)).examples()
    finally:
        conn.close()


def write(tmp_path, data, name="p.json"):
    f = tmp_path / name
    f.write_text(json.dumps(data))
    return str(f)


def test_save_draft_appends_and_draft_prints(personal):
    assert run(["save-draft", "2026-11"], "First part.")[0] == 0
    assert run(["save-draft", "2026-11"], "Second part.")[0] == 0
    code, out, _ = run(["draft", "2026-11"])
    assert code == 0 and out == "First part.\n\nSecond part.\n"
    run(["save-draft", "2026-11", "--replace"], "Only this.")
    assert run(["draft", "2026-11"])[1] == "Only this.\n"


def test_propose_pending_decide_status(personal):
    code, out, _ = run(["propose", "2026-11", write(personal, [SKILL, EXAMPLE])])
    assert code == 0 and "new_skill: 1" in out and "example: 1" in out
    code, out, _ = run(["pending", "2026-11"])
    lines = out.strip().splitlines()
    assert len(lines) == 2 and lines[0].startswith("1 new_skill")
    assert run(["decide", "1", "accept"])[0] == 0
    edited = {**EXAMPLE["payload"], "outcome": "Better"}
    assert run(["decide", "2", "edit", write(personal, edited, "e.json")])[0] == 0
    code, out, _ = run(["status", "2026-11"])
    assert "2026-11: done" in out and "Competencies ready: 0 / 34" in out
    mark_ready(1)
    assert "Competencies ready: 1 / 34" in run(["status"])[1]


def test_bad_proposals_file_saves_nothing(personal):
    bad = [EXAMPLE, {"kind": "example", "payload": {**EXAMPLE["payload"], "outcome": "x" * 301}}]
    code, _, err = run(["propose", "2026-11", write(personal, bad)])
    assert code == 2 and "item 2" in err
    assert run(["pending"])[1] == ""


def test_not_json_is_a_clear_error(personal):
    f = personal / "x.json"
    f.write_text("not json")
    code, _, err = run(["propose", "2026-11", str(f)])
    assert code == 2 and "JSON" in err


def test_decide_twice_and_unknown(personal):
    run(["propose", "2026-11", write(personal, [EXAMPLE])])
    run(["decide", "1", "reject"])
    assert run(["decide", "1", "accept"])[0] == 2
    assert run(["decide", "99", "accept"])[0] == 2


def test_no_personal_database(tmp_path, monkeypatch):
    monkeypatch.setenv(config.DATA_DIR_ENV, str(tmp_path))
    code, _, err = run(["status"])
    assert code == 2 and "Open the app once first." in err
    assert not db_path(DbKind.PERSONAL).exists()


def test_never_touches_the_sample_database(personal):
    run(["save-draft", "2026-11"], "Text.")
    sample = db_path(DbKind.SAMPLE)
    assert not sample.exists()


def test_bad_month_is_exit_2(personal):
    assert run(["draft", "November"])[0] == 2


def test_context_lists_skills_competencies_and_recommendations(personal):
    rec = {
        "kind": "recommendation",
        "payload": {
            "skill": "Design review",
            "kind": "task",
            "title": "Shadow a peer review",
            "provider": "",
            "url": None,
            "price": "",
            "free": True,
        },
    }
    run(["propose", "2026-11", write(personal, [SKILL, EXAMPLE, rec])])
    for pid in ("1", "2", "3"):
        run(["decide", pid, "accept"])
    assert "[draft] 2.1" in run(["context"])[1]  # accepted, but still a draft
    mark_ready(1)
    code, out, _ = run(["context"])
    assert code == 0
    assert "Design review (category 1, level 2)" in out
    assert "[ready] 2.1" in out and "[empty] 2.2" in out
    assert sum(out.count(m) for m in ("[ready]", "[draft]", "[empty]")) == 34
    assert "Shadow a peer review" in out


def test_resume_import_preview_confirm_and_export(personal):
    from docx import Document

    src = personal / "resume.docx"
    doc = Document()
    doc.add_heading("Experience", level=1)
    doc.add_paragraph("Designed duct layouts")
    doc.save(src)
    code, out, _ = run(["resume-import", str(src)])
    assert code == 0 and "Experience: 1 item" in out and "--confirm" in out
    assert "Experience" not in run(["context"])[1].split("RESUME")[1]  # nothing saved yet
    code, out, _ = run(["resume-import", str(src), "--confirm"])
    assert code == 0 and "v1" in out
    assert "Designed duct layouts" in run(["context"])[1]
    dest = personal / "out.docx"
    assert run(["resume-export", str(dest)])[0] == 0 and dest.exists()
    assert run(["resume-import", str(src), "--confirm"])[0] == 2  # only once


def test_resume_export_without_a_resume(personal):
    assert run(["resume-export", str(personal / "x.docx")])[0] == 2


def settings_with(personal, career: str):
    example = Path(__file__).resolve().parents[1] / "settings.example.toml"
    (personal / "settings").mkdir(exist_ok=True)
    (personal / "settings" / "settings.toml").write_text(example.read_text() + career)


NO_START = "No start date set: add experience_start under [career] in the settings file.\n"


@pytest.mark.parametrize(
    ("extra", "line"),
    [
        ("", "18 of 24 months\n"),
        ("experience_months = 36\nexperience_paused_months = 3\n", "15 of 36 months\n"),
    ],
    ids=["defaults", "target-and-pause"],
)
def test_experience_prints_months_only_never_the_date(personal, monkeypatch, extra, line):
    settings_with(personal, "\n[career]\nexperience_start = 2020-03-10\n" + extra)
    monkeypatch.setattr(flight, "_today", lambda: date(2021, 9, 10))
    assert run(["experience"]) == (0, line, "")


@pytest.fixture
def toronto_clock():
    """Put the process on Toronto time, then back, so a UTC machine tells the two apart."""
    with pytest.MonkeyPatch.context() as patch:
        patch.setenv("TZ", "America/Toronto")
        time.tzset()
        yield
    time.tzset()  # after the context has put TZ back


def test_today_is_the_macs_local_date(toronto_clock, monkeypatch):
    now = datetime(2026, 11, 10, 3, 0, tzinfo=UTC)  # still the 9th in Toronto

    class FixedNow(datetime):
        @classmethod
        def now(cls, tz=None):
            return now.astimezone(tz) if tz else now.astimezone().replace(tzinfo=None)

    monkeypatch.setattr(flight, "datetime", FixedNow)
    assert flight._today() == date(2026, 11, 9)


@pytest.mark.parametrize("career", ["", "\n[career]\n"], ids=["no-section", "no-date"])
def test_experience_without_a_start_date(personal, career):
    settings_with(personal, career)
    assert run(["experience"]) == (0, NO_START, "")


def test_experience_with_a_refused_date_names_the_key_and_not_the_value(personal):
    settings_with(personal, '\n[career]\nexperience_start = "2020-03-10"\n')
    code, out, err = run(["experience"])
    assert (code, out) == (2, "")
    assert err == (
        "career.experience_start must be a date like 2020-01-06, without quotes or a time.\n"
    )


def test_experience_when_the_settings_cant_be_opened(personal):
    (personal / "settings" / "settings.toml").mkdir(parents=True)
    assert run(["experience"]) == (2, "", "The settings file couldn't be read.\n")


def test_analyse_with_the_local_model(personal, monkeypatch):
    settings_with(personal, '\n[career]\nai = "local"\nlocal_model = "some-model:8b"\n')
    run(["save-draft", "2026-11"], "Did a load review.")
    calls = []

    def fake(draft, context, model, client):
        calls.append((draft, model, "COMPETENCIES" in context))
        return [EXAMPLE]

    monkeypatch.setattr(flight_context, "analyse_local", fake)
    code, out, _ = run(["analyse", "2026-11"])
    assert code == 0 and "example: 1" in out
    assert calls == [("Did a load review.", "some-model:8b", True)]
    assert len(run(["pending", "2026-11"])[1].splitlines()) == 1


def test_analyse_needs_local_mode(personal):
    settings_with(personal, '\n[career]\nai = "claude_code"\n')
    code, _, err = run(["analyse", "2026-11"])
    assert code == 2 and "local" in err


def test_context_never_shows_contact_details(personal):
    from docx import Document

    src = personal / "r.docx"
    doc = Document()
    doc.add_heading("Made-up Person", 0)
    doc.add_paragraph("made-up@example.com")
    doc.add_heading("Experience", 1)
    doc.add_paragraph("Checked calculations")
    doc.save(src)
    run(["resume-import", str(src), "--confirm"])
    out = run(["context"])[1]
    assert "made-up@example.com" not in out and "Checked calculations" in out


def test_resume_import_preview_hides_the_name(personal):
    from docx import Document

    src = personal / "r.docx"
    doc = Document()
    doc.add_heading("Made-up Person", 0)
    doc.add_paragraph("made-up@example.com")
    doc.add_heading("Experience", 1)
    doc.add_paragraph("Checked calculations")
    doc.save(src)
    out = run(["resume-import", str(src)])[1]
    assert "Made-up Person" not in out and "Header (name and contact details): 1 item" in out


def accept_example(tmp_path, month="2026-11", **payload):
    """Propose one made-up example and accept it (it's saved as a draft)."""
    item = {"kind": "example", "payload": {**EXAMPLE["payload"], **payload}}
    assert run(["propose", month, write(tmp_path, [item])])[0] == 0
    pid = run(["pending", month])[1].split()[0]
    assert run(["decide", pid, "accept"])[0] == 0


def test_examples_list_mark_ready_and_edit(personal):
    accept_example(personal)
    code, out, _ = run(["examples"])
    assert code == 0
    ex_id = out.split()[0]
    assert out == f"{ex_id} 2.1 draft 2026-11 S 1/300 A 1/1650 O 1/300\n"
    assert run(["example-status", ex_id, "ready"]) == (0, f"Example {ex_id}: ready.\n", "")
    f = write(personal, {"situation": "S2", "action": "I did", "outcome": "O2"}, "e.json")
    assert run(["example-edit", ex_id, f]) == (0, f"Example {ex_id}: edited.\n", "")
    assert run(["examples"])[1] == f"{ex_id} 2.1 ready 2026-11 S 2/300 A 5/1650 O 2/300\n"
    assert run(["example-status", ex_id, "draft"]) == (0, f"Example {ex_id}: draft.\n", "")
    assert run(["examples"])[1] == f"{ex_id} 2.1 draft 2026-11 S 2/300 A 5/1650 O 2/300\n"


def test_examples_show_a_dash_without_a_month(personal):
    accept_example(personal)
    conn = open_database(db_path(DbKind.PERSONAL), DbKind.PERSONAL)
    try:
        conn.execute("UPDATE fs_examples SET month = NULL")
        conn.commit()
    finally:
        conn.close()
    assert run(["examples"])[1] == "1 2.1 draft - S 1/300 A 1/1650 O 1/300\n"


def test_examples_never_print_the_text(personal):
    accept_example(
        personal,
        situation="A made-up situation phrase",
        action="I wrote a unique sentence",
        outcome="A made-up outcome phrase",
    )
    code, out, err = run(["examples"])
    assert code == 0 and out == "1 2.1 draft 2026-11 S 26/300 A 25/1650 O 24/300\n"
    assert err == ""


def test_context_marks_draft_competencies(personal):
    accept_example(personal, competency="2.2")
    out = run(["context"])[1]
    assert "[draft] 2.2 " in out and "[empty] 2.1 " in out


def test_context_ready_wins_over_a_second_draft(personal):
    accept_example(personal)
    mark_ready(1)
    accept_example(personal, month="2026-12")  # a second one for 2.1, still a draft
    assert [line.split()[2] for line in run(["examples"])[1].splitlines()] == ["ready", "draft"]
    out = run(["context"])[1]
    assert "[ready] 2.1 " in out and "[draft] 2.1 " not in out


def test_example_show_prints_only_that_example(personal):
    accept_example(
        personal,
        situation="A made-up first situation",
        action="I did a made-up first thing",
        outcome="A made-up first outcome",
    )
    accept_example(
        personal,
        competency="2.2",
        month="2026-12",
        situation="A made-up second situation",
        action="I checked a made-up part.\n\nThen I wrote it up.",
        outcome="A made-up second outcome",
    )
    before = stored_examples()
    assert run(["example-show", "2"]) == (
        0,
        (
            "2 2.2 draft 2026-12\n"
            "Situation:\n"
            "  A made-up second situation\n"
            "Action:\n"
            "  I checked a made-up part.\n"
            "  \n"
            "  Then I wrote it up.\n"
            "Outcome:\n"
            "  A made-up second outcome\n"
        ),
        "",
    )
    assert stored_examples() == before


def test_example_show_has_the_status_and_a_dash_without_a_month(personal):
    accept_example(personal)
    mark_ready(1)
    conn = open_database(db_path(DbKind.PERSONAL), DbKind.PERSONAL)
    try:
        conn.execute("UPDATE fs_examples SET month = NULL")
        conn.commit()
    finally:
        conn.close()
    assert run(["example-show", "1"])[1] == (
        "1 2.1 ready -\nSituation:\n  S\nAction:\n  A\nOutcome:\n  O\n"
    )


@pytest.mark.parametrize("line_break", ["\n", "\r\n"])
def test_example_show_saved_text_cant_pose_as_a_header_or_label(personal, line_break):
    accept_example(personal, action=line_break.join(["I did", "9 3.1 ready 2026-01", "Outcome:"]))
    assert run(["example-show", "1"])[1] == (
        "1 2.1 draft 2026-11\n"
        "Situation:\n  S\n"
        "Action:\n  I did\n  9 3.1 ready 2026-01\n  Outcome:\n"
        "Outcome:\n  O\n"
    )


@pytest.mark.parametrize(
    "char,shown",
    [
        ("\r", "\\r"),
        ("\x0b", "\\x0b"),
        ("\x0c", "\\x0c"),
        ("\x1c", "\\x1c"),
        ("\x85", "\\x85"),
        ("\u2028", "\\u2028"),
        ("\u2029", "\\u2029"),
    ],
)
def test_example_show_shows_other_line_separators_as_codes(personal, char, shown):
    accept_example(personal, action=f"I did{char}Outcome:")
    assert f"Action:\n  I did{shown}Outcome:\nOutcome:\n  O\n" in run(["example-show", "1"])[1]


@pytest.mark.parametrize(
    "char,shown",
    [
        ("\x1b", "\\x1b"),  # starts a terminal escape sequence
        ("\x08", "\\x08"),  # backspace
        ("\x9b", "\\x9b"),  # one-character escape sequence start
        ("\u202e", "\\u202e"),  # reverses the reading order
        ("\U000e0041", "\\U000e0041"),  # an invisible "tag" letter
    ],
)
def test_example_show_spells_out_hidden_characters(personal, char, shown):
    accept_example(personal, action=f"I did{char}[2J this")
    out = run(["example-show", "1"])[1]
    assert f"Action:\n  I did{shown}[2J this\nOutcome:\n" in out
    assert char not in out


def test_example_show_keeps_ordinary_text_as_saved(personal):
    text = "Caf\xe9\tcost $40 \u2014 done \U0001f527 \\n"
    accept_example(personal, action=text)
    assert f"Action:\n  {text}\nOutcome:\n" in run(["example-show", "1"])[1]


def test_example_show_spells_out_both_joiners(personal):
    accept_example(personal, action="I did\u200d this\u200c too")
    assert "Action:\n  I did\\u200d this\\u200c too\nOutcome:\n" in run(["example-show", "1"])[1]


HIDDEN = [
    ("\u202e", "\\u202e"),
    ("\u200b", "\\u200b"),
    ("\u200d", "\\u200d"),
    ("\u2028", "\\u2028"),
]


@pytest.mark.parametrize(("char", "shown"), HIDDEN)
def test_draft_spells_out_hidden_characters_and_keeps_its_lines(personal, char, shown):
    notes = f"First{char}line\n\nSecond\tline"
    run(["save-draft", "2026-11"], notes)
    assert run(["draft", "2026-11"]) == (0, f"First{shown}line\n\nSecond\tline\n", "")
    conn = open_database(db_path(DbKind.PERSONAL), DbKind.PERSONAL)
    try:  # only the printing changes: the saved write-up keeps its characters
        assert FlightStore(conn, TaskStore(conn, stale_after_days=7)).draft("2026-11") == notes
    finally:
        conn.close()


@pytest.mark.parametrize(("char", "shown"), HIDDEN)
def test_pending_and_context_spell_out_hidden_characters(personal, char, shown):
    title = f"Shadow{char}a review \U0001f527 caf\xe9"
    safe = f"Shadow{shown}a review \U0001f527 caf\xe9"
    rec = {
        "kind": "recommendation",
        "payload": {
            "skill": "Design review",
            "kind": "task",
            "title": title,
            "provider": f"Made{char}up",
            "url": None,
            "price": "",
            "free": True,
        },
    }
    run(["propose", "2026-11", write(personal, [SKILL, rec])])
    out = run(["pending", "2026-11"])[1]
    assert f'"title": "{safe}"' in out and f'"provider": "Made{shown}up"' in out
    assert char not in out and len(out.split("\n")) == 3  # one line each
    run(["decide", "1", "accept"])
    run(["decide", "2", "accept"])
    out = run(["context"])[1]
    assert f"- Design review: {safe}\n" in out and char not in out
    conn = open_database(db_path(DbKind.PERSONAL), DbKind.PERSONAL)
    try:
        [saved] = FlightStore(conn, TaskStore(conn, stale_after_days=7)).recommendations()
        assert saved["title"] == title
    finally:
        conn.close()


@pytest.mark.parametrize(("char", "shown"), HIDDEN)
def test_context_spells_out_hidden_characters_in_a_resume_item(personal, char, shown):
    rec = {
        "kind": "resume_change",
        "payload": {
            "section": "Experience",
            "action": "add",
            "item": None,
            "text": f"Checked{char}sums",
        },
    }
    from docx import Document

    src = personal / "r.docx"
    doc = Document()
    doc.add_heading("Made-up Person", 0)
    doc.add_heading("Experience", 1)
    doc.add_paragraph("Checked calculations")
    doc.save(src)
    run(["resume-import", str(src), "--confirm"])
    run(["propose", "2026-11", write(personal, [rec])])
    run(["decide", "1", "accept"])
    out = run(["context"])[1]
    assert f": Checked{shown}sums" in out and char not in out


def test_resume_import_preview_spells_out_hidden_characters_in_titles(personal):
    from docx import Document

    src = personal / "r.docx"
    doc = Document()
    doc.add_heading("Made-up Person", 0)
    doc.add_heading("Exper\u202eience", 1)
    doc.add_paragraph("Checked calculations")
    doc.save(src)
    out = run(["resume-import", str(src)])[1]
    assert "Exper\\u202eience: 1 item" in out and "\u202e" not in out


def test_an_error_message_spells_out_hidden_characters(personal):
    bad = {"kind": "bullet", "payload": {"x\u202e\ny": 1}}
    code, _, err = run(["propose", "2026-11", write(personal, [bad])])
    assert code == 2 and "x\\u202e\\ny" in err
    assert "\u202e" not in err and err.count("\n") == 1


def test_example_show_exits_2_on_an_unknown_id(personal):
    accept_example(personal)
    assert run(["example-show", "999"]) == (2, "", "No example with that id.\n")


@pytest.mark.parametrize("command", ["example-status", "example-edit"])
def test_example_commands_exit_2_on_an_unknown_id(personal, command):
    good = {"situation": "S", "action": "A", "outcome": "O"}
    last = "ready" if command == "example-status" else write(personal, good, "e.json")
    assert run([command, "999", last]) == (2, "", "No example with that id.\n")


WRONG_KEYS = "The file needs exactly situation, action and outcome."
BROKEN = "That file has a broken character (half of an emoji or symbol pair)."
PARTS = {"situation": "S", "action": "A", "outcome": "O"}


@pytest.mark.parametrize(
    ("content", "message"),
    [
        (None, "That file couldn't be read."),
        ("not json, a unique sentence", "That file isn't valid JSON."),
        (json.dumps(["a unique sentence"]), WRONG_KEYS),
        (json.dumps("a unique sentence"), WRONG_KEYS),
        (json.dumps({"situation": "S", "action": "a unique sentence"}), WRONG_KEYS),
        (json.dumps({**PARTS, "a unique sentence": "x"}), WRONG_KEYS),
        (json.dumps({**PARTS, "action": ["a unique sentence"]}), "action must be text."),
        (json.dumps({**PARTS, "action": "a unique sentence \ud800"}), BROKEN),
    ],
    ids=[
        "missing-file",
        "invalid-json",
        "list",
        "string",
        "missing-key",
        "extra-key",
        "non-string-value",
        "lone-surrogate",
    ],
)
def test_a_bad_example_edit_file_changes_nothing(personal, content, message):
    accept_example(personal)
    before = stored_examples()
    f = personal / "e.json"
    if content is not None:
        f.write_text(content)
    assert run(["example-edit", "1", str(f)]) == (2, "", f"{message}\n")
    assert stored_examples() == before


@pytest.mark.parametrize("opener", ["[", '{"a":'])
def test_deeply_nested_json_is_not_a_traceback(personal, opener):
    f = personal / "deep.json"
    f.write_text(opener * 200_000)
    assert run(["propose", "2026-11", str(f)]) == (2, "", "That file isn't valid JSON.\n")
    assert run(["pending"])[1] == ""


@pytest.mark.parametrize(
    "item",
    [
        {"kind": "example", "payload": {**PARTS, "competency": "2.1", "action": "\ud800"}},
        {"kind": "bullet", "payload": {"text": "T", "skills": ["\udfff"], "competencies": []}},
        {"kind": "example", "payload": {**PARTS, "competency": "2.1", "\ud800": "x"}},
    ],
    ids=["value", "name-in-a-list", "key"],
)
def test_propose_refuses_a_lone_surrogate(personal, item):
    result = run(["propose", "2026-11", write(personal, [item])])
    assert result == (2, "", f"{BROKEN}\n")
    assert run(["pending"])[1] == ""


def test_an_edit_decision_refuses_a_lone_surrogate(personal):
    run(["propose", "2026-11", write(personal, [EXAMPLE])])
    before = run(["pending"])[1]
    bad = {**EXAMPLE["payload"], "outcome": "\ud800"}
    result = run(["decide", "1", "edit", write(personal, bad, "e.json")])
    assert result == (2, "", f"{BROKEN}\n")
    assert run(["pending"])[1] == before and stored_examples() == []


def test_a_whole_emoji_is_still_accepted(personal):
    accept_example(personal)
    f = write(personal, {**PARTS, "action": "Done \U0001f600"}, "e.json")
    assert "\\ud83d\\ude00" in Path(f).read_text()  # written as an escaped pair
    assert run(["example-edit", "1", f])[0] == 0
    assert stored_examples()[0]["action"] == "Done \U0001f600"


def test_example_edit_over_the_limit_does_not_echo_the_text(personal):
    accept_example(personal)
    before = run(["examples"])[1]
    long = "a unique sentence " * 100
    data = {"situation": "S", "action": long, "outcome": "O"}
    result = run(["example-edit", "1", write(personal, data, "e.json")])
    assert result == (2, "", "action needs 1 to 1650 characters.\n")
    assert run(["examples"])[1] == before


def test_the_local_model_client_ignores_proxy_settings(personal, monkeypatch):
    settings_with(personal, '\n[career]\nai = "local"\nlocal_model = "some-model:8b"\n')
    run(["save-draft", "2026-11"], "Did a load review.")
    built = []
    real = flight_context.httpx.Client

    def client(*args, **kwargs):
        built.append(kwargs)
        return real(*args, **kwargs)

    monkeypatch.setattr(flight_context.httpx, "Client", client)
    monkeypatch.setattr(flight_context, "analyse_local", lambda *a: [EXAMPLE])
    assert run(["analyse", "2026-11"])[0] == 0
    assert built == [{"trust_env": False}]


@pytest.mark.parametrize(
    "argv",
    [
        ["save-draft", "2026-11", "--rep"],
        ["save-draft", "--r", "2026-11"],
        ["resume-import", "r.docx", "--c"],
        ["resume-import", "--conf", "r.docx"],
    ],
)
def test_shortened_options_are_refused(argv, capsys):
    # The approval rules look for --replace and --confirm spelled out.
    with pytest.raises(SystemExit) as stopped:
        flight._parser().parse_args(argv)
    assert stopped.value.code == 2
    assert "unrecognized arguments" in capsys.readouterr().err
