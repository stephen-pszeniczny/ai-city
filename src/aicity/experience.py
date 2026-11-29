"""Experience tracker: whole months of experience counted toward a target.

The start date is private. Only months and the target ever leave this module's callers,
never the date.
"""

import calendar
from datetime import date

DEFAULT_TARGET = 24
_SAMPLE_MONTHS = 6


def months_between(start: date, today: date) -> int:
    """Whole months completed from start to today, never negative.

    A month is complete on the start's day number, or on the last day of a month that
    has no such day. Every month is measured from the original start day.
    """
    months = (today.year - start.year) * 12 + today.month - start.month
    due_day = min(start.day, calendar.monthrange(today.year, today.month)[1])
    if today.day < due_day:
        months -= 1
    return max(0, months)


def progress(start: date | None, today: date, target: int, paused: int) -> dict:
    """{"months", "target"}: months leaves out paused ones; None without a start date.

    Months aren't capped at the target (capping is for the screen).
    """
    months = None if start is None else max(0, months_between(start, today) - paused)
    return {"months": months, "target": target}


def sample_start(today: date) -> date:
    """Sample mode's invented start: the 1st of the month six months before today's."""
    year, month = divmod(today.year * 12 + today.month - 1 - _SAMPLE_MONTHS, 12)
    return date(year, month + 1, 1)
