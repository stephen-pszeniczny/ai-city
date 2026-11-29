"""Reads and checks the settings file in the private data folder.

The file is plain TOML (see settings.example.toml in the repo). Every value
is checked when it's loaded, so a typo shows up as a clear message at start
instead of a strange bug later.

Error messages name the setting that's wrong but never repeat its value,
because values can be personal (an income goal, a home location).
"""

import re
import tomllib
from dataclasses import dataclass, field
from datetime import time
from decimal import Decimal, InvalidOperation
from pathlib import Path
from typing import TYPE_CHECKING
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

from aicity import config

if TYPE_CHECKING:
    from aicity.career_settings import CareerSettings
    from aicity.jobs_settings import JobsSettings

# Generic building IDs used by the code. Display names come from settings.
BUILDING_IDS = (
    "planner",
    "finance",
    "jobs",
    "career",
    "mail",
    "relationships",
    "projects",
    "gym",
    "library",
)

# Days of the week as written in settings; the index is date.weekday() (Monday = 0).
DAY_CODES = ("mon", "tue", "wed", "thu", "fri", "sat", "sun")
# Kinds of fixed block the Daily plan's settings may list.
PLAN_RULE_KINDS = ("work", "commute", "gym", "other")
# Kinds a usual event (a one-tap chip at the Sunday check-in) may be.
USUAL_EVENT_KINDS = ("event", "side_work", "build", "other")
PLAN_TITLE_MAX = 100

SETTINGS_SUBDIR = "settings"
SETTINGS_FILENAME = "settings.toml"


class SettingsError(Exception):
    """The settings file is missing or has a problem. The message says where."""


@dataclass(frozen=True)
class Location:
    name: str
    latitude: float
    longitude: float
    timezone: str


@dataclass(frozen=True)
class Goals:
    monthly_income_cents: int
    currency: str


@dataclass(frozen=True)
class TaskDefaults:
    stale_after_days: int
    reminder_time: time


@dataclass(frozen=True)
class IncomeSettings:
    tax_set_aside_percent: Decimal
    tax_set_aside_is_placeholder: bool
    # Day of the month the chequing statement is due (badge and reminder from then).
    statement_due_day: int = 8


@dataclass(frozen=True)
class PaySchedule:
    """When one side-work platform pays: weekly periods, release and arrival windows.

    week_starts uses date.weekday() numbering (Monday = 0). The two pairs are
    (earliest, latest) day counts. A company can also be just a name, with no timing
    yet (all three None): it's offered in the dropdowns and counted as its own income
    source, but has no pay weeks, arrival windows or "overdue".
    """

    id: str
    name: str
    week_starts: int | None
    release_after: tuple[int, int] | None
    arrive_after: tuple[int, int] | None
    # Text found in a statement deposit's description from this platform (optional).
    deposit_match: str | None = None

    @property
    def timed(self) -> bool:
        """It has pay timing (weekly periods and windows), not just a name."""
        return (
            self.week_starts is not None
            and self.release_after is not None
            and self.arrive_after is not None
        )


@dataclass(frozen=True)
class MainJob:
    """The main job's pay, as recognised in a statement: name shown, text to look for."""

    name: str
    deposit_match: str


@dataclass(frozen=True)
class BlockRule:
    """One fixed block of the Daily plan, repeated every week on its days.

    days are date.weekday() numbers (Monday = 0), sorted and unique.
    """

    title: str
    kind: str
    days: tuple[int, ...]
    start: time
    end: time


@dataclass(frozen=True)
class UsualEvent:
    """A one-tap chip at the Sunday check-in. day is a weekday number, or None to pick one."""

    title: str
    kind: str
    day: int | None
    start: time
    end: time


@dataclass(frozen=True)
class PlanSettings:
    blocks: tuple[BlockRule, ...]
    # The Sunday check-in: available from checkin_opens, one reminder at checkin_reminder.
    checkin_opens: time = time(12)
    checkin_reminder: time = time(16)
    usual_events: tuple[UsualEvent, ...] = ()


@dataclass(frozen=True)
class Routine:
    """A repeating prep checklist (e.g. "Evening prep"), ticked off each day it runs.

    days are date.weekday() numbers (Monday = 0), sorted and unique.
    """

    id: str
    title: str
    days: tuple[int, ...]
    shows_from: time
    remind_at: time | None
    items: tuple[str, ...]


@dataclass(frozen=True)
class Settings:
    buildings: dict[str, str]
    location: Location
    goals: Goals
    tasks: TaskDefaults
    income: IncomeSettings
    pay_schedules: dict[str, PaySchedule] = field(default_factory=dict)
    main_job: MainJob | None = None
    # Mission Control's Daily plan (optional: None when the file has no [plan]).
    plan: PlanSettings | None = None
    # Routines (optional): checklists shown in the Daily plan's Today list.
    routines: tuple[Routine, ...] = ()
    # Opportunity Office ([jobs]); see jobs_settings.py.
    jobs: "JobsSettings | None" = None
    # Flight School ([career]); see career_settings.py.
    career: "CareerSettings | None" = None


def settings_path() -> Path:
    """Where the real settings file lives: <data folder>/settings/settings.toml."""
    return config.data_dir() / SETTINGS_SUBDIR / SETTINGS_FILENAME


def load_settings(path: Path | None = None) -> Settings:
    """Read and check the settings file. Raises SettingsError on any problem."""
    path = path or settings_path()
    try:
        text = path.read_text(encoding="utf-8")
    except FileNotFoundError:
        raise SettingsError(
            f"Settings file not found at {path}. Run scripts/init_data_dir.py to create it."
        ) from None
    except UnicodeDecodeError:  # its own message would quote a byte of the file
        raise SettingsError("Settings file isn't valid UTF-8 text.") from None

    try:
        data = tomllib.loads(text)
    except tomllib.TOMLDecodeError as exc:
        # The parser's message gives line and column; it doesn't quote values.
        raise SettingsError(f"Settings file isn't valid TOML: {exc}") from None
    except ValueError:  # e.g. a number too long to convert; after its subclass above
        raise SettingsError("Settings file has a value that can't be read.") from None
    except RecursionError:
        raise SettingsError("Settings file is nested too deeply to read.") from None

    return parse_settings(data)


def parse_settings(data: dict) -> Settings:
    """Check already-parsed settings data and turn it into a Settings object."""
    _only_keys(
        data,
        "settings file",
        {
            "buildings",
            "location",
            "goals",
            "tasks",
            "income",
            "pay_schedules",
            "main_job",
            "plan",
            "routines",
            "jobs",
            "career",
        },
    )
    # Imported here: jobs_settings reuses this module's helpers.
    from aicity.career_settings import parse_career
    from aicity.jobs_settings import parse_jobs

    return Settings(
        buildings=_buildings(_table(data, "buildings")),
        location=_location(_table(data, "location")),
        goals=_goals(_table(data, "goals")),
        tasks=_tasks(_table(data, "tasks")),
        income=_income(_table(data, "income")),
        pay_schedules=_pay_schedules(data.get("pay_schedules", {})),
        main_job=_main_job(data["main_job"]) if "main_job" in data else None,
        plan=_plan(data["plan"]) if "plan" in data else None,
        routines=_routines(data.get("routines", [])),
        jobs=parse_jobs(data["jobs"]) if "jobs" in data else None,
        career=parse_career(data["career"]) if "career" in data else None,
    )


# --- Sections --------------------------------------------------------------


def _buildings(t: dict) -> dict[str, str]:
    _exact_keys(t, "buildings", set(BUILDING_IDS))
    return {bid: _text(t, "buildings", bid) for bid in BUILDING_IDS}


def _location(t: dict) -> Location:
    _exact_keys(t, "location", {"name", "latitude", "longitude", "timezone"})
    tz = _text(t, "location", "timezone")
    try:
        ZoneInfo(tz)
    except (ZoneInfoNotFoundError, ValueError):
        raise SettingsError("location.timezone isn't a known time zone name.") from None
    return Location(
        name=_text(t, "location", "name"),
        latitude=_number(t, "location", "latitude", -90, 90),
        longitude=_number(t, "location", "longitude", -180, 180),
        timezone=tz,
    )


def _goals(t: dict) -> Goals:
    _exact_keys(t, "goals", {"monthly_income", "currency"})
    currency = _text(t, "goals", "currency")
    if not re.fullmatch(r"[A-Z]{3}", currency):
        raise SettingsError("goals.currency must be a 3-letter code like CAD or USD.")
    return Goals(
        monthly_income_cents=_money_cents(t, "goals", "monthly_income"),
        currency=currency,
    )


def _tasks(t: dict) -> TaskDefaults:
    _exact_keys(t, "tasks", {"stale_after_days", "reminder_time"})
    days = t["stale_after_days"]
    if type(days) is not int or not 1 <= days <= 365:
        raise SettingsError("tasks.stale_after_days must be a whole number from 1 to 365.")
    return TaskDefaults(
        stale_after_days=days,
        reminder_time=_clock_time(t, "tasks", "reminder_time"),
    )


def _income(t: dict) -> IncomeSettings:
    required = {"tax_set_aside_percent", "tax_set_aside_is_placeholder"}
    _only_keys(t, "[income]", required | {"statement_due_day"})  # due day is optional
    missing = sorted(required - set(t))
    if missing:
        raise SettingsError(f"Missing setting(s) in [income]: {', '.join(missing)}.")
    percent = _decimal(t, "income", "tax_set_aside_percent")
    if not Decimal(0) <= percent <= Decimal(100):
        raise SettingsError("income.tax_set_aside_percent must be from 0 to 100.")
    flag = t["tax_set_aside_is_placeholder"]
    if type(flag) is not bool:
        raise SettingsError("income.tax_set_aside_is_placeholder must be true or false.")
    due_day = t.get("statement_due_day", 8)
    if type(due_day) is not int or not 1 <= due_day <= 28:
        raise SettingsError("income.statement_due_day must be a whole number from 1 to 28.")
    return IncomeSettings(
        tax_set_aside_percent=percent,
        tax_set_aside_is_placeholder=flag,
        statement_due_day=due_day,
    )


WEEKDAYS = ("monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday")
_SCHEDULE_TIMING = {
    "period",
    "week_starts",
    "released_days_after_period_end",
    "arrives_days_after_release",
}
_SCHEDULE_KEYS = {"name"} | _SCHEDULE_TIMING
_SCHEDULE_OPTIONAL = {"deposit_match"}


def _main_job(t) -> MainJob:
    if not isinstance(t, dict):
        raise SettingsError("main_job must be a section.")
    _exact_keys(t, "main_job", {"name", "deposit_match"})
    return MainJob(
        name=_text(t, "main_job", "name"),
        deposit_match=_text(t, "main_job", "deposit_match"),
    )


def _pay_schedules(t) -> dict[str, PaySchedule]:
    if not isinstance(t, dict):
        raise SettingsError("pay_schedules must be a section of [pay_schedules.<id>] blocks.")
    schedules = {}
    for schedule_id, block in t.items():
        if not re.fullmatch(r"[a-z][a-z0-9_]{0,30}", schedule_id):
            raise SettingsError(
                "pay_schedules ids must be lowercase letters, digits or _ (up to 31), "
                "starting with a letter."
            )
        where = f"pay_schedules.{schedule_id}"
        if not isinstance(block, dict):
            raise SettingsError(f"{where} must be a section.")
        _only_keys(block, f"[{where}]", _SCHEDULE_KEYS | _SCHEDULE_OPTIONAL)
        # Just a name (no timing yet), or the name and all four timing settings.
        needed = _SCHEDULE_KEYS if _SCHEDULE_TIMING & set(block) else {"name"}
        missing = sorted(needed - set(block))
        if missing:
            raise SettingsError(f"Missing setting(s) in [{where}]: {', '.join(missing)}.")
        deposit_match = _text(block, where, "deposit_match") if "deposit_match" in block else None
        if not _SCHEDULE_TIMING & set(block):
            schedules[schedule_id] = PaySchedule(
                id=schedule_id,
                name=_text(block, where, "name"),
                week_starts=None,
                release_after=None,
                arrive_after=None,
                deposit_match=deposit_match,
            )
            continue
        if block["period"] != "weekly":
            raise SettingsError(f'{where}.period must be "weekly".')
        start = block["week_starts"]
        if not isinstance(start, str) or start.strip().lower() not in WEEKDAYS:
            raise SettingsError(f'{where}.week_starts must be a weekday name like "saturday".')
        schedules[schedule_id] = PaySchedule(
            id=schedule_id,
            name=_text(block, where, "name"),
            week_starts=WEEKDAYS.index(start.strip().lower()),
            release_after=_day_pair(block, where, "released_days_after_period_end"),
            arrive_after=_day_pair(block, where, "arrives_days_after_release"),
            deposit_match=deposit_match,
        )
    return schedules


def _day_pair(t: dict, where: str, key: str) -> tuple[int, int]:
    value = t[key]
    ok = (
        isinstance(value, list)
        and len(value) == 2
        and all(type(v) is int and 0 <= v <= 60 for v in value)
        and value[0] <= value[1]
    )
    if not ok:
        raise SettingsError(
            f"{where}.{key} must be [earliest, latest]: whole days from 0 to 60, earliest first."
        )
    return (value[0], value[1])


# --- Small checking helpers ------------------------------------------------


def _plan(t) -> PlanSettings:
    if not isinstance(t, dict):
        raise SettingsError("[plan] must be a section.")
    _only_keys(t, "[plan]", {"blocks", "checkin_opens", "checkin_reminder", "usual_events"})
    if "blocks" not in t:
        raise SettingsError("Missing setting(s) in [plan]: blocks.")
    blocks = t["blocks"]
    if not isinstance(blocks, list) or not all(isinstance(b, dict) for b in blocks):
        raise SettingsError("plan.blocks must be a list of [[plan.blocks]] entries.")
    events = t.get("usual_events", [])
    if not isinstance(events, list) or not all(isinstance(e, dict) for e in events):
        raise SettingsError("plan.usual_events must be a list of [[plan.usual_events]] entries.")
    return PlanSettings(
        blocks=tuple(_block_rule(b, n) for n, b in enumerate(blocks, start=1)),
        checkin_opens=_clock_time(t, "plan", "checkin_opens") if "checkin_opens" in t else time(12),
        checkin_reminder=(
            _clock_time(t, "plan", "checkin_reminder") if "checkin_reminder" in t else time(16)
        ),
        usual_events=tuple(_usual_event(e, n) for n, e in enumerate(events, start=1)),
    )


def _usual_event(t: dict, n: int) -> UsualEvent:
    where = f"plan.usual_events (entry {n})"
    _only_keys(t, where, {"title", "kind", "day", "start", "end"})
    missing = sorted({"title", "start", "end"} - set(t))
    if missing:
        raise SettingsError(f"Missing setting(s) in {where}: {', '.join(missing)}.")
    title = _text(t, where, "title")
    if len(title) > PLAN_TITLE_MAX:
        raise SettingsError(f"{where}.title must be at most {PLAN_TITLE_MAX} characters.")
    kind = t.get("kind", "event")
    if kind not in USUAL_EVENT_KINDS:
        raise SettingsError(f"{where}.kind must be one of: {', '.join(USUAL_EVENT_KINDS)}.")
    day = t.get("day")
    if day is not None and not (isinstance(day, str) and day in DAY_CODES):
        raise SettingsError(f"{where}.day must be one day from: {', '.join(DAY_CODES)}.")
    start = _clock_time(t, where, "start")
    end = _clock_time(t, where, "end")
    if end <= start:
        raise SettingsError(f"{where}.end must be later than its start (no events past midnight).")
    return UsualEvent(
        title=title,
        kind=kind,
        day=None if day is None else DAY_CODES.index(day),
        start=start,
        end=end,
    )


ROUTINE_ITEMS_MAX = 20


def _routines(t) -> tuple[Routine, ...]:
    if not isinstance(t, list) or not all(isinstance(r, dict) for r in t):
        raise SettingsError("routines must be a list of [[routines]] entries.")
    routines = tuple(_routine(r, n) for n, r in enumerate(t, start=1))
    ids = [r.id for r in routines]
    if len(set(ids)) != len(ids):
        raise SettingsError("Each routine needs a different id.")
    return routines


def _routine(t: dict, n: int) -> Routine:
    where = f"routines (entry {n})"
    required = {"id", "title", "days", "shows_from", "items"}
    _only_keys(t, where, required | {"remind_at"})
    missing = sorted(required - set(t))
    if missing:
        raise SettingsError(f"Missing setting(s) in {where}: {', '.join(missing)}.")
    routine_id = t["id"]
    if not isinstance(routine_id, str) or not re.fullmatch(r"[a-z][a-z0-9_]{0,30}", routine_id):
        raise SettingsError(
            f"{where}.id must be lowercase letters, digits or _ (up to 31), starting with a letter."
        )
    title = _text(t, where, "title")
    if len(title) > PLAN_TITLE_MAX:
        raise SettingsError(f"{where}.title must be at most {PLAN_TITLE_MAX} characters.")
    items = t["items"]
    if (
        not isinstance(items, list)
        or not 1 <= len(items) <= ROUTINE_ITEMS_MAX
        or not all(isinstance(i, str) and 1 <= len(i.strip()) <= PLAN_TITLE_MAX for i in items)
        or len({i.strip() for i in items}) != len(items)
    ):
        raise SettingsError(
            f"{where}.items must be a list of 1 to {ROUTINE_ITEMS_MAX} different texts "
            f"of up to {PLAN_TITLE_MAX} characters."
        )
    return Routine(
        id=routine_id,
        title=title,
        days=_days(t, where),
        shows_from=_clock_time(t, where, "shows_from"),
        remind_at=_clock_time(t, where, "remind_at") if "remind_at" in t else None,
        items=tuple(i.strip() for i in items),
    )


def _days(t: dict, where: str) -> tuple[int, ...]:
    """A list of different day codes, as sorted weekday numbers."""
    days = t["days"]
    if (
        not isinstance(days, list)
        or not days
        or not all(isinstance(d, str) and d in DAY_CODES for d in days)
        or len(set(days)) != len(days)
    ):
        raise SettingsError(
            f"{where}.days must be a list of different days from: {', '.join(DAY_CODES)}."
        )
    return tuple(sorted(DAY_CODES.index(d) for d in days))


def _block_rule(t: dict, n: int) -> BlockRule:
    where = f"plan.blocks (entry {n})"
    required = {"title", "kind", "days", "start", "end"}
    _only_keys(t, where, required)
    missing = sorted(required - set(t))
    if missing:
        raise SettingsError(f"Missing setting(s) in {where}: {', '.join(missing)}.")
    title = _text(t, where, "title")
    if len(title) > PLAN_TITLE_MAX:
        raise SettingsError(f"{where}.title must be at most {PLAN_TITLE_MAX} characters.")
    kind = t["kind"]
    if kind not in PLAN_RULE_KINDS:
        raise SettingsError(f"{where}.kind must be one of: {', '.join(PLAN_RULE_KINDS)}.")
    days = _days(t, where)
    start = _clock_time(t, where, "start")
    end = _clock_time(t, where, "end")
    if end <= start:
        raise SettingsError(f"{where}.end must be later than its start (no blocks past midnight).")
    return BlockRule(
        title=title,
        kind=kind,
        days=days,
        start=start,
        end=end,
    )


def _clock_time(t: dict, section: str, key: str) -> time:
    """A 24-hour "HH:MM" time, like "09:00"."""
    value = t[key]
    match = isinstance(value, str) and re.fullmatch(r"([01]\d|2[0-3]):([0-5]\d)", value)
    if not match:
        raise SettingsError(f'{section}.{key} must be a 24-hour time like "09:00".')
    return time(int(match[1]), int(match[2]))


def _table(data: dict, name: str) -> dict:
    value = data.get(name)
    if not isinstance(value, dict):
        raise SettingsError(f"Missing [{name}] section.")
    return value


def _only_keys(t: dict, where: str, allowed: set[str]) -> None:
    unknown = sorted(set(t) - allowed)
    if unknown:
        raise SettingsError(f"Unknown setting(s) in {where}: {', '.join(unknown)}. Check spelling.")


def _exact_keys(t: dict, section: str, required: set[str]) -> None:
    _only_keys(t, f"[{section}]", required)
    missing = sorted(required - set(t))
    if missing:
        raise SettingsError(f"Missing setting(s) in [{section}]: {', '.join(missing)}.")


def _text(t: dict, section: str, key: str) -> str:
    value = t[key]
    if not isinstance(value, str) or not value.strip():
        raise SettingsError(f"{section}.{key} must be non-empty text in quotes.")
    return value.strip()


def _number(t: dict, section: str, key: str, low: float, high: float) -> float:
    value = t[key]
    if type(value) not in (int, float) or not low <= value <= high:
        raise SettingsError(f"{section}.{key} must be a number from {low} to {high}.")
    return float(value)


def _decimal(t: dict, section: str, key: str) -> Decimal:
    value = t[key]
    if not isinstance(value, str):
        raise SettingsError(f'{section}.{key} must be written as text in quotes, like "20".')
    try:
        result = Decimal(value.strip())
    except InvalidOperation:
        raise SettingsError(f"{section}.{key} isn't a valid number.") from None
    if not result.is_finite():
        raise SettingsError(f"{section}.{key} isn't a valid number.")
    return result


def _money_cents(t: dict, section: str, key: str) -> int:
    """Money as text ("1234.50") to whole cents, refusing anything ambiguous."""
    if not isinstance(t[key], str) or not re.fullmatch(r"\d+(\.\d{1,2})?", t[key].strip()):
        raise SettingsError(
            f'{section}.{key} must be an amount in quotes with up to 2 decimals, like "1234.50".'
        )
    return int(Decimal(t[key].strip()) * 100)
