"""Flight School helper for the monthly run in Claude Code (/flight-log).

    flight.py save-draft YYYY-MM [--replace]   read text from stdin; add it to the month's draft
    flight.py draft YYYY-MM                    print the month's draft
    flight.py propose YYYY-MM FILE             check a proposals file and save it as pending
    flight.py pending [YYYY-MM]                list proposals waiting for a decision
    flight.py decide ID accept|reject          decide one proposal
    flight.py decide ID edit FILE              accept it with your edited payload (JSON file)
    flight.py status [YYYY-MM]                 the month's status and competency coverage
    flight.py context                          existing skills, the 34 competencies (ready,
                                               draft or empty), open recommendations and
                                               the resume
    flight.py examples                         one line per example: id, competency, status,
                                               month and text lengths (never the text)
    flight.py example-show ID                  print one example's saved text, indented
                                               (hidden characters are spelled out)
    flight.py example-edit ID FILE             replace an example's text (JSON file with
                                               situation, action and outcome)
    flight.py example-status ID draft|ready    mark an example (only ready ones count)
    flight.py resume-import PATH [--confirm]   preview a Word resume; --confirm saves it (once)
    flight.py resume-export PATH               write the current resume as a Word file
    flight.py analyse YYYY-MM                  run the local model (when [career] ai = "local")
                                               on the month's draft and save its proposals
    flight.py experience                       months of experience toward the target (never
                                               the start date)

Works only on the Personal database, and never creates it (open the app once first).
Stored and file text is printed with hidden characters spelled out as codes (such as
\\u202e); what's saved is never changed.

Prints only what was asked for. Exit 0 on success, 2 with a one-line message otherwise.
"""

import argparse
import json
import sys
from datetime import UTC, date, datetime
from pathlib import Path

REPO_ROOT = Path(__file__).resolve().parents[1]
# The app code lives in src/; add it to the path before importing from it.
sys.path.insert(0, str(REPO_ROOT / "src"))

from aicity.competencies import LIMITS
from aicity.db import DbKind, db_path, open_database
from aicity.experience import progress
from aicity.flight_context import context_text, run_local, visible
from aicity.flight_proposals import validate_proposals
from aicity.flight_resume import (
    confirm_import,
    export_docx,
    preview_import,
    resume_imported,
)
from aicity.flight_store import (
    FlightConflict,
    FlightError,
    FlightNotFound,
    FlightStore,
)
from aicity.settings import SettingsError, load_settings
from aicity.tasks import TaskStore


class _Stop(Exception):
    """A one-line message for the user; exit 2."""


def main(argv=None, *, stdin=sys.stdin, stdout=sys.stdout, stderr=sys.stderr) -> int:
    args = _parser().parse_args(argv)
    try:
        path = db_path(DbKind.PERSONAL)
        if not path.exists():
            raise _Stop("Open the app once first.")
        conn = open_database(path, DbKind.PERSONAL)
        try:
            store = FlightStore(conn, TaskStore(conn, stale_after_days=_stale_days()))
            args.run(store, args, stdin, stdout)
        finally:
            conn.close()
    except (_Stop, FlightError, FlightNotFound, FlightConflict) as exc:
        print(visible(str(exc)), file=stderr)  # a message can repeat a file's field name
        return 2
    return 0


# --- Commands ----------------------------------------------------------------------


def _save_draft(store: FlightStore, args, stdin, stdout) -> None:
    text = stdin.read().strip()
    if not text:
        raise _Stop("Nothing to save: the text was empty.")
    old = "" if args.replace else store.draft(args.month)
    store.save_draft(args.month, f"{old}\n\n{text}" if old else text)
    print(f"Saved the {args.month} draft.", file=stdout)


def _draft(store: FlightStore, args, stdin, stdout) -> None:
    # Split at newlines only: any other line break is shown as its code.
    print("\n".join(visible(line) for line in store.draft(args.month).split("\n")), file=stdout)


def _propose(store: FlightStore, args, stdin, stdout) -> None:
    items = validate_proposals(_read_json(args.file))
    store.add_proposals(args.month, items)
    _print_counts(items, stdout)


def _print_counts(items: list[dict], stdout) -> None:
    counts: dict[str, int] = {}
    for i in items:
        counts[i["kind"]] = counts.get(i["kind"], 0) + 1
    print("Saved: " + ", ".join(f"{k}: {n}" for k, n in counts.items()), file=stdout)


def _pending(store: FlightStore, args, stdin, stdout) -> None:
    for p in store.pending(args.month):
        payload = json.dumps(p["payload"], ensure_ascii=False)
        print(visible(f"{p['id']} {p['kind']} {payload}"), file=stdout)


def _decide(store: FlightStore, args, stdin, stdout) -> None:
    payload = None
    if args.action == "edit":
        if args.file is None:
            raise _Stop("An edit needs a JSON file with the edited proposal.")
        payload = _read_json(args.file)
    elif args.file is not None:
        raise _Stop("Only an edit takes a file.")
    store.decide(args.id, args.action, payload)
    print(f"Proposal {args.id}: {args.action}.", file=stdout)


def _status(store: FlightStore, args, stdin, stdout) -> None:
    ready, total = store.coverage()
    if args.month:
        s = store.month_status(args.month)
        state = s["status"] or "not started"
        print(f"{args.month}: {state}, {s['pending']} pending, {s['decided']} decided", file=stdout)
    print(f"Competencies ready: {ready} / {total}", file=stdout)


def _context(store: FlightStore, args, stdin, stdout) -> None:
    print(context_text(store), file=stdout)


def _examples(store: FlightStore, args, stdin, stdout) -> None:
    for e in store.examples():
        sizes = " ".join(
            f"{part[0].upper()} {len(e[part])}/{limit}" for part, limit in LIMITS.items()
        )
        month = e["month"] or "-"
        print(f"{e['id']} {e['competency_id']} {e['status']} {month} {sizes}", file=stdout)


def _example_show(store: FlightStore, args, stdin, stdout) -> None:
    e = next((e for e in store.examples() if e["id"] == args.id), None)
    if e is None:
        raise _Stop("No example with that id.")
    print(f"{e['id']} {e['competency_id']} {e['status']} {e['month'] or '-'}", file=stdout)
    for part in LIMITS:
        print(f"{part.capitalize()}:", file=stdout)
        # Every line of saved text is indented, so none can pass for a label or a first line.
        # Only a newline starts a new line; any other line break is shown as its code.
        for line in e[part].replace("\r\n", "\n").split("\n"):
            print(f"  {visible(line)}", file=stdout)


def _example_edit(store: FlightStore, args, stdin, stdout) -> None:
    data = _read_json(args.file)
    if not isinstance(data, dict) or set(data) != set(LIMITS):
        raise _Stop("The file needs exactly situation, action and outcome.")
    store.edit_example(args.id, **data)
    print(f"Example {args.id}: edited.", file=stdout)


def _example_status(store: FlightStore, args, stdin, stdout) -> None:
    store.set_example_status(args.id, args.status)
    print(f"Example {args.id}: {args.status}.", file=stdout)


def _analyse(store: FlightStore, args, stdin, stdout) -> None:
    try:
        career = load_settings().career
    except (SettingsError, OSError):
        career = None
    if career is None or career.ai != "local":
        raise _Stop(
            'The local model is used only when [career] ai = "local"; otherwise run /flight-log in Claude Code.'
        )
    ids = set(run_local(store, args.month, career.local_model))
    _print_counts([p for p in store.pending(args.month) if p["id"] in ids], stdout)


def _resume_import(store: FlightStore, args, stdin, stdout) -> None:
    sections = preview_import(Path(args.path))
    for s in sections:
        count = len(s.items)
        title = "Header (name and contact details)" if s.header else s.title
        print(f"{visible(title)}: {count} item{'' if count == 1 else 's'}", file=stdout)
    if not args.confirm:
        print("Nothing saved. Run again with --confirm to save it.", file=stdout)
        return
    label = confirm_import(store.conn, sections, now=datetime.now(UTC))
    print(f"Saved the resume as {label}.", file=stdout)


def _resume_export(store: FlightStore, args, stdin, stdout) -> None:
    if not resume_imported(store.conn):
        raise _Stop("No resume yet: import one first with resume-import.")
    export_docx(store.conn, Path(args.path))
    print(f"Wrote {args.path}.", file=stdout)


def _experience(store: FlightStore, args, stdin, stdout) -> None:
    try:
        career = load_settings().career
    except SettingsError as exc:  # names the key or the line, never the date
        raise _Stop(str(exc)) from None
    except OSError:
        raise _Stop("The settings file couldn't be read.") from None
    if career is None or career.experience_start is None:
        print(
            "No start date set: add experience_start under [career] in the settings file.",
            file=stdout,
        )
        return
    result = progress(
        career.experience_start,
        _today(),
        career.experience_months,
        career.experience_paused_months,
    )
    print(f"{result['months']} of {result['target']} months", file=stdout)


# --- Helpers -----------------------------------------------------------------------


def _today() -> date:
    return datetime.now(UTC).astimezone().date()


def _read_json(file: str):
    try:
        data = json.loads(Path(file).read_text())
        # JSON can spell half of a surrogate pair ("\\ud800"), which can't be saved as text.
        json.dumps(data, ensure_ascii=False).encode()
    except OSError:
        raise _Stop("That file couldn't be read.") from None
    except UnicodeEncodeError:
        raise _Stop("That file has a broken character (half of an emoji or symbol pair).") from None
    except (ValueError, RecursionError):  # RecursionError: nested too deeply
        raise _Stop("That file isn't valid JSON.") from None
    return data


def _stale_days() -> int:
    try:
        return load_settings().tasks.stale_after_days
    except (SettingsError, OSError):
        return 7


def _parser() -> argparse.ArgumentParser:
    p = argparse.ArgumentParser(prog="flight.py", description="Flight School helper.")
    sub = p.add_subparsers(required=True)

    # allow_abbrev=False here and on resume-import: "--rep" must not pass for --replace,
    # because the approval rules in .claude/settings.json look for the whole word.
    s = sub.add_parser("save-draft", allow_abbrev=False)
    s.add_argument("month")
    s.add_argument("--replace", action="store_true")
    s.set_defaults(run=_save_draft)

    s = sub.add_parser("draft")
    s.add_argument("month")
    s.set_defaults(run=_draft)

    s = sub.add_parser("propose")
    s.add_argument("month")
    s.add_argument("file")
    s.set_defaults(run=_propose)

    s = sub.add_parser("pending")
    s.add_argument("month", nargs="?")
    s.set_defaults(run=_pending)

    s = sub.add_parser("decide")
    s.add_argument("id", type=int)
    s.add_argument("action", choices=["accept", "reject", "edit"])
    s.add_argument("file", nargs="?")
    s.set_defaults(run=_decide)

    s = sub.add_parser("status")
    s.add_argument("month", nargs="?")
    s.set_defaults(run=_status)

    s = sub.add_parser("context")
    s.set_defaults(run=_context)

    s = sub.add_parser("examples")
    s.set_defaults(run=_examples)

    s = sub.add_parser("example-show")
    s.add_argument("id", type=int)
    s.set_defaults(run=_example_show)

    s = sub.add_parser("example-edit")
    s.add_argument("id", type=int)
    s.add_argument("file")
    s.set_defaults(run=_example_edit)

    s = sub.add_parser("example-status")
    s.add_argument("id", type=int)
    s.add_argument("status", choices=["draft", "ready"])
    s.set_defaults(run=_example_status)

    s = sub.add_parser("resume-import", allow_abbrev=False)
    s.add_argument("path")
    s.add_argument("--confirm", action="store_true")
    s.set_defaults(run=_resume_import)

    s = sub.add_parser("resume-export")
    s.add_argument("path")
    s.set_defaults(run=_resume_export)

    s = sub.add_parser("analyse")
    s.add_argument("month")
    s.set_defaults(run=_analyse)

    s = sub.add_parser("experience")
    s.set_defaults(run=_experience)
    return p


if __name__ == "__main__":
    sys.exit(main())
