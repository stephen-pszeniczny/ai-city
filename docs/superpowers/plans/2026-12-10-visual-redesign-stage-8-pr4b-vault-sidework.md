# Stage 8 PR 4b: Vault Side work page Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans (the owner chose native execution for this stage) or superpowers:subagent-driven-development. Steps use checkbox (`- [ ]`) syntax.

**Goal:** Rebuild the Vault's Side work app in the kit (aurora glass, gold bars, hero, glass cards, no paragraphs), keeping every function it has today.

**Architecture:** Same data and mutations as `SideWorkPanel.tsx` (`getSideWork`, `addEntry`, `recordPayment`, `editPayment`, `archiveEntry`, `refreshRates`, `setManualRate`). Only the render layer changes: a hero with a received-share bar, three tiles, a glass "Log work" card, one glass card per pay group with a status chip, and a bonuses card. One small pure helper is tested; styles go in a new `sideWorkPage.css`. The file is split so the panel does not grow: forms move to `SideWorkForms.tsx`.

**Tech Stack:** React 19 + TypeScript, TanStack Query, kit in `frontend/src/ui/` (`Hero`, `Tile`, `GlassPanel`, `Chip`, `CountNumber`, `Skeleton`), `node:test` in `frontend/tests/`.

**Spec:** `docs/superpowers/specs/2026-12-10-visual-redesign-stage-8-vault-design.md` (Side work: same kit, no mockups; the Income page from PR 4a is the pattern: `frontend/src/vault/IncomePanel.tsx`, `incomePage.css`).

## Global Constraints
- No change to what is shown, stored or sent; counts-only badge; Touch ID gate (`VaultGate`) unchanged.
- Gold-to-ice bars (`CapsuleBar`/`Hero` follow the page's bar colour). No paragraphs, no emoji.
- Keep the wrapper class `sw` on the page root (the `.sw` and kit button/input styles in `vault.css` and `appsOnKit.css` are scoped to it); set `padding: 0` for the page like `.vincome.sw`.
- Never add project or task detail fields; the "Date only · no project details" chip stays.
- Money is integer cents; use `formatCad`, `formatMoney`, `formatDifference` from `./sideWork`.
- From `frontend/`: tests `npm test`, types `npm run typecheck`, build `npm run build`. Read every commit's output (blocked-words and gitleaks hooks). Real platform names never go in tracked files (use "Platform A").

## Review Focus
1. No logged work: "Nothing logged" shows as a short chip, not an empty frame.
2. Expected and received both 0: the hero bar is hidden, no "NaN%" or divide by zero.
3. Received above expected: the bar caps full, the label still tells the truth.
4. Rates pending / Bank of Canada unreachable: the manual-rate form still appears and saves.
5. A paid group, an overdue group and a "no pay schedule" group each show the right status chip, and Archive hides on paid groups.
(Also live: narrow window; Record payment, Add bonus or notes and Record bonus forms open in place and are styled; no button looks disabled.)

---

### Task 1: Received-share helper (pure)

**Files:**
- Modify: `frontend/src/vault/sideWork.ts`
- Test: `frontend/tests/sideWork.test.ts` (append)

**Interfaces:**
- Produces: `receivedShare(receivedCents: number, expectedCents: number): { value: number; label: string; percentText: string } | null` — total = received + still expected; `null` when total <= 0; `value = min(1, received/total)`; `percentText` = rounded percent of the same ratio (uncapped is impossible here, so equal to value); `label` = "Received of expected" wording: `"${formatCad(received)} of ${formatCad(total)}"`.
- Also produces `statusTone(status: GroupStatus): "good" | "warn" | "default"` — paid → good, overdue → warn, everything else default.

- [ ] **Step 1: Write failing tests** in `sideWork.test.ts`: `receivedShare(0, 0) === null`; `receivedShare(30000, 70000)` → value 0.3, percentText "30%", label "$300.00 of $1,000.00"; `receivedShare(50000, 0)` → value 1, "100%"; `statusTone` maps paid/overdue/waiting/no_schedule as above (read the real `GroupStatus` members from `api.ts` first and cover each).
- [ ] **Step 2: Run** `cd frontend && node --test tests/sideWork.test.ts` — expect FAIL (no export).
- [ ] **Step 3: Implement** both functions in `sideWork.ts`.
- [ ] **Step 4: Run** the same command — expect all PASS.
- [ ] **Step 5: Commit** `feat: received-share and status tone helpers for Side work`.

### Task 2: Split the forms out

**Files:**
- Create: `frontend/src/vault/SideWorkForms.tsx`
- Modify: `frontend/src/vault/SideWorkPanel.tsx`

**Interfaces:**
- Moves, unchanged in behaviour and props: `ManualRate`, `LogForm({ v: SideWorkView })`, `PaymentForm`, `EditPaymentForm`, `PaymentNote` into `SideWorkForms.tsx` and exports them; `KEY = ["sidework"]` is exported from there and imported by the panel.
- Consumes nothing new.

- [ ] **Step 1:** Move the five components and their constants (`OTHER`, `PLATFORM`) as-is; fix imports. No visual change yet.
- [ ] **Step 2: Run** `npm run typecheck && npm test` — expect clean, all passing (pure move).
- [ ] **Step 3: Commit** `refactor: move Side work forms into their own file`.

### Task 3: Side work page layout

**Files:**
- Create: `frontend/src/vault/sideWorkPage.css`
- Modify: `frontend/src/vault/SideWorkPanel.tsx`, `frontend/src/vault/SideWorkForms.tsx` (markup and class names only)
- Modify: `frontend/src/vault/vault.css` (delete `.sw-summary`, `.sw-tile*`, `.sw-groups`, `.sw-group*`, `.sw-pill*` rules once unused: `grep -rn` each class across `frontend/src` first, since Statements or gates may share some; keep anything still used)

**Interfaces:**
- Consumes: Task 1's `receivedShare`, `statusTone`; Task 2's exports; kit `Hero`, `Tile`, `GlassPanel`, `Chip`, `CountNumber`, `Skeleton`.
- Layout, top to bottom (wrapper `className="sw sidework"`):
  1. Top row like Income: `Hero title="Side work"`, `date` = current month name, `summary` = `Received ${formatCad(month_received)} · expected ${formatCad(still_expected)}`, `progress` from `receivedShare(...)` (omit when null), `days={[]}`; beside it two `Tile`s: "Still expected" and "Tax set-aside" (`CountNumber` values, percent line "N% of this year", "placeholder" `Chip`). "Rates pending" chip and the `ManualRate` form show under the hero only when `rates_pending` or rates failed.
  2. "Log work" `GlassPanel`: the existing form fields in a responsive grid (`repeat(auto-fit, minmax(170px, 1fr))`), the "Date only · no project details" `Chip`, Add button; errors stay in `sw-error`.
  3. "Pay" heading, then one `GlassPanel` per group: header row (company, period, status `Chip` with `statusTone`, payment window), entry rows (date, time × rate, role, expected amount, Archive link when not paid), footer (expected with "(estimate)" / "(some hours or rates missing)", received and difference in good or warn colour, or the Record payment button), `PaymentNote`, `PaymentForm` in place. Empty: a `Chip` "Nothing logged".
  4. "Bonuses and other income" `GlassPanel`: rows as today, Record bonus opens the form in place.
- Loading: `Skeleton lines={6}`; error: the existing `sw-note` text.

- [ ] **Step 1:** Rewrite the render per the layout above; behaviour, props and mutations unchanged. All class names `sidework__*` live in `sideWorkPage.css` (grid for the top row at `1.6fr 1fr 1fr`, wrapping under 900 px).
- [ ] **Step 2:** Delete dead CSS (see Files); `npm run typecheck && npm test && npm run build` — expect clean, all passing.
- [ ] **Step 3: Commit** `feat: Vault Side work page in the kit`.

### Task 4: Live check, review, PR

- [ ] **Step 1:** Run the dev app in Sample mode on a scratch data folder (`AICITY_DEV=1 AICITY_DATA_DIR=<scratch>` after `scripts/init_data_dir.py`; stop the installed app first with `scripts/app.py stop`, restart it afterwards with `scripts/app.py start`). Open the Vault, Side work: log an entry, record a payment, add bonus or notes, record a bonus, archive an entry; check the five Review Focus cases that the Sample data allows; narrow window; app switch under 400 ms; no button looks disabled.
- [ ] **Step 2:** Screenshots (Sample only). Fresh re-run: `npm test`, backend `pytest`, typecheck, build, gitleaks and blocked words. One fresh Opus whole-branch review (give it the Review Focus and the PR 4a review's lessons: scoped CSS selectors that stop matching when a wrapper class changes, and dangling selectors left by deletions); fix Important findings with a failing test first where logic is involved.
- [ ] **Step 3:** `graphify update .`; push; open the PR (code-only description); merge only when the owner says so, then update the app.
