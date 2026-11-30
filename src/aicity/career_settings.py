"""Flight School settings: the optional [career] section.

ai picks who analyses the monthly log: "claude_code" (default: Opus, run by the owner
inside Claude Code on his plan) or "local" (a model in Ollama on this Mac, which then
needs local_model; a model Ollama marks as cloud is refused, because Ollama would send
the notes off this Mac). reminder_day is the day of the month the "log last month" to-do
appears (1 to 28).

Three optional keys drive the experience tracker (experience.py): experience_start (a
date, private), experience_months (the target, 1 to 120, default 24) and
experience_paused_months (whole months of gaps to take out, 0 to 600, default 0).
"""

from dataclasses import dataclass, field
from datetime import date

from aicity.experience import DEFAULT_TARGET
from aicity.settings import SettingsError, _only_keys

AI_MODES = ("claude_code", "local")
_MODEL_MAX = 80


@dataclass(frozen=True)
class CareerSettings:
    ai: str
    local_model: str | None
    reminder_day: int
    experience_start: date | None = field(default=None, repr=False)  # private
    experience_months: int = DEFAULT_TARGET
    experience_paused_months: int = 0


def parse_career(t) -> CareerSettings:
    if not isinstance(t, dict):
        raise SettingsError("[career] must be a table.")
    _only_keys(
        t,
        "[career]",
        {
            "ai",
            "local_model",
            "reminder_day",
            "experience_start",
            "experience_months",
            "experience_paused_months",
        },
    )
    ai = t.get("ai", "claude_code")
    if ai not in AI_MODES:
        raise SettingsError(f"career.ai must be one of: {', '.join(AI_MODES)}.")
    model = t.get("local_model")
    if model is not None and (
        not isinstance(model, str) or not 1 <= len(model.strip()) <= _MODEL_MAX
    ):
        raise SettingsError(f"career.local_model must be text of 1 to {_MODEL_MAX} characters.")
    if model is not None and _is_cloud(model):
        raise SettingsError("career.local_model must run on this Mac: cloud models aren't allowed.")
    if ai == "local" and model is None:
        raise SettingsError('career.local_model is needed when career.ai = "local".')
    day = t.get("reminder_day", 1)
    if type(day) is not int or not 1 <= day <= 28:
        raise SettingsError("career.reminder_day must be a whole number from 1 to 28.")
    # Exact type: a TOML date-time is a subclass of date. The message never quotes the value.
    start = t.get("experience_start")
    if start is not None and type(start) is not date:
        raise SettingsError(
            "career.experience_start must be a date like 2020-01-06, without quotes or a time."
        )
    return CareerSettings(
        ai=ai,
        local_model=model.strip() if model else None,
        reminder_day=day,
        experience_start=start,
        experience_months=_whole(t, "experience_months", DEFAULT_TARGET, 1, 120),
        experience_paused_months=_whole(t, "experience_paused_months", 0, 0, 600),
    )


def _is_cloud(model: str) -> bool:
    """Whether the name marks an Ollama cloud model: a name or tag ending "-cloud", or the
    tag "cloud". Goes by the name only."""
    name, _, tag = model.strip().lower().rsplit("/", 1)[-1].partition(":")
    return name.endswith("-cloud") or tag == "cloud" or tag.endswith("-cloud")


def _whole(t: dict, key: str, default: int, low: int, high: int) -> int:
    value = t.get(key, default)
    if type(value) is not int or not low <= value <= high:  # exact type: True is an int
        raise SettingsError(f"career.{key} must be a whole number from {low} to {high}.")
    return value
