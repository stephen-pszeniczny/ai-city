# Vault: remove after saving Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans (native execution, the owner's choice) or superpowers:subagent-driven-development. Steps use checkbox (`- [ ]`) syntax.

**Goal:** Let the owner remove a recorded side-work payment or bonus, and undo the latest statement import, with Undo toasts and Remove links on the Vault pages, so duplicates can always be taken back.

**Architecture:** Soft removal only (the database forbids deletes): new `archived_at` / `undone_at` marks, filters in every list and total, and a placeholder `row_key` on an undone import's deposits so the statement can be uploaded again. Store methods hold the logic (atomic, tested), thin routes expose it, the pages call it through the existing `runUndo` helper.

**Tech Stack:** Python 3.13, FastAPI, SQLite (numbered SQL migrations), pytest; React 19 + TypeScript, TanStack Query, `node:test`.

**Spec:** `docs/superpowers/specs/2026-12-11-vault-remove-after-saving-design.md`. Refinement made while planning (ruling): only imports made after this migration can be undone (flag `undoable`); older imports cannot tell "created by the import" from "linked by the import", so they are shown without an Undo.

## Global Constraints
- Never delete rows (triggers `side_work_payments_never_deleted`, `deposits_never_deleted`, `statement_imports_never_deleted`, `main_job_pay_never_deleted` stay). Removed rows are marked and filtered out of every list and total.
- Every remove and undo is one transaction (`with_transaction(..., immediate=True)`), Vault key required like the neighbouring routes, one-line refusal messages.
- Tests use invented data only; no real names or amounts in tracked files (platform "Platform A", employer "Day job").
- Run from repo root: `.venv/bin/python -m pytest -q` (backend), from `frontend/`: `npm test`, `npm run typecheck`, `npm run build`. Read every commit's output (gitleaks and blocked words).
- Money is integer cents; Sample and Personal databases stay separate.

## Review Focus
1. Undo an import, then upload the same statement again: the same rows are offered and import again (no "already imported").
2. Undoing an import that confirmed a typed-in main-job pay restores its original typed net and leaves it unconfirmed and editable; undoing one that linked a typed-in side-work payment unlinks it and keeps it.
3. A removed payment, bonus or undone import changes nothing in Income totals, month bars, set-aside, the Side work view, the belt badge counts and XP counts.
4. Removing a "pay" payment frees its entries: they can be archived, edited or paid again; a deposit-linked payment cannot be removed alone; the same remove or undo twice is refused cleanly; only the newest not-undone import can be undone.
5. A statement imported before this migration shows no Undo and the endpoint refuses it with a clear message.

---

### Task 1: Migration 021 and schema test

**Files:**
- Create: `src/aicity/migrations/021_remove_after_saving.sql`
- Test: `tests/test_remove_schema.py`

**Produces (columns):** `side_work_payments.archived_at TEXT NULL` (same CHECK format as `main_job_payments.archived_at`), `side_work_payments.linked_by_import INTEGER NOT NULL DEFAULT 0 CHECK (linked_by_import IN (0,1))`, `main_job_payments.typed_net_cents INTEGER NULL CHECK (typed_net_cents IS NULL OR typed_net_cents BETWEEN 1 AND 100000000)`, `statement_imports.undone_at TEXT NULL` (same format), `statement_imports.undoable INTEGER NOT NULL DEFAULT 0 CHECK (undoable IN (0,1))`.

- [ ] **Step 1:** Failing test (style of `tests/test_jobs_schema.py`): migrate a database to 20, insert a payment, a main-job pay and an import, migrate to 21, assert the five columns exist, old rows read the defaults (`archived_at` NULL, `linked_by_import` 0, `typed_net_cents` NULL, `undoable` 0, `undone_at` NULL), and a malformed `archived_at` is rejected.
- [ ] **Step 2:** `.venv/bin/python -m pytest tests/test_remove_schema.py -q` — expect FAIL (no migration 21).
- [ ] **Step 3:** Write the migration (comment header in the style of 008). Run again — expect PASS; run `tests/test_side_work_schema.py tests/test_income_schema.py` to confirm nothing else broke.
- [ ] **Step 4:** Commit `feat: migration for removing payments and undoing imports`.

### Task 2: Remove a recorded payment (SideWorkStore)

**Files:** Modify `src/aicity/side_work.py`; test in `tests/test_side_work.py` (append, same fixtures).

**Interfaces:**
- `Payment` gains `archived: bool = False` (read from `archived_at`), `linked_by_import: bool = False`; `_PAYMENT_COLUMNS` and `_payment()` updated.
- `SideWorkStore.payments()` excludes removed payments; `_get_payment` still finds them.
- `SideWorkStore.remove_payment(payment_id: int) -> Payment` — refuses (`SideWorkConflict`) when already removed ("That payment is already removed.") or when `deposit_id` is set ("A statement confirmed this payment: undo the import instead."); else sets `archived_at`, and for kind `pay` sets `payment_id = NULL` on its entries.
- `edit_payment`, `set_payment_rate` and `link_deposit` refuse a removed payment (`SideWorkConflict`); `link_deposit` also sets `linked_by_import = 1`.
- `SideWorkStore.unlink_deposit(payment_id: int) -> Payment` — clears `deposit_id` and `linked_by_import` (used by import undo; refuses unless `linked_by_import`).

- [ ] **Step 1:** Failing tests: remove a pay payment frees its entries (entries unpaid; one can then be archived and another paid again); remove a bonus; removed payment absent from `payments()`; second remove refused; deposit-linked payment refused; edit and rate on a removed payment refused; `unlink_deposit` restores a linked payment to hand-typed and is refused for a non-linked one.
- [ ] **Step 2:** Run `tests/test_side_work.py -k "remove or unlink"` — expect FAIL.
- [ ] **Step 3:** Implement as specified (one transaction each). Run the same — expect PASS, then the whole file.
- [ ] **Step 4:** Commit `feat: remove a recorded payment or bonus`.

### Task 3: Removed payments leave every view and count

**Files:** Modify `src/aicity/xp.py:223-225` (count only `archived_at IS NULL` payments), and any query found by `grep -rn "side_work_payments" src/aicity` outside the store; test in `tests/test_side_work.py` / `tests/test_income_view.py`.

- [ ] **Step 1:** Failing tests: after `remove_payment`, `side_work_view` (received this month, still expected, set-aside, groups) and the income view (month, year, by-source, platforms) equal what they were before the payment was recorded; the XP deposit-payment count drops accordingly.
- [ ] **Step 2:** Run those tests — expect FAIL where a raw query still counts removed rows.
- [ ] **Step 3:** Add the `archived_at IS NULL` filters. Run — expect PASS; then full `tests/test_income_view.py tests/test_xp*.py`.
- [ ] **Step 4:** Commit `fix: removed payments are left out of totals and XP`.

### Task 4: Undo the latest statement import

**Files:** Modify `src/aicity/income.py`, `src/aicity/statement_import.py`; test in `tests/test_income.py` and a new `tests/test_statement_undo.py`.

**Interfaces:**
- `IncomeStore.record_import(...)` sets `undoable = 1`. `link_main_job_pay` also stores `typed_net_cents` = the pay's net before it is overwritten.
- `IncomeStore.list_imports()` rows gain `undone` filtering (undone imports left out) and `can_undo: bool` (true only for the newest not-undone import with `undoable = 1`).
- `IncomeStore.unlink_main_job_pay(pay_id: int) -> None` — restores `net_cents = typed_net_cents`, clears `deposit_id` and `typed_net_cents`.
- `undo_import(conn: sqlite3.Connection, side: SideWorkStore, income: IncomeStore, import_id: int) -> dict` in `statement_import.py` returning `{"removed": n}`: one transaction; refuses (`ImportConflict`, one-line messages) when the import is unknown, already undone, not `undoable` ("This import was made before undo existed."), or not the newest not-undone import. For each deposit of the import: a side payment with `linked_by_import` is unlinked, any other deposit-linked side payment is removed; a main-job pay with `typed_net_cents` is unlinked (typed net restored), any other deposit-linked main-job pay is archived; then the deposit's `row_key` becomes `sha256(f"undone:{deposit_id}:{row_key}").hexdigest()` (64 chars, unique) and the import gets `undone_at`.

- [ ] **Step 1:** Failing tests, built on the worked example in `tests/test_statement_routes.py` (fixtures: use or import its helpers): (a) undo, then preview the same CSV again: every row is offered again and confirming again gives the original counts; (b) a typed-in main-job pay confirmed by the import is back to its typed net, unconfirmed, and can be edited or archived; (c) a typed-in side payment linked by the import survives, unlinked; (d) payments and pays the import created are removed and gone from totals; (e) refused: unknown id, second undo, an older import while a newer one exists, an import with `undoable = 0`; (f) `list_imports` hides undone imports and marks `can_undo` only on the newest.
- [ ] **Step 2:** Run `tests/test_statement_undo.py tests/test_income.py -k "undo or unlink or typed_net"` — expect FAIL.
- [ ] **Step 3:** Implement as specified. Run — expect PASS; then `tests/test_statement_routes.py tests/test_income.py`.
- [ ] **Step 4:** Commit `feat: undo the latest statement import`.

### Task 5: Routes

**Files:** Modify `src/aicity/vault_routes.py`; test in `tests/test_vault_routes.py` and `tests/test_statement_routes.py` (append).

**Interfaces:**
- `POST /api/vault/side-work/payments/{payment_id}/remove` → the payment JSON (with `"archived": true`), same lock and error mapping as `create_payment`.
- `POST /api/vault/statements/{import_id}/undo` → `{"removed": n}`; `GET /api/vault/statements` rows gain `can_undo`.
- `POST /payments` already returns the payment JSON; confirm it includes `id`; `POST /api/vault/statements/confirm` already returns `import_id` (keep).

- [ ] **Step 1:** Failing route tests: remove needs the Vault key (403 locked like the neighbours), 404 unknown id, 409 deposit-linked, happy path; undo happy path then `GET` shows the import gone and the same CSV previews again; undo of a non-latest import is 409 with the message; `can_undo` flags.
- [ ] **Step 2:** Run those tests — expect FAIL (404 route).
- [ ] **Step 3:** Add the two routes and the `can_undo` field. Run — expect PASS; then the full backend suite `.venv/bin/python -m pytest -q` — expect all passing.
- [ ] **Step 4:** Commit `feat: remove-payment and undo-import routes`.

### Task 6: Pages (front end)

**Files:** Modify `frontend/src/api.ts`, `frontend/src/vault/SideWorkForms.tsx` (PaymentForm), `frontend/src/vault/SideWorkPanel.tsx` (payment footer and bonus rows), `frontend/src/vault/StatementsPanel.tsx`, `frontend/src/vault/StatementsReview.tsx`, CSS in the existing page files; test `frontend/tests/undo.test.ts` is unchanged (helper reused).

**Interfaces:**
- `api.ts`: `removePayment(id: number)` → `vault("POST", `/payments/${id}/remove`)`; `undoStatement(id: number)` → `vaultAt("POST", `/api/vault/statements/${id}/undo`)`; `recordPayment` returns the created payment (type with `id`); `StatementImport` gains `can_undo: boolean`; `confirmStatement` result type includes `import_id`.
- Pages: after Record payment or Record bonus succeeds, an Undo toast (`useUndoToast`, `runUndo`) calls `removePayment(id)` then refetches `["sidework"]` and `["income"]`; payment footers and bonus rows get a quiet "Remove" link (only when the payment has no deposit) that asks `window.confirm` first and calls the same; after Confirm import succeeds the Statements page shows an Undo toast calling `undoStatement(import_id)` then invalidates all queries, and the newest Past imports row shows an "Undo import" link when `can_undo`; undo failures show `Couldn't undo: <reason>` as in PR 4c.

- [ ] **Step 1:** Implement per the interfaces (toasts live in components that stay mounted: the panel, not the form that unmounts on success). `npm run typecheck && npm test && npm run build` — expect clean.
- [ ] **Step 2:** Commit `feat: Undo and Remove for payments, bonuses and imports on the Vault pages`.

### Task 7: Live check, review, PR

- [ ] **Step 1:** Dev app in Sample mode on a scratch data folder (stop the installed app first with `scripts/app.py stop`, run `AICITY_DEV=1 AICITY_DATA_DIR=<scratch>` after `scripts/init_data_dir.py`, restart the app with `scripts/app.py start` afterwards): record a payment then Undo; record a bonus then Remove; "Try a sample statement", Confirm import, Undo import, confirm Past imports and totals are back, upload the sample again and confirm it offers every row; check the refusal messages; narrow window.
- [ ] **Step 2:** Fresh re-run (`pytest`, `npm test`, typecheck, build, gitleaks, blocked words); one fresh Opus whole-branch review given the Review Focus and the earlier lessons (dangling CSS, specificity fights, silently swallowed errors); fix Important findings test-first.
- [ ] **Step 3:** `graphify update .`; push; open the PR (code-only description); merge only when the owner says so; then update the app and add the changes to the handoff note.
