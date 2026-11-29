"""The project's Claude Code settings: commands that change or export Flight School data ask first.

fnmatch approximates Claude Code's `*` matching; whether the prompt really appears is checked
by the owner in Claude Code (/permissions).
"""

import json
from fnmatch import fnmatchcase
from pathlib import Path

import pytest

SETTINGS = Path(__file__).resolve().parent.parent / ".claude" / "settings.json"
RUN = ".venv/bin/python scripts/flight.py"


def load() -> dict:
    return json.loads(SETTINGS.read_text(encoding="utf-8"))


def asks(command: str) -> bool:
    rules = load()["permissions"]["ask"]
    return any(
        rule.startswith("Bash(") and fnmatchcase(command, rule[len("Bash(") : -1]) for rule in rules
    )


@pytest.mark.parametrize(
    "command",
    [
        f"{RUN} decide 3 accept",
        f"{RUN} decide 3 reject",
        f"{RUN} decide 3 edit /tmp/p.json",
        f"{RUN} example-status 1 ready",
        f"{RUN} example-edit 1 /tmp/e.json",
        f"{RUN} resume-export /tmp/resume.docx",
        f"{RUN} resume-import /tmp/resume.docx --confirm",
        f"{RUN} resume-import --confirm /tmp/resume.docx",
        f"{RUN} save-draft 2026-11 --replace < /tmp/notes.txt",
        f"{RUN} save-draft --replace 2026-11",
        "python3 /somewhere/repo/scripts/flight.py decide 3 accept",
        '.venv/bin/python "/some where/repo/scripts/flight.py" decide 3 accept',
        ".venv/bin/python scripts/flight.py  decide 3 accept",
        ".venv/bin/python scripts/flight.py 'example-status' 1 ready",
        '.venv/bin/python "/some where/scripts/flight.py" resume-import r.docx --confirm',
        '.venv/bin/python "/some where/scripts/flight.py" save-draft 2026-11 --replace',
    ],
)
def test_changing_commands_ask(command):
    assert asks(command)


@pytest.mark.parametrize(
    "command",
    [
        f"{RUN} context",
        f"{RUN} pending 2026-11",
        f"{RUN} examples",
        f"{RUN} example-show 1",
        f"{RUN} draft 2026-11",
        f"{RUN} save-draft 2026-11 < /tmp/notes.txt",
        f"{RUN} propose 2026-11 /tmp/p.json",
        f"{RUN} resume-import /tmp/resume.docx",
    ],
)
def test_reading_and_proposing_stay_as_they_were(command):
    assert not asks(command)


def test_the_hooks_are_still_there_and_nothing_is_allowed():
    settings = load()
    commands = [h["command"] for group in settings["hooks"]["PreToolUse"] for h in group["hooks"]]
    assert any("protect-data.py" in c for c in commands)
    assert "format-file.py" in settings["hooks"]["PostToolUse"][0]["hooks"][0]["command"]
    assert set(settings) == {"permissions", "hooks"}
    assert set(settings["permissions"]) == {"ask"}
