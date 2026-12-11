# Stage 8 PR 4a: Vault Income page and Touch ID step Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Rebuild the Vault's Income app as layout B ("Months first") and restyle the Touch ID lock in the kit's glass, with gold bars.

**Architecture:** Income keeps its data (`getIncome`, `IncomeView`) and its pay form logic; only the layout changes. The SVG chart becomes an HTML/CSS month chart driven by one pure layout function (tested). The lock screen is restyled in place, so Opportunity Office's and Flight School's gates (which reuse it) get the same look.

**Tech Stack:** React 19 + TypeScript, TanStack Query, the kit in `frontend/src/ui/` (`Hero`, `Tile`, `GlassPanel`, `CapsuleBar`, `MaskedRow`, `CountNumber`, `Chip`), `node:test` in `frontend/tests/`.

**Spec:** `docs/superpowers/specs/2026-12-10-visual-redesign-stage-8-vault-design.md` (mockup: `docs/superpowers/mockups/2026-12-10-stage-8/1-vault-income.html`, option B). Parent: `2026-12-08-visual-redesign-stage-8-design.md`.

## Global Constraints
- Local only; no change to what is shown, stored or sent; badge stays counts only; Touch ID once per app session, before the dive.
- Gold-to-ice bars in the Vault (`--bar-gold`; the page already sets `--page-bar`). Use `CapsuleBar` with no `tone` so it follows the page.
- No paragraphs; no emoji on pages (the lock's old 🔒 goes; use the kit icon set in `ui/icons.tsx`).
- Responses under 400 ms; motion respects reduced motion (kit pieces already do).
- Sample data only in screenshots; nothing personal in tracked files. Money is integer cents; format with `formatCad` / `wholeDollars`.
- Run from `frontend/`: tests `npm test`, types `npm run typecheck`, build `npm run build`. Commit output must be read (blocked-words/gitleaks hooks).

## Review Focus
1. A month with `total_cents` 0, or no months at all: chart shows empty bars and labels, no NaN heights or crash.
2. `goal_cents` 0: no goal line; hero says "No goal set"; bars still scale.
3. A month far above goal: bars scale to the tallest thing, none overflows the panel.
4. Zero platforms / zero main-job pay: carousel and pay rows show a short empty state, not an empty frame.
5. A sources list that changes between months (a platform appears mid-way): colours stay stable per source across all months.
(Also checked live: narrow window, `gross_missing` chip, lock reappearing after a "locked" answer.)

---

### Task 1: Chart layout and colours (pure)

**Files:**
- Create: `frontend/src/vault/incomeChart.ts`
- Test: `frontend/tests/incomeChart.test.ts`

**Interfaces:**
- Consumes: `stackSegments`, `monthLines`, `formatMonth` from `./income.ts`.
- Produces:
  - `sourceColour(key: string, allKeys: readonly string[]): string` — `main_job` "#e8c46a"; `extra` "#7fd8a4"; other keys take, in order of their position among the non-reserved keys, `["#5b8bff", "#c58aff", "#ff9f7a", "#4fd1c5"]` (wraps).
  - `chartLayout(months: {month:string; by_source:{key:string;cents:number}[]; total_cents:number}[], goalCents: number, height: number): { goalFromTop: number | null; bars: { month: string; label: string; totalCents: number; segments: {key:string; y:number; h:number}[] }[] }` — scale = `max(goalCents, ...totals, 1) * 1.08`; `goalFromTop` is the goal line's distance from the top of the chart area (`height - goalCents/scale*height`), `null` when `goalCents <= 0`; `label` = `formatMonth(month)`; segments from `stackSegments(by_source, scale, height)`.

- [ ] **Step 1: Write failing tests** in `incomeChart.test.ts`: (a) `sourceColour` gives main job and extra their fixed colours and the same platform the same colour regardless of month order (call with the full key list); (b) `chartLayout` with goal 750000, one month of 300000 main + 100000 platform at height 200: scale is 810000, `goalFromTop` ≈ `200 - 750000/810000*200`, segments heights match `stackSegments`; (c) goal 0 gives `goalFromTop === null`; (d) empty `months` gives `bars: []` without throwing; (e) a month of 0 gives segments of height 0 and no NaN (`Number.isFinite` on every y/h).
- [ ] **Step 2: Run** `cd frontend && node --test tests/incomeChart.test.ts` — expect FAIL (module not found).
- [ ] **Step 3: Implement** both functions in `incomeChart.ts` as specified.
- [ ] **Step 4: Run** the same command — expect all PASS.
- [ ] **Step 5: Commit** `feat: pure layout and colours for the Vault month chart`.

### Task 2: Month chart component

**Files:**
- Create: `frontend/src/vault/MonthsChart.tsx`
- Modify: `frontend/src/vault/charts.tsx` (delete the file once nothing imports it)

**Interfaces:**
- Consumes: Task 1's `chartLayout`, `sourceColour`; `monthLines`, `wholeDollars` from `./income.ts`; `IncomeView["months"]` from `../api`.
- Produces: `export function MonthsChart({ months, goalCents }: { months: IncomeView["months"]; goalCents: number })` — one column per month: total above (`wholeDollars`, `num` class), a rounded stack of segments (gold/blue/etc. via `sourceColour`, soft top shine, `title` tooltip "Name: $x"), month label below with the per-source amount lines in their colours and bracketed total (from `monthLines`); the current (last) month's label in gold; dashed gold goal line across the plot labelled "goal $7,500" (`formatCad`) when `goalFromTop !== null`; a legend row of coloured dots with source names; wrapper `role="img"` with an `aria-label` like the old chart's.

- [ ] **Step 1: Implement** `MonthsChart` in `MonthsChart.tsx` using plain HTML + inline heights from `chartLayout(months, goalCents, PLOT_HEIGHT)` (a constant 260). Styles go in the new `incomePage.css` (Task 3 creates it; add the `.vchart*` rules there).
- [ ] **Step 2: Verify** `npm run typecheck` passes (after Task 3 removes the old import, delete `charts.tsx`).
- [ ] **Step 3: Commit** `feat: Vault month chart in HTML with gold glass look` (after Task 3 so the tree builds, or together with it).

### Task 3: Income page layout B

**Files:**
- Create: `frontend/src/vault/incomePage.css`
- Modify: `frontend/src/vault/IncomePanel.tsx` (rewrite `Income`, `ThisMonth`, `Platforms`, `MainJobPays` render; keep `AddPay`, `PayRow`, `PayForm`, `valuesOf` and their mutations untouched)
- Modify: `frontend/src/vault/vault.css` (delete the `.in-chart*`, `.in-legend*`, `.in-goal`, `.in-bar`, `.in-row`, `.in-chipline` rules once unused; keep `.sw-*` — Side work and the gates still use them)
- Delete: `frontend/src/vault/charts.tsx`

**Interfaces:**
- Consumes: `Hero` (use `title="Income"`, `date` = the month name via `formatMonth(v.month.month)`, `summary` = `${formatCad(gross)} of ${formatCad(goal)}`, `progress={{value: progress.fill, label: progress.label}}`, `days={[]}`), `Tile` (Monthly Net, Annual Gross, Tax Set Aside), `CountNumber` for the three tile values (format with `formatCad`), `GlassPanel`, `MaskedRow`, `Chip`, `CheckRow` (pay rows), `Skeleton` (loading), `MonthsChart`.
- Layout, top to bottom: a top row (Hero flexing, three Tiles beside it; "gross missing" and "placeholder" as `Chip`s; employer contributions as a small line in the Net tile when > 0, "not in the goal"); the `MonthsChart` in a `GlassPanel` filling the remaining height with the heading "Last 6 months"; a `MaskedRow` of platform cards (name, hours, received, rate or "—"); a "Main-job pay" `GlassPanel` listing the latest 3 rows (`CheckRow` icon `dollar`, name = formatted day, subline = status from `payStatus`, kind chip = amount) with "Add pay" and "Show all" revealing the rest; the add/edit form opens in place as today.
- Empty states: no platforms → carousel omitted; no main-job pay → one `Chip` "No main-job pay yet" beside "Add pay".

- [ ] **Step 1:** Replace the loading and error returns with `Skeleton` and the existing error text (`errorText`).
- [ ] **Step 2:** Rewrite the render per the layout above; page wrapper class `vincome`, rules in `incomePage.css` (grid: top row `grid-template-columns: 1.6fr repeat(3, 1fr)`; below 900 px the tiles wrap under the hero).
- [ ] **Step 3:** Write `.vchart*` rules and carousel card rules in `incomePage.css`, using kit tokens (`--bar-gold`, glass variables from `ui/kit.css`), no new fonts.
- [ ] **Step 4:** Delete `charts.tsx` and the dead `.in-*` rules from `vault.css`; `grep -rn "in-chart\|in-legend\|in-bar\|in-goal\|in-row\|in-chipline" frontend/src` must return nothing.
- [ ] **Step 5: Run** `npm run typecheck && npm test && npm run build` — expect clean and all tests passing.
- [ ] **Step 6: Commit** `feat: Vault Income page in the kit (months-first layout)`.

### Task 4: Touch ID step in glass

**Files:**
- Modify: `frontend/src/vault/VaultLockScreen.tsx`, `frontend/src/vault/vault.css` (the `.sw-lock*` rules)
- Check: `frontend/src/jobs/JobsGate.tsx`, `frontend/src/career/CareerGate.tsx` (they reuse it; props `place` and `unlock` stay)

**Interfaces:** `VaultLockScreen({ onUnlocked, place?, unlock? })` unchanged.

- [ ] **Step 1:** Re-skin: a centred `GlassPanel`, a round fingerprint tile using an icon from `ui/icons.tsx` (pick the closest existing; if none fits, add one `lock`/`fingerprint` line icon to `iconNames.ts` and `icons.tsx` in the same stroke style), heading `place` in the page heading font, a `Chip` "Opens until the app reloads", a `GlassButton`-style Unlock button (keeps `autoFocus`, "Waiting for Touch ID…" state), the error line with `role="alert"`, and the small "or use your Mac password" text. Remove the 🔒 emoji. The gold glow comes from the page theme; the glow ring uses `var(--page-accent)` if present, otherwise the kit accent.
- [ ] **Step 2: Run** `npm run typecheck && npm test && npm run build` — expect clean.
- [ ] **Step 3: Commit** `feat: Touch ID step restyled in the kit`.

### Task 5: Live check, review, PR

- [ ] **Step 1:** Start the app in Sample mode; open the Vault: lock never shows in Sample. Check Income: all four numbers count through, chart goal line and amounts, carousel scrolls with rubber band, Add pay opens in place and saves, empty states (check by temporarily viewing a build with no pay is not required: unit-covered by Review Focus items 1 to 5).
- [ ] **Step 2:** In Personal mode on the Mac, confirm the lock appears once, Touch ID unlocks, and a "locked" answer (switch to Sample and back) brings it back. Check Opportunity Office and Flight School locks look right too. Mark anything not seen live as "not verified live".
- [ ] **Step 3:** Measure time to open the page and to switch apps (target under 400 ms); resize to a narrow window and check the top row wraps.
- [ ] **Step 4:** Take Sample-mode screenshots (Income, lock) for the PR.
- [ ] **Step 5:** Fresh re-run: clear caches, `npm test`, backend `pytest`, typecheck, build, gitleaks and blocked words; one fresh Opus whole-branch review; fix Important findings; `graphify update .`.
- [ ] **Step 6:** Open the PR (code-only description), merge when approved, update the app, and add to the handoff note: Income and lock restyled; next PR 4b Side work, 4c Statements.
