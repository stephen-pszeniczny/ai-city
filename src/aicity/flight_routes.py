"""Flight School web routes.

    POST /api/career/unlock    Touch ID -> {"key"} (null in Sample mode)
    GET  /api/career/badge     {"text", "ready", "total"}: "Log due" or null, plus counts
    GET  /api/career/experience   {"months", "target"}: whole months toward the target

Career data is sensitive (spec section 4): in Personal mode every route but unlock and
badge needs the X-Career-Key header from unlock (403 without it). A new route goes on
`router`, which checks the key; only unlock and badge go on `open_router`. The badge is
"Log due" and counts only and never fails: no [career] section, or any settings or
database problem, gives null text and ready. Sample mode needs no key, reads no
settings and counts the log as due from the 1st.

Experience months come from a private start date, so they are keyed and never on the
badge; the date itself is never sent. months is null with no start date or unreadable
settings. Sample mode uses an invented start six months back.

Answers: 403 locked or Touch ID didn't confirm, 409 already waiting for Touch ID,
503 Touch ID can't run.
"""

import sqlite3
from collections.abc import Iterator
from contextlib import contextmanager

from fastapi import APIRouter, Depends, FastAPI, HTTPException, Request

from aicity.competencies import COMPETENCIES
from aicity.db import DatabaseError, DbKind, db_path, open_database
from aicity.experience import DEFAULT_TARGET, progress, sample_start
from aicity.flight_reminder import log_due
from aicity.flight_store import FlightStore
from aicity.settings import SettingsError, load_settings
from aicity.tasks import TaskStore

KEY_HEADER = "X-Career-Key"
_SAMPLE_REMINDER_DAY = 1
# Only changes how old tasks read, never what's saved; Sample doesn't read the settings.
_SAMPLE_STALE_DAYS = 7


def _require_key(request: Request) -> None:
    state = request.app.state
    # Read the mode once: the handler opens this same mode's database (_kind), so a
    # mode switch landing between the key check and the open can't skip the key.
    kind = request.state.db_kind = DbKind(state.db_kind)
    if kind == DbKind.PERSONAL and not state.career_lock.allows(request.headers.get(KEY_HEADER)):
        raise HTTPException(status_code=403, detail="Flight School is locked.")


router = APIRouter(prefix="/api/career", dependencies=[Depends(_require_key)])
open_router = APIRouter(prefix="/api/career")


# --- Opening the store for one request ---------------------------------------------------


def _kind(request: Request) -> DbKind:
    """The mode this request was checked under (falls back to the current mode)."""
    return getattr(request.state, "db_kind", None) or DbKind(request.app.state.db_kind)


@contextmanager
def _open(request: Request) -> Iterator[FlightStore]:
    clock = request.app.state.clock
    kind = _kind(request)
    stale_days = (
        _SAMPLE_STALE_DAYS if kind == DbKind.SAMPLE else load_settings().tasks.stale_after_days
    )
    conn = open_database(db_path(kind), kind)
    try:
        tasks = TaskStore(conn, stale_after_days=stale_days, clock=clock)
        yield FlightStore(conn, tasks, clock=clock)
    finally:
        conn.close()


# --- Routes ------------------------------------------------------------------------------


@open_router.post("/unlock")
def unlock(request: Request) -> dict[str, str | None]:
    """Touch ID once per app session. Sample mode has nothing to lock."""
    if _kind(request) == DbKind.SAMPLE:
        return {"key": None}
    return {"key": request.app.state.career_lock.unlock()}


@open_router.get("/badge")
def badge(request: Request) -> dict[str, str | int | None]:
    """The belt badge. No Touch ID needed: "Log due" and counts only, never any content."""
    # Fix the mode once, so the reminder day and the database always belong together.
    kind = request.state.db_kind = _kind(request)
    nothing = {"text": None, "ready": None, "total": len(COMPETENCIES)}
    try:
        if kind == DbKind.SAMPLE:
            reminder_day = _SAMPLE_REMINDER_DAY
        else:
            career = load_settings().career
            if career is None:  # no [career] in the settings: no Flight School
                return nothing
            reminder_day = career.reminder_day
        today = request.app.state.clock().astimezone().date()
        with _open(request) as store:
            due = log_due(store.conn, today, reminder_day)
            ready, total = store.coverage()
    except (SettingsError, DatabaseError, sqlite3.Error, OSError):
        return nothing
    return {"text": "Log due" if due else None, "ready": ready, "total": total}


@router.get("/experience")
def experience(request: Request) -> dict[str, int | None]:
    """Whole months of experience toward the target. Never sends the start date."""
    today = request.app.state.clock().astimezone().date()
    if _kind(request) == DbKind.SAMPLE:  # never reads the real settings' dates
        return progress(sample_start(today), today, DEFAULT_TARGET, 0)
    try:
        career = load_settings().career
    except (SettingsError, OSError):
        career = None
    if career is None:
        return progress(None, today, DEFAULT_TARGET, 0)
    return progress(
        career.experience_start,
        today,
        career.experience_months,
        career.experience_paused_months,
    )


def register(app: FastAPI) -> None:
    app.include_router(open_router)
    app.include_router(router)
