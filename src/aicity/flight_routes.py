"""Flight School web routes.

    POST /api/career/unlock    Touch ID -> {"key"} (null in Sample mode)
    GET  /api/career/badge     {"text", "ready", "total"}: "Log due" or null, plus counts
    GET  /api/career/experience   {"months", "target"}: whole months toward the target
    GET  /api/career/web          the skills web graph (flight_web.py)
    GET  /api/career/overview     the Overview numbers, plus "experience" as above
    POST /api/career/recommendations/{rec_id}/send
                                  {"mode"}; open recommendation -> a to-do: {"task_id"}
    GET  /api/career/log          the Monthly log view (flight_log.py)
    PUT  /api/career/log/draft    {"month", "text", "mode"} -> {"saved_at"}: that month's
                                  write-up; "mode" is the one the page loaded it in
    POST /api/career/log/proposals/{proposal_id}
                                  {"action": accept|edit|reject, "payload", "mode"}
                                  -> the log view
    POST /api/career/log/analyse  run the local model on the log month's write-up and save
                                  its proposals -> the log view (can take minutes)
    GET  /api/career/competencies  the Competencies view (flight_competencies.py): the 34,
                                  their statuses and each example's lengths, no text
    GET  /api/career/examples/{example_id}
                                  one example with its text and "revision"
    PUT  /api/career/examples/{example_id}
                                  {"situation", "action", "outcome", "revision", "mode"}
                                  -> that example again; its status stays as it was
    POST /api/career/examples/{example_id}/status
                                  {"status": draft|ready, "mode"} -> {"status"}
    GET  /api/career/archive      the Archive (flight_archive.py): each finished month's
                                  counts and the latest one, plus "experience" as above
    GET  /api/career/archive/{month}
                                  one finished month's counts and its bullet texts
    GET  /api/career/resume       the Resume view (flight_resume_view.py): version,
                                  section counts, changed lines and the platforms whose
                                  profile has another resume label; never the header
    GET  /api/career/resume/export
                                  the current resume as a Word download, header included
    GET  /api/career/study        the Study view (flight_study.py): this month's and the
                                  last five weeks' minutes, the weekly target, skill names
                                  and the open recommendations
    POST /api/career/study        {"minutes": 15|30|60, "skill": name or null, "mode"}:
                                  log study for today -> the Study view
    PUT  /api/career/study/target
                                  {"minutes_per_week": 0 to 3000, "mode"} -> the Study view

Career data is sensitive (spec section 4): in Personal mode every route but unlock and
badge needs the X-Career-Key header from unlock (403 without it). A new route goes on
`router`, which checks the key; only unlock and badge go on `open_router`. The badge is
"Log due" and counts only and never fails: no [career] section, or any settings or
database problem, gives null text and ready. Sample mode needs no key, reads no
settings and counts the log as due from the 1st.

Experience months come from a private start date, so they are keyed and never on the
badge; the date itself is never sent. months is null with no start date or unreadable
settings. Sample mode uses an invented start six months back.

The export is the only route that sends the resume's header (name and contact details).
It is built in memory (the app writes no file) and sent with Cache-Control: no-store.

"platforms_to_update" compares version labels only (jobs_store.label_out_of_date):
Opportunity Office never reads the resume. It uses the made-up platforms in Sample mode,
and is empty with no [jobs] section or unreadable settings.

Study is counted on the Mac's local date; the page never picks the day. It sets no
reminders.

The overview's next log date uses the settings' reminder day, or the 1st in Sample mode,
with no [career] section or with unreadable settings. The web, the overview, the
archive, the resume and the Study view don't need the settings file to be readable.
Sending, logging study, setting its target and the log, competency and example routes
use the default stale days if the file can't be read from disk.

Every log view says who analyses in "ai": "local" when [career] ai = "local", else
"claude_code" (always in Sample mode, which reads no settings and runs no model). Analyse
saves nothing if proposals reach the month, or its write-up changes, while the model is
running, and only one run goes at a time. If the mode is switched or Flight School is
locked during a run, it answers 403 with no view (what was saved stays).

The log month is the oldest month with a review still open, or else last month. Only its
write-up can be saved, and only until it has proposals; the store checks that second rule
under its write lock.

Every write but Analyse says the "mode" its page was loaded in (the write-up, a
decision, a send, an example's text or status, study and its target). It is refused
before any database is opened if that isn't the mode the request runs in, so nothing
from one mode's page can land in the other's. An edit of a proposal never takes a source
quote from the browser: the stored one is kept.

An example's text is saved only if it is still what the page opened: the page sends back
the "revision" it got, and the store compares it with the stored text under its write
lock. A status change doesn't change the revision.

Answers: 400 a draft or decision the engine refuses (with its message), 403 locked or
Touch ID didn't confirm, 404 no such recommendation, proposal or example, or an archive
month that isn't finished, 409 an export before the resume is imported, already waiting
for Touch ID, the recommendation isn't
open, the write-up is locked, the proposal is already decided or it can't be applied, a
write from the other mode, an example whose text changed since it was opened, or Analyse
isn't allowed (not in local mode, an empty write-up, a month already analysed, a run
already going, or the write-up changed during the run), 422 a draft for any month but the
log month, example text the engine refuses (with its message), a badly formed archive
month, study for an unknown skill, a weekly target outside 0 to 3000 or a badly shaped
request, 502 the local model is down or its answer can't be used (nothing saved), 503
Touch ID can't run, or (from the app's handler, when sending,
writing study or its target, or using the log, competencies or examples) a missing or
invalid settings file.
"""

import sqlite3
import threading
from collections.abc import Iterator
from contextlib import contextmanager
from datetime import date
from io import BytesIO
from typing import Literal

from fastapi import APIRouter, Depends, FastAPI, HTTPException, Request, Response
from pydantic import BaseModel, ConfigDict

from aicity import sample_data
from aicity.career_settings import CareerSettings
from aicity.competencies import COMPETENCIES
from aicity.db import DatabaseError, DbKind, db_path, open_database, with_transaction
from aicity.experience import DEFAULT_TARGET, progress, sample_start
from aicity.flight_archive import archive_month, archive_view
from aicity.flight_competencies import competencies_view, example_view
from aicity.flight_context import run_local
from aicity.flight_log import current_log_month, log_view
from aicity.flight_reminder import log_due
from aicity.flight_resume import export_docx, resume_imported
from aicity.flight_resume_view import resume_view
from aicity.flight_store import FlightConflict, FlightError, FlightNotFound, FlightStore
from aicity.flight_study import study_view
from aicity.flight_web import overview, web_graph
from aicity.jobs_store import JobsStore
from aicity.settings import SettingsError, load_settings
from aicity.tasks import TaskStore

KEY_HEADER = "X-Career-Key"
_DEFAULT_REMINDER_DAY = 1  # Sample mode, and when [career] can't be read
# Only changes how old tasks read, never what's saved. Used in Sample mode (which doesn't
# read the settings) and when the settings file can't be read from disk.
_DEFAULT_STALE_DAYS = 7
_IN_CLAUDE_CODE = "Analysis runs in Claude Code: type /flight-log."
_MODE_CHANGED = "The app's mode changed; reload to continue."
_NO_RESUME = "Import your resume first (flight.py resume-import)."
_DOCX_TYPE = "application/vnd.openxmlformats-officedocument.wordprocessingml.document"


def _require_key(request: Request) -> None:
    state = request.app.state
    # Read the mode once: the handler opens this same mode's database (_kind), so a
    # mode switch landing between the key check and the open can't skip the key.
    kind = request.state.db_kind = DbKind(state.db_kind)
    _check_unlocked(request, kind)


def _check_unlocked(request: Request, kind: DbKind) -> None:
    lock = request.app.state.career_lock
    if kind == DbKind.PERSONAL and not lock.allows(request.headers.get(KEY_HEADER)):
        raise HTTPException(status_code=403, detail="Flight School is locked.")


router = APIRouter(prefix="/api/career", dependencies=[Depends(_require_key)])
open_router = APIRouter(prefix="/api/career")


# --- Opening the store for one request ---------------------------------------------------


def _kind(request: Request) -> DbKind:
    """The mode this request was checked under (falls back to the current mode)."""
    return getattr(request.state, "db_kind", None) or DbKind(request.app.state.db_kind)


@contextmanager
def _database(request: Request) -> Iterator[sqlite3.Connection]:
    """This request's database, for reads that need no settings."""
    kind = _kind(request)
    conn = open_database(db_path(kind), kind)
    try:
        yield conn
    finally:
        conn.close()


def _career_settings() -> CareerSettings | None:
    """[career], or None when there's none or the settings can't be read. Personal only."""
    try:
        return load_settings().career
    except (SettingsError, OSError):
        return None


def _experience(request: Request, today: date) -> dict[str, int | None]:
    if _kind(request) == DbKind.SAMPLE:  # never reads the real settings' dates
        return progress(sample_start(today), today, DEFAULT_TARGET, 0)
    career = _career_settings()
    if career is None:
        return progress(None, today, DEFAULT_TARGET, 0)
    return progress(
        career.experience_start,
        today,
        career.experience_months,
        career.experience_paused_months,
    )


@contextmanager
def _open(request: Request) -> Iterator[FlightStore]:
    clock = request.app.state.clock
    stale_days = _DEFAULT_STALE_DAYS
    if _kind(request) != DbKind.SAMPLE:
        try:
            stale_days = load_settings().tasks.stale_after_days
        except OSError:  # a SettingsError still goes to the app's handler (503)
            pass
    with _database(request) as conn:
        tasks = TaskStore(conn, stale_after_days=stale_days, clock=clock)
        yield FlightStore(conn, tasks, clock=clock)


@contextmanager
def _engine_errors(refused: int = 400) -> Iterator[None]:
    """The engine's refusals as HTTP answers, with its message.

    refused is the status for input the engine won't take.
    """
    try:
        yield
    except FlightNotFound as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from None
    except FlightConflict as exc:
        raise HTTPException(status_code=409, detail=str(exc)) from None
    except FlightError as exc:
        raise HTTPException(status_code=refused, detail=str(exc)) from None


class _Body(BaseModel):
    model_config = ConfigDict(extra="forbid")


class DraftIn(_Body):
    month: str
    text: str
    mode: Literal["personal", "sample"]


class _StrictBody(_Body):
    model_config = ConfigDict(strict=True)  # and extra="forbid", from _Body


class DecisionIn(_StrictBody):
    action: str
    payload: dict | None = None
    mode: Literal["personal", "sample"]


class PointIn(_StrictBody):
    month: str
    text: str
    mode: Literal["personal", "sample"]


class SendIn(_StrictBody):
    mode: Literal["personal", "sample"]


class StudyIn(_StrictBody):
    minutes: Literal[15, 30, 60]
    skill: str | None
    mode: Literal["personal", "sample"]


class StudyTargetIn(_StrictBody):
    minutes_per_week: int  # the store checks the range
    mode: Literal["personal", "sample"]


class ExampleIn(_StrictBody):
    situation: str
    action: str
    outcome: str
    revision: str
    mode: Literal["personal", "sample"]


class ExampleStatusIn(_StrictBody):
    status: Literal["draft", "ready"]
    mode: Literal["personal", "sample"]


def _check_mode(request: Request, loaded_in: str) -> None:
    """Refuse a write from a page loaded in the other mode. Call before any database opens."""
    if loaded_in != _kind(request).value:
        raise HTTPException(status_code=409, detail=_MODE_CHANGED)


def _today(request: Request) -> date:
    """The Mac's local date."""
    return request.app.state.clock().astimezone().date()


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
            reminder_day = _DEFAULT_REMINDER_DAY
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
    return _experience(request, today)


@router.get("/web")
def web(request: Request) -> dict:
    with _database(request) as conn:
        return web_graph(conn)


@router.get("/overview")
def career_overview(request: Request) -> dict:
    today = request.app.state.clock().astimezone().date()
    career = None if _kind(request) == DbKind.SAMPLE else _career_settings()
    reminder_day = _DEFAULT_REMINDER_DAY if career is None else career.reminder_day
    with _database(request) as conn:
        numbers = overview(conn, today, reminder_day)
    return numbers | {"experience": _experience(request, today)}


@router.post("/recommendations/{rec_id}/send")
def send_recommendation(rec_id: int, body: SendIn, request: Request) -> dict[str, int]:
    _check_mode(request, body.mode)
    with _open(request) as store, _engine_errors():
        return {"task_id": store.send_recommendation(rec_id)}


def _log(request: Request, store: FlightStore) -> dict:
    career = None if _kind(request) == DbKind.SAMPLE else _career_settings()
    ai = "claude_code" if career is None else career.ai
    return log_view(store, _today(request)) | {"ai": ai}


def _local_model(request: Request) -> str:
    """The model Analyse may run: Personal mode with [career] ai = "local" only."""
    if _kind(request) != DbKind.SAMPLE:
        try:
            career = load_settings().career
        except OSError:  # a SettingsError still goes to the app's handler (503)
            career = None
        if career is not None and career.ai == "local":
            return career.local_model
    raise HTTPException(status_code=409, detail=_IN_CLAUDE_CODE)


@router.get("/log")
def monthly_log(request: Request) -> dict:
    with _open(request) as store:
        return _log(request, store)


# A plain def: the model takes minutes, so this runs in a worker thread.
@router.post("/log/analyse")
def analyse_log(request: Request) -> dict:
    model = _local_model(request)
    running = request.app.state.analysis_lock
    if not running.acquire(blocking=False):
        raise HTTPException(status_code=409, detail="An analysis is already running.")
    try:
        return _analyse(request, model)
    finally:
        running.release()


def _analyse(request: Request, model: str) -> dict:
    with _open(request) as store:
        month = current_log_month(store, _today(request))
        if store.month_status(month)["status"] in ("proposed", "done"):
            raise HTTPException(status_code=409, detail="This month has already been analysed.")
        if not store.draft(month).strip():
            raise HTTPException(status_code=409, detail="The write-up is empty: add it first.")
        try:
            run_local(store, month, model, only_if_draft=True)
        except FlightConflict as exc:  # the month or its write-up changed during the run
            raise HTTPException(status_code=409, detail=str(exc)) from None
        except FlightError as exc:  # the engine's fixed message; nothing was saved
            raise HTTPException(status_code=502, detail=str(exc)) from None
        _check_still_allowed(request)  # the run takes minutes: check again before showing
        return _log(request, store)


def _check_still_allowed(request: Request) -> None:
    """The app is still in the mode this request was checked under, and still unlocked."""
    kind = _kind(request)
    if DbKind(request.app.state.db_kind) != kind:
        raise HTTPException(status_code=403, detail="Flight School is locked.")
    _check_unlocked(request, kind)


@router.put("/log/draft")
def save_log_draft(body: DraftIn, request: Request) -> dict[str, str]:
    _check_mode(request, body.mode)
    with _open(request) as store, _engine_errors():
        if body.month != current_log_month(store, _today(request)):
            raise HTTPException(
                status_code=422, detail="Only the current log month's write-up can be saved."
            )
        stamp = store.save_draft(body.month, body.text, lock_once_proposed=True)
    return {"saved_at": stamp}


@router.post("/log/proposals/{proposal_id}")
def decide_proposal(proposal_id: int, body: DecisionIn, request: Request) -> dict:
    _check_mode(request, body.mode)
    with _open(request) as store:
        payload = body.payload
        if body.action == "edit" and payload is not None:
            payload = _with_stored_quote(store, proposal_id, payload)
        with _engine_errors():
            store.decide(proposal_id, body.action, payload)
        return _log(request, store)


@router.post("/log/points")
def add_own_point(body: PointIn, request: Request) -> dict:
    """Add the owner's own point to the month under review (decided like any proposal)."""
    _check_mode(request, body.mode)
    with _open(request) as store:
        with _engine_errors(refused=422):
            store.add_own_point(body.month, body.text)
        return _log(request, store)


def _with_stored_quote(store: FlightStore, proposal_id: int, edited: dict) -> dict:
    """The edited payload with the stored source quote, never one the browser sent."""
    payload = {key: value for key, value in edited.items() if key != "source"}
    # A pending proposal's payload never changes, so this can't go stale; for one that
    # isn't pending, decide refuses.
    for waiting in store.pending():
        if waiting["id"] == proposal_id and "source" in waiting["payload"]:
            payload["source"] = waiting["payload"]["source"]
    return payload


@router.get("/competencies")
def competencies(request: Request) -> dict:
    with _open(request) as store:
        return competencies_view(store, _today(request))


@router.get("/examples/{example_id}")
def get_example(example_id: int, request: Request) -> dict:
    with _open(request) as store, _engine_errors():
        return example_view(store, example_id)


@router.put("/examples/{example_id}")
def save_example(example_id: int, body: ExampleIn, request: Request) -> dict:
    _check_mode(request, body.mode)
    with _open(request) as store, _engine_errors(refused=422):
        store.edit_example(
            example_id,
            body.situation,
            body.action,
            body.outcome,
            expected_revision=body.revision,
        )
        return example_view(store, example_id)


@router.post("/examples/{example_id}/status")
def set_status(example_id: int, body: ExampleStatusIn, request: Request) -> dict[str, str]:
    _check_mode(request, body.mode)
    with _open(request) as store, _engine_errors(refused=422):
        store.set_example_status(example_id, body.status)
    return {"status": body.status}


@router.get("/archive")
def archive(request: Request) -> dict:
    with _database(request) as conn:
        months = archive_view(conn)
    return months | {"experience": _experience(request, _today(request))}


@router.get("/archive/{month}")
def one_archive_month(month: str, request: Request) -> dict:
    with _database(request) as conn, _engine_errors(refused=422):
        return archive_month(conn, month)


def _platforms_to_update(request: Request, conn: sqlite3.Connection) -> list[str]:
    """Opportunity Office's platforms with another resume label than the current one."""
    if _kind(request) == DbKind.SAMPLE:  # never reads the real settings
        jobs = sample_data.SAMPLE_JOBS
    else:
        try:
            jobs = load_settings().jobs
        except (SettingsError, OSError):
            jobs = None
    if jobs is None:
        return []
    return JobsStore(conn, jobs, clock=request.app.state.clock).label_out_of_date()


@router.get("/resume")
def resume(request: Request) -> dict:
    with _database(request) as conn:
        # The platforms compare against the newest version's label: one transaction for
        # both, so the command line can't add a version between them.
        return with_transaction(
            conn, lambda: resume_view(conn, _platforms_to_update(request, conn))
        )


@router.get("/resume/export")
def export_resume(request: Request) -> Response:
    document = BytesIO()

    def write() -> str:
        """Fill the document; returns the version label that goes with it."""
        if not resume_imported(conn):
            raise HTTPException(status_code=409, detail=_NO_RESUME)
        label = conn.execute(
            "SELECT label FROM fs_resume_versions ORDER BY id DESC LIMIT 1"
        ).fetchone()[0]
        export_docx(conn, document)
        return label

    with _database(request) as conn:
        # One transaction, so the file's name and its text are the same version.
        label = with_transaction(conn, write)
    filename = f"resume-{label.replace(' ', '-')}.docx"
    return Response(
        document.getvalue(),
        media_type=_DOCX_TYPE,
        headers={
            "Content-Disposition": f'attachment; filename="{filename}"',
            "Cache-Control": "no-store",
        },
    )


@router.get("/study")
def study(request: Request) -> dict:
    with _database(request) as conn:
        return study_view(conn, _today(request))


@router.post("/study")
def log_study(body: StudyIn, request: Request) -> dict:
    _check_mode(request, body.mode)
    today = _today(request)  # once: the day saved is the day the answer counts from
    with _open(request) as store, _engine_errors(refused=422):

        def save_and_read() -> dict:
            store.log_study(today.isoformat(), body.minutes, body.skill)
            return study_view(store.conn, today)

        # One transaction: if the answer can't be read, nothing is saved, so trying
        # again can't log the same minutes twice.
        return with_transaction(store.conn, save_and_read, immediate=True)


@router.put("/study/target")
def set_study_target(body: StudyTargetIn, request: Request) -> dict:
    _check_mode(request, body.mode)
    with _open(request) as store, _engine_errors(refused=422):
        store.set_study_target(body.minutes_per_week)
        return study_view(store.conn, _today(request))


def register(app: FastAPI) -> None:
    app.state.analysis_lock = threading.Lock()  # one local model run at a time
    app.include_router(open_router)
    app.include_router(router)
