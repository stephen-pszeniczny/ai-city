# Stage 8 PR 4c: Vault Statements page Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans (native execution, the owner's choice for this stage). Steps use checkbox (`- [ ]`) syntax.

**Goal:** Rebuild the Vault's Statements app in the kit (aurora glass, gold buttons, hero, glass cards, chips), keeping every function: upload a chequing CSV, review the proposals, confirm once.

**Architecture:** Logic, state and the confirm mutation stay as they are in `StatementsPanel.tsx`. The render layer changes: an upload view (hero, import card, past-imports card) and a review view (hero with counts, one glass card per deposit grouped by section, a confirm bar). Review moves to `StatementsReview.tsx` so neither file is large; two small pure helpers for the count lines are tested. Styles in `statementsPage.css`. Last Vault PR: the `.sw-group*`, `.sw-pill*`, `.st-*` and unused `.sw-log` / `.sw-group__foot` rules are deleted once nothing uses them.

**Tech Stack:** React 19 + TypeScript, TanStack Query, kit in `frontend/src/ui/` (`Hero`, `GlassPanel`, `Chip`, `Skeleton`), `node:test`.

**Spec:** `docs/superpowers/specs/2026-12-10-visual-redesign-stage-8-vault-design.md`; patterns: `IncomePanel.tsx`/`incomePage.css`, `SideWorkPanel.tsx`/`sideWorkPage.css` (PRs 4a, 4b).

## Global Constraints
- No change to what is stored, shown or sent: nothing stored until "Confirm import"; the file is never kept; spending rows only counted; Touch ID gate (`VaultGate`) unchanged; counts-only badge.
- Root keeps class `sw` with `padding: 0` for the page (`.sw` and `.window__pane .sw ...` kit styles are scoped to it). Gold buttons need `.window__pane .sw button.<class>:not(.x)` specificity (a kit rule overrides plain classes).
- No paragraphs, no emoji. Keep every existing tooltip text (wrap `Chip` in `<span title=...>`).
- Sample data only; real platform and employer names never in tracked files (use "Platform A").
- From `frontend/`: `npm test`, `npm run typecheck`, `npm run build`. Read every commit's output.

## Review Focus
1. "All already imported" (nothing new): shows a short chip and a Back button, no Confirm.
2. A platform deposit with no match ("No match: choose") shows the warn chip and defaults to Skip.
3. Linking a typed-in pay with a different amount still shows the "The statement says X; you typed Y" note.
4. Non-CAD rows skipped count appears only when above 0.
5. A failed read or confirm shows the error as an alert and keeps the review on screen.

---

### Task 1: Count-line helpers (pure)

**Files:** Modify `frontend/src/vault/income.ts`; test in `frontend/tests/income.test.ts` (append).

**Produces:**
- `reviewCounts(p: { already_imported: number; spending: number; other_currency: number }): string` — `"N already imported · M spending rows ignored"` plus `" · K non-CAD rows skipped"` only when K > 0.
- `importedSummary(r: { kept: number; duplicates: number; skipped: number }): string` — `"Imported: K kept, D already imported, S skipped."` (the exact sentence used today).

- [ ] **Step 1:** Failing tests: both helpers with and without the non-CAD part; zero counts.
- [ ] **Step 2:** `cd frontend && node --test tests/income.test.ts` — expect FAIL (no export).
- [ ] **Step 3:** Implement in `income.ts`; run again — expect PASS.
- [ ] **Step 4:** Commit `feat: count-line helpers for the Statements page`.

### Task 2: Move Review out and restyle both views

**Files:** Create `StatementsReview.tsx`, `statementsPage.css`; modify `StatementsPanel.tsx`.

**Interfaces:** `export function Review({ preview, onCancel, onDone }: { preview: StatementPreview; onCancel: () => void; onDone: (summary: string) => void })` — same props and behaviour as today; the panel imports it.

- Upload view: `Hero title="Statements"` (days empty) with chip "Income only · file not kept" (tooltip kept); an "Import a statement" glass card: the file chooser as a gold button (label wrapping the hidden input, keyboard focusable via `:focus-within`), "Try a sample statement" (Sample mode only), "Reading…" as a chip, errors in `sw-error role="alert"`, the done message as a good `Chip role="status"` using `importedSummary`; a "Past imports" glass card with one row per import (date range, "N kept" chip, dim counts) or a chip "None imported yet"; loading uses `Skeleton`.
- Review view: `Hero title="Review"` `date` = the date range, summary = `reviewCounts(preview)`; chip "All already imported" when nothing new; one glass card per section (Main-job pay, Side-work deposits, Other money in) with its tooltip chip; one inner glass row per deposit (day, amount, chips: match note, "No match: choose" warn, "check the amount") with the same selects, inputs and checkbox as today in a responsive grid (`repeat(auto-fit, minmax(190px, 1fr))`, notes spanning full width); a bottom bar with a gold "Confirm import" (hidden when nothing new), a "Cancel"/"Back" link and the error.
- Section headings keep their `aria-labelledby` ids (`rv-main`, `rv-side`, `rv-other`, `st-upload`, `st-history`).

- [ ] **Step 1:** Create `StatementsReview.tsx` by moving `Review` and its types; replace the count line with `reviewCounts` and the success text with `importedSummary`.
- [ ] **Step 2:** Rewrite both views per above; all new class names `statements__*` in `statementsPage.css` (gold button rule with the specificity noted in Global Constraints).
- [ ] **Step 3:** Delete dead CSS (grep every class across `frontend/src` first): `.sw-groups`, `.sw-group*`, `.sw-pill*`, `.st-*`, `.sw-log`, and the matching `.window__pane .sw-group*` rules in `desktop/appsOnKit.css`; re-read each deletion site for dangling selectors.
- [ ] **Step 4:** `npm run typecheck && npm test && npm run build` — expect clean.
- [ ] **Step 5:** Commit `feat: Vault Statements page in the kit`.

### Task 3: Cancel and Undo on the Vault's add forms (owner request, 2026-12-11)

Rule from the owner: whenever a value is input, there is always a way to cancel or undo adding it, because duplicates creep in. Scope chosen: front-end now, backend later. Only log entries and typed-in main-job pay can be removed today (`archiveEntry`, `archiveMainJob`), so those get an Undo toast; recorded payments, bonuses and statement imports get Cancel before saving only, and a follow-up PR adds remove for them.

**Files:** Modify `frontend/src/vault/SideWorkForms.tsx` (LogForm), `frontend/src/vault/IncomePanel.tsx` (MainJobPays/AddPay), `frontend/src/vault/StatementsReview.tsx` (already has Cancel/Back; check it is always visible).

**Interfaces:** Consumes `useUndoToast()` from `../ui/KitMotion` (`show(message, onUndo)`, `node`), `addEntry` (returns the new `SideWorkEntry` with `id`), `archiveEntry(id)`, `addMainJob` (returns `MainJobPay` with `id`), `archiveMainJob(id)`.

- [ ] **Step 1:** `LogForm`: after a successful Add, `show("Work logged", () => archiveEntry(entry.id).then(refetch))` and render `{undo.node}` inside the form card; add a "Clear" link button that resets the fields (the form stays open, so Cancel means clearing).
- [ ] **Step 2:** Income `MainJobPays`: own the toast hook (the add form unmounts on success); `AddPay` gets `onAdded(pay: MainJobPay)`; Undo calls `archiveMainJob(pay.id)` then refetches. Show the toast under the Main-job pay heading.
- [ ] **Step 3:** Confirm every other add or edit form shows a visible Cancel while open (`PaymentForm`, `EditPaymentForm`, pay edit form, Statements review); fix any that do not.
- [ ] **Step 4:** `npm run typecheck && npm test && npm run build`. Live check in Task 4: add an entry then Undo (it disappears from the Pay list, no duplicate); add main-job pay then Undo; Clear and Cancel work.
- [ ] **Step 5:** Commit `feat: Cancel and Undo on the Vault's add forms`.

### Task 4: Live check, review, PR

- [ ] **Step 1:** (Include Task 3's Undo and Cancel checks.) Dev app in Sample mode on a scratch data folder (stop the installed app first with `scripts/app.py stop`, restart with `scripts/app.py start` afterwards). Use "Try a sample statement": review all three sections, change a dropdown, tick "Add as side income", confirm; check Past imports, a second import showing "All already imported", the error path if reachable, narrow window, no button looks disabled, switch time under 400 ms.
- [ ] **Step 2:** Fresh re-run (frontend, backend `pytest`, typecheck, build, gitleaks, blocked words); one fresh Opus whole-branch review with the Review Focus and the earlier lessons (wrapper-scoped CSS, dangling selectors after deletions, specificity fights with `appsOnKit.css`, removed tooltips and labels); fix Important findings (failing test first when logic).
- [ ] **Step 3:** `graphify update .`; push; open the PR (code-only description); merge only when the owner says so; then update the app and write the handoff note for the session.
