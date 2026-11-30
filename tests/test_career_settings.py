"""Flight School settings: the optional [career] section."""

import re
import tomllib
from datetime import UTC, date, datetime
from pathlib import Path

import pytest

from aicity.career_settings import CareerSettings, parse_career
from aicity.settings import SettingsError, load_settings

EXAMPLE = Path(__file__).resolve().parents[1] / "settings.example.toml"


def test_career_is_optional():
    assert load_settings(EXAMPLE).career is None


def test_defaults():
    assert parse_career({}) == CareerSettings(ai="claude_code", local_model=None, reminder_day=1)


def test_everything_given():
    s = parse_career({"ai": "local", "local_model": "some-model:8b", "reminder_day": 3})
    assert s == CareerSettings(ai="local", local_model="some-model:8b", reminder_day=3)


def test_local_needs_a_model():
    with pytest.raises(SettingsError, match="local_model"):
        parse_career({"ai": "local"})


@pytest.mark.parametrize(
    ("table", "fragment"),
    [
        ({"ai": "cloud"}, "career.ai"),
        ({"reminder_day": 0}, "reminder_day"),
        ({"reminder_day": 29}, "reminder_day"),
        ({"reminder_day": "1"}, "reminder_day"),
        ({"local_model": ""}, "local_model"),
        ({"local_model": "x" * 81}, "local_model"),
        ({"colour": "blue"}, "colour"),
        ({"experience_start": "2020-03-10"}, r"career\.experience_start"),
        ({"experience_start": datetime(2020, 3, 10, 9, 0)}, r"career\.experience_start"),
        ({"experience_start": datetime(2020, 3, 10, tzinfo=UTC)}, r"career\.experience_start"),
        ({"experience_start": 20200310}, r"career\.experience_start"),
        ({"experience_months": 0}, r"career\.experience_months"),
        ({"experience_months": 121}, r"career\.experience_months"),
        ({"experience_months": True}, r"career\.experience_months"),
        ({"experience_months": 24.0}, r"career\.experience_months"),
        ({"experience_months": "24"}, r"career\.experience_months"),
        ({"experience_paused_months": -1}, r"career\.experience_paused_months"),
        ({"experience_paused_months": 601}, r"career\.experience_paused_months"),
        ({"experience_paused_months": False}, r"career\.experience_paused_months"),
        ({"experience_paused_months": 1.0}, r"career\.experience_paused_months"),
    ],
)
def test_refuses(table, fragment):
    with pytest.raises(SettingsError, match=fragment):
        parse_career(table)


def test_experience_defaults():
    s = parse_career({})
    assert (s.experience_start, s.experience_months, s.experience_paused_months) == (None, 24, 0)


@pytest.mark.parametrize(("months", "paused"), [(1, 0), (120, 600)])
def test_the_experience_keys_are_accepted(months, paused):
    s = parse_career(
        {
            "experience_start": date(2020, 3, 10),
            "experience_months": months,
            "experience_paused_months": paused,
        }
    )
    assert s.experience_start == date(2020, 3, 10)
    assert (s.experience_months, s.experience_paused_months) == (months, paused)


def test_a_toml_date_time_is_refused_from_the_file(tmp_path):
    f = tmp_path / "settings.toml"
    f.write_text(EXAMPLE.read_text() + "\n[career]\nexperience_start = 2020-03-10T09:00:00\n")
    with pytest.raises(SettingsError, match=r"career\.experience_start"):
        load_settings(f)


def test_the_commented_example_section_parses_once_uncommented():
    lines = EXAMPLE.read_text().split("# [career]\n", 1)[1].splitlines()
    settings = [line.removeprefix("# ") for line in lines if re.match(r"# [a-z_]+ = ", line)]
    table = tomllib.loads("\n".join(settings))
    s = parse_career(table)
    assert s.experience_start == date(2020, 1, 6)
    assert (s.experience_months, s.experience_paused_months) == (24, 0)


def test_the_start_date_never_shows_when_settings_are_printed(tmp_path):
    f = tmp_path / "settings.toml"
    f.write_text(EXAMPLE.read_text() + "\n[career]\nexperience_start = 2020-03-10\n")
    s = load_settings(f)
    assert s.career.experience_start == date(2020, 3, 10)
    for printed in (repr(s.career), str(s.career), repr(s)):
        assert "experience_start" not in printed
        assert "2020" not in printed
    assert "experience_months=24" in repr(s.career)


def test_a_career_section_loads(tmp_path):
    f = tmp_path / "settings.toml"
    f.write_text(EXAMPLE.read_text() + "\n[career]\nreminder_day = 2\n")
    assert load_settings(f).career.reminder_day == 2


@pytest.mark.parametrize(
    "model",
    [
        "some-model:120b-cloud",
        "some-model-cloud",
        "some-model:cloud",
        "Some-Model:CLOUD",
        "some-model:8B-Cloud",
        "some-model-CLOUD:latest",
        "made-up/some-model:cloud",
        "  some-model:cloud  ",
    ],
)
@pytest.mark.parametrize("ai", ["local", "claude_code"])
def test_a_cloud_model_is_refused_without_echoing_anything(model, ai):
    table = {"ai": ai, "local_model": model, "experience_start": date(2020, 3, 10)}
    with pytest.raises(SettingsError, match=r"career\.local_model") as refused:
        parse_career(table)
    message = str(refused.value)
    assert "some-model" not in message.lower() and "2020" not in message


@pytest.mark.parametrize(
    "model", ["some-model:8b", "cloud", "cloudy-model:8b", "some-cloud-model:8b", "cloud/model"]
)
def test_a_model_that_only_mentions_cloud_is_allowed(model):
    assert parse_career({"ai": "local", "local_model": model}).local_model == model
