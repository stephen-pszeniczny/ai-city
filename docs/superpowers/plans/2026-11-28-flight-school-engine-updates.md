# Flight School Engine Updates (step 0) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Before the first monthly run on 1 December, make the engine follow the screens design: accepted competency examples start as drafts, proposals can carry the quote they came from, and course recommendations can carry hours.

**Architecture:** Small changes to the existing engine (`flight_proposals.py`, `flight_store.py`, `scripts/flight.py`, the `/flight-log` skill and the local-model prompt) plus one additive migration. No routes, no screens.

**Tech Stack:** Python 3, SQLite (STRICT tables, numbered migrations), pytest.

**Spec:** `docs/superpowers/specs/2026-11-28-flight-school-screens-design.md` (sections "Monthly log", "Competencies", "Decisions from the builder check", build order step 0).

## Global Constraints

- Never edit an applied migration; 018 is the newest applied. New schema goes in `019_*.sql`.
- Rows are never hard-deleted.
- Example limits come from `aicity.competencies.LIMITS` (situation 300, action 1650, outcome 300), never re-typed.
- `source`: optional on every proposal kind, text, ≤ 300 characters after stripping, copied word for word from the dump.
- `hours`: optional on `recommendation` only, a number from 0.25 to 500 (booleans refused).
- Accepted (or edited) examples are saved as `draft`; only the owner's own action makes one `ready`. Editing an example never changes its status.
- XP stays as written: only `ready` examples earn `EXAMPLE_XP` (`xp.py` already counts `status = 'ready'`).
- Tests and fixtures use made-up data only; nothing from the owner's real logs or main job.

## Review Focus

- A proposals file written by an older `/flight-log` run (no `source`, no `hours`) must still validate and apply exactly as before. Pinned in Task 1.
- An `edit` decision whose edited payload drops or changes `source` must still validate. Pinned in Task 1.
- Editing a `ready` example keeps it `ready` (coverage and XP don't drop). Pinned in Task 3.
- The month's progress check still saves when every example in it is a draft (not an error). `competencies_new` is the rise in the ready total since the last check made (0 if it didn't rise), so examples marked ready after a month closes count in the next check. Pinned in Task 3.
- The helper never prints example text to a command it didn't ask for (`examples` shows counts, not text). Pinned in Task 4.

---

### Task 1: Optional `source` and `hours` in proposal validation

**Files:**
- Modify: `src/aicity/flight_proposals.py` (docstring kinds list, `validate_payload`, `_recommendation`)
- Test: `tests/test_flight_proposals.py`

**Interfaces:**
- Produces: `validate_payload(kind: str, payload: object) -> dict` now accepts an optional `"source"` key on every kind (returned stripped, only when given) and an optional `"hours"` key on `recommendation` (returned as given, only when given). All other keys keep their strict checks.

- [ ] **Step 1: Write the failing tests**

```python
@pytest.mark.parametrize("kind", list(GOOD))
def test_source_quote_is_optional_on_every_kind(kind):
    with_source = {**GOOD[kind], "source": "  finished a statistics course  "}
    assert validate_payload(kind, with_source)["source"] == "finished a statistics course"
    assert "source" not in validate_payload(kind, GOOD[kind])


@pytest.mark.parametrize("bad", ["", "   ", "x" * 301, 7, None])
def test_bad_source_is_refused(bad):
    with pytest.raises(FlightError, match="source"):
        validate_payload("bullet", {**GOOD["bullet"], "source": bad})


def test_recommendation_hours_are_optional():
    assert validate_payload("recommendation", {**GOOD["recommendation"], "hours": 6})["hours"] == 6
    assert (
        validate_payload("recommendation", {**GOOD["recommendation"], "hours": 0.25})["hours"]
        == 0.25
    )
    assert "hours" not in validate_payload("recommendation", GOOD["recommendation"])


@pytest.mark.parametrize("bad", [0, 0.2, 501, True, "6", None])
def test_bad_hours_are_refused(bad):
    with pytest.raises(FlightError, match="hours"):
        validate_payload("recommendation", {**GOOD["recommendation"], "hours": bad})


def test_hours_only_on_recommendations():
    with pytest.raises(FlightError, match="unknown field"):
        validate_payload("bullet", {**GOOD["bullet"], "hours": 2})


def test_an_older_file_without_source_or_hours_still_validates():
    data = [{"kind": k, "payload": p} for k, p in GOOD.items()]
    assert [i["payload"] for i in validate_proposals(data)] == list(GOOD.values())
```

- [ ] **Step 2: Run them to see them fail**

Run: `.venv/bin/python -m pytest tests/test_flight_proposals.py -q`
Expected: the new tests FAIL (unknown field(s): source / hours).

- [ ] **Step 3: Implement**

In `validate_payload`, take `source` out of a copy of the payload before the per-kind check (validate it with `_text(p, "source", 300)`, message must name `source`), then add it back to the result. In `_recommendation`, take `hours` out the same way before `_fields`; accept `int` or `float` (reject `bool`) with `0.25 <= hours <= 500`, error text `"hours must be a number from 0.25 to 500."`. Update the module docstring's kinds list (`hours` optional on recommendation; `source` optional on all).

- [ ] **Step 4: Run the tests**

Run: `.venv/bin/python -m pytest tests/test_flight_proposals.py tests/test_flight_store.py tests/test_flight_local.py -q`
Expected: all PASS.

- [ ] **Step 5: Commit**

```bash
git add src/aicity/flight_proposals.py tests/test_flight_proposals.py
git commit -m "Flight School proposals may carry their source quote, and courses their hours"
```

---

### Task 2: Recommendation hours stored (migration 019)

**Files:**
- Create: `src/aicity/migrations/019_recommendation_hours.sql`
- Modify: `src/aicity/flight_store.py` (`_apply_recommendation`, `recommendations`)
- Test: `tests/test_flight_schema.py`, `tests/test_flight_store.py`

**Interfaces:**
- Consumes: Task 1's optional `hours` in the recommendation payload.
- Produces: column `fs_recommendations.hours REAL` (NULL or 0.25–500); `FlightStore.recommendations()` dicts gain `"hours": float | None`.

- [ ] **Step 1: Write the failing tests**

In `tests/test_flight_schema.py`: add `"hours": 6.0` to `GOOD["fs_recommendations"]` and a bad case `("fs_recommendations", {**GOOD["fs_recommendations"], "hours": 0.1})`.

In `tests/test_flight_store.py`:

```python
def test_recommendation_hours_are_kept(store):
    ids = propose(
        store,
        SKILL,
        item(
            "recommendation",
            skill="Design review",
            kind="course",
            title="Basics",
            provider="",
            url=None,
            price="",
            free=True,
            hours=6,
        ),
    )
    for pid in ids:
        store.decide(pid, "accept")
    assert [r["hours"] for r in store.recommendations()] == [6.0]


def test_recommendation_without_hours(store):
    ids = propose(
        store,
        SKILL,
        item(
            "recommendation",
            skill="Design review",
            kind="task",
            title="Practice",
            provider="",
            url=None,
            price="",
            free=True,
        ),
    )
    for pid in ids:
        store.decide(pid, "accept")
    assert [r["hours"] for r in store.recommendations()] == [None]
```

- [ ] **Step 2: Run them to see them fail**

Run: `.venv/bin/python -m pytest tests/test_flight_schema.py tests/test_flight_store.py -q`
Expected: FAIL (no column hours / KeyError 'hours').

- [ ] **Step 3: Implement**

Migration header comment in the style of 018 (what and why, one paragraph), then:

```sql
ALTER TABLE fs_recommendations ADD COLUMN hours REAL
    CHECK (hours IS NULL OR (hours >= 0.25 AND hours <= 500));
```

`_apply_recommendation` inserts `p.get("hours")`; `recommendations()` selects and returns it.

- [ ] **Step 4: Run the tests**

Run: `.venv/bin/python -m pytest tests/test_flight_schema.py tests/test_flight_store.py tests/test_db.py -q`
Expected: all PASS (`test_db` checks the schema version equals the number of migrations).

- [ ] **Step 5: Commit**

```bash
git add src/aicity/migrations/019_recommendation_hours.sql src/aicity/flight_store.py tests/test_flight_schema.py tests/test_flight_store.py
git commit -m "Course recommendations keep their hours (migration 019)"
```

---

### Task 3: Examples start as drafts; edit and mark ready

**Files:**
- Modify: `src/aicity/flight_store.py` (docstring line 8, `_apply_example`, new methods in a `# --- Examples` section)
- Test: `tests/test_flight_store.py` (update `test_accept_applies_each_kind`, `test_coverage_counts_each_competency_once`, `test_month_done_saves_progress_and_completes_the_todo` where they assume `ready`)

**Interfaces:**
- Produces:
  - `FlightStore.edit_example(example_id: int, situation: str, action: str, outcome: str) -> None`: each part stripped, 1 to `LIMITS[part]` characters (`FlightError` naming the part), status unchanged, `updated_at` stamped; `FlightNotFound("No example with that id.")`.
  - `FlightStore.set_example_status(example_id: int, status: str) -> None`: `status` in `("draft", "ready")` else `FlightError`; `FlightNotFound` as above; `updated_at` stamped.

- [ ] **Step 1: Write the failing tests**

```python
def test_an_accepted_example_is_a_draft_and_doesnt_count(store):
    [pid] = propose(store, EXAMPLE)
    store.decide(pid, "accept")
    assert [e["status"] for e in store.examples()] == ["draft"]
    assert store.coverage() == (0, 34)


def test_marking_an_example_ready_counts_it(store):
    [pid] = propose(store, EXAMPLE)
    store.decide(pid, "accept")
    [ex] = store.examples()
    store.set_example_status(ex["id"], "ready")
    assert store.coverage() == (1, 34)
    store.set_example_status(ex["id"], "draft")
    assert store.coverage() == (0, 34)


def test_editing_keeps_the_status(store):
    [pid] = propose(store, EXAMPLE)
    store.decide(pid, "accept")
    [ex] = store.examples()
    store.set_example_status(ex["id"], "ready")
    store.edit_example(ex["id"], " New S ", "I did more", "Better O")
    [after] = store.examples()
    assert (after["situation"], after["status"]) == ("New S", "ready")


def test_edit_limits_and_unknowns(store):
    [pid] = propose(store, EXAMPLE)
    store.decide(pid, "accept")
    [ex] = store.examples()
    with pytest.raises(FlightError, match="situation"):
        store.edit_example(ex["id"], "x" * 301, "I", "O")
    with pytest.raises(FlightError, match="outcome"):
        store.edit_example(ex["id"], "S", "I", " ")
    with pytest.raises(FlightError):
        store.set_example_status(ex["id"], "done")
    with pytest.raises(FlightNotFound):
        store.edit_example(999, "S", "I", "O")
    with pytest.raises(FlightNotFound):
        store.set_example_status(999, "ready")


def test_a_month_of_only_draft_examples_still_finishes(store, conn):
    [pid] = propose(store, EXAMPLE)
    store.decide(pid, "accept")
    row = conn.execute("SELECT competencies_ready, competencies_new FROM fs_progress").fetchone()
    assert row == (0, 0)
```

Update the three existing tests that expect `ready` after accepting: expect `draft`, and where a test needs ready coverage, call `store.set_example_status(..., "ready")` first.

- [ ] **Step 2: Run them to see them fail**

Run: `.venv/bin/python -m pytest tests/test_flight_store.py -q`
Expected: FAIL (status 'ready' / no attribute edit_example).

- [ ] **Step 3: Implement**

`_apply_example` inserts `'draft'`. Add the two methods (each one `_write` / `with_transaction` statement, `LIMITS` from `aicity.competencies`). Update the module docstring: "example -> a draft competency example (the owner marks it ready)".

- [ ] **Step 4: Run the tests**

Run: `.venv/bin/python -m pytest tests/test_flight_store.py tests/test_xp.py -q`
Expected: all PASS.

- [ ] **Step 5: Commit**

```bash
git add src/aicity/flight_store.py tests/test_flight_store.py
git commit -m "Accepted competency examples start as drafts; the owner marks them ready"
```

---

### Task 4: Helper commands, context and the model instructions

**Files:**
- Modify: `scripts/flight.py` (docstring, `_context_text`, three new commands, `_parser`)
- Modify: `.claude/skills/flight-log/SKILL.md` (steps 5, 7, 8)
- Modify: `src/aicity/flight_local.py` (`RULES`)
- Test: `tests/test_flight_cli.py`, `tests/test_flight_local.py`

**Interfaces:**
- Consumes: Task 3's `edit_example`, `set_example_status`; Task 1's fields.
- Produces (helper commands):
  - `flight.py examples` → one line per example: `"{id} {competency_id} {status} {month or '-'} S {len}/300 A {len}/1650 O {len}/300"` (lengths only, never the text).
  - `flight.py example-edit ID FILE` → FILE is JSON `{"situation", "action", "outcome"}`; prints `"Example {id}: edited."`.
  - `flight.py example-status ID draft|ready` → prints `"Example {id}: {status}."`.
  - `context` marks each competency `[ready]`, `[draft]` (has only draft examples) or `[empty]`.

- [ ] **Step 1: Write the failing tests** (in `tests/test_flight_cli.py`, using the existing `personal`, `run` and `write` helpers)

```python
def test_examples_list_mark_ready_and_edit(personal, tmp_path):
    # propose one example, accept it, then:
    out = run(["examples"])  # returns (code, stdout)
    assert out[0] == 0 and " draft " in out[1] and "S 1/300" in out[1]
    ex_id = out[1].split()[0]
    assert run(["example-status", ex_id, "ready"])[1].strip() == f"Example {ex_id}: ready."
    f = write(tmp_path, {"situation": "S2", "action": "I did", "outcome": "O2"}, "e.json")
    assert run(["example-edit", ex_id, str(f)])[1].strip() == f"Example {ex_id}: edited."
    assert " ready " in run(["examples"])[1]


def test_examples_never_print_the_text(personal):
    # accept an example whose action is "I wrote a unique sentence"
    assert "unique sentence" not in run(["examples"])[1]


def test_context_marks_draft_competencies(personal):
    # accept an example for 2.2 (draft): context shows "[draft] 2.2"
    assert "[draft] 2.2" in run(["context"])[1]


def test_example_commands_exit_2_on_bad_input(personal):
    assert run(["example-status", "999", "ready"])[0] == 2
```

In `tests/test_flight_local.py`: `test_rules_ask_for_source_and_hours` asserting `"source"` and `"hours"` appear in `RULES`.

(Match the real signatures of `run`/`write` in `test_flight_cli.py`; the asserts above show the expected outputs.)

- [ ] **Step 2: Run them to see them fail**

Run: `.venv/bin/python -m pytest tests/test_flight_cli.py tests/test_flight_local.py -q`
Expected: FAIL (invalid choice 'examples' / missing words).

- [ ] **Step 3: Implement**

Helper commands follow the existing `_decide` pattern (store errors become exit 2 through `main`). `RULES` gains: every proposal may include `"source"`: the exact words from the notes it came from (≤ 300 characters); recommendations may include `"hours"` (a number). `SKILL.md`: step 5 lists `source` on every kind and `hours` on recommendations ("copy the owner's words exactly; never invent a quote"); step 7 shows the quote under each proposal; step 8 says examples are saved as drafts and lists `flight.py examples` / `example-status ID ready` for when he decides one meets the standard.

- [ ] **Step 4: Run the tests**

Run: `.venv/bin/python -m pytest tests/test_flight_cli.py tests/test_flight_local.py -q`
Expected: all PASS.

- [ ] **Step 5: Commit**

```bash
git add scripts/flight.py .claude/skills/flight-log/SKILL.md src/aicity/flight_local.py tests/test_flight_cli.py tests/test_flight_local.py
git commit -m "Flight helper lists, edits and marks examples; the monthly run asks for quotes and hours"
```

---

### Task 5: Full checks and pull request

- [ ] **Step 1: Fresh run of every check**

```bash
find . -name __pycache__ -not -path "./.venv/*" -prune -exec rm -rf {} + ; rm -rf .pytest_cache
.venv/bin/python -m pytest -q
.venv/bin/ruff check . && .venv/bin/ruff format --check .
/usr/bin/python3 .claude/hooks/test_protect_data.py && /usr/bin/python3 .claude/hooks/test_format_file.py
gitleaks git --redact --config .gitleaks.toml .
# blocked words over every tracked file: the hook has no all-files mode, so use a scratch
# script (in the session scratch folder) that applies build_pattern(load_words(list_path()))
# from .githooks/blocked_words.py to each `git ls-files` file and prints file names only.
```
Expected: all tests pass; ruff clean; hook tests pass; gitleaks "no leaks found" over the full history; blocked words clean over every tracked file. (No frontend change in this step.)

- [ ] **Step 2: Try it for real on the Sample-free path**

`.venv/bin/python scripts/flight.py context | head -5` and `.venv/bin/python scripts/flight.py examples` against the Personal database (after `scripts/app.py update`, which applies migration 019). Expected: context prints, examples prints nothing or lengths only.

- [ ] **Step 3: Push the branch and open the pull request** (code-only description, ending with the generated-with line). After the owner merges: `scripts/app.py update`, quit and reopen the app.
