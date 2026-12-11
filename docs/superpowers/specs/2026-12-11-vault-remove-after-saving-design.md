# Vault: remove after saving (design)

Owner rule (2026-12-11): whenever a value is input there is always a way to cancel or undo adding it, because duplicates creep in. The front end already has Cancel on every form and an Undo toast for log entries and typed-in main-job pay (PRs #83 to #85). This adds the missing backend and the matching Undo for: a recorded side-work payment (pay), a recorded bonus or other income, and a confirmed statement import.

## Goals
- Remove a recorded side-work payment: its entries become unpaid again; the money row stays on file, marked removed.
- Remove a recorded bonus or other income.
- Undo the most recent statement import as a whole, so the same statement can be uploaded again with no "already imported" block.
- Undo toasts on Record payment, Record bonus and Confirm import; a plain "Remove" link on payment and bonus rows (with a confirm) for later.

## Non-goals / anti-goals
- No hard deletes anywhere (the project's rule: money history stays; DB triggers forbid deletes). Removed rows are marked, left out of every list and total, and stay in backups.
- No removal of a payment that a statement deposit proved: it can only go with its import.
- No undo of older imports (only the latest), no undo of edits, no change to Sample or Personal data separation.
- Failure even if it works: a removal that leaves a total wrong, frees the "already imported" guard for a still-live deposit, or loses the typed-in pay's original amount.

## Behaviour
1. **Payment or bonus remove** (`POST /payments/{id}/remove`, Vault key required like every Vault route): refused if the payment has a `deposit_id` (message: remove the import) or is already removed; otherwise mark `archived_at`, and for a pay clear `payment_id` on its entries (they show as unpaid again). Totals, set-aside, Income and the Side work view skip removed payments.
2. **Import undo** (`POST /api/vault/statements/{id}/undo`): only the newest import that is not undone; in one transaction, for every deposit of the import:
   - a side-work payment the import created is marked removed (entries freed); a typed-in payment the import only linked is unlinked (`deposit_id` cleared) and stays;
   - a main-job pay the import created is archived; a typed-in pay the import confirmed gets its original typed net back and is unconfirmed;
   - the deposit's `row_key` is replaced by a unique placeholder of the same length (deposits are never deleted and the key is UNIQUE), so re-uploading the statement imports those rows again; the import is marked `undone_at` and left out of Past imports.
3. All refusals are clear one-line messages; each undo and remove is atomic and covered by tests, including: undo then re-import gives the same rows; undo restores a linked pay's typed net; remove frees entries to be archived or paid again; a deposit-linked payment cannot be removed alone; only the latest import can be undone.

## Constraints
- Migration 021: `side_work_payments.archived_at`; `main_job_payments.typed_net_cents` (set when a deposit confirms a typed-in pay, so undo can restore it) and `created_by_import` flags as the builder judges simplest to tell "created" from "linked"; `statement_imports.undone_at`.
- Remove stays Vault-locked, Mac-only, counts-only badge unchanged; settings, Sample data and tests stay free of real names and amounts.
- Existing data (ruling made while planning): only imports made after the migration can be undone (`undoable`). Older imports can't tell pay the import created from pay it only confirmed, so they show no Undo. The seeded Sample import is also not undoable.

## Approaches
1. **Mark and free (chosen):** soft `archived_at` / `undone_at` columns plus a placeholder row key. Keeps the never-delete rule and the audit trail; needs one migration and filters in the views.
2. Hard delete rows: simplest queries, but the triggers forbid it and it loses history; rejected.
3. Compensating negative entries (a reversal payment): keeps a ledger but clutters Income and Side work with offsetting rows; rejected.

## Left to the builder
Exact column names beyond those above, the endpoint paths for Remove on payments if the router style suggests otherwise, the wording of refusals, and the Remove-link and confirm design on the pages (match the Income and Side work cards).

## Size
A project: one PR with backend (migration, store methods, routes, tests) first, then the front-end Undo toasts and Remove links. Plan to follow.
