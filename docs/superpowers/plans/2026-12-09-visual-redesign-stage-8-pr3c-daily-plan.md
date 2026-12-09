# Stage 8 PR 3c: Mission Control's Daily plan page Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: superpowers:executing-plans (native inline, one final Opus review).

**Goal:** Rebuild the Daily plan as the owner's chosen layout A ("Day timeline", mockup `5-daily-plan-and-checkin.html`): a week hero with a day progress bar, a week strip that switches days, a calendar-style day timeline with a red "now" line, and a side column (gym Done/Skipped, routines, grocery day, to-dos due). All current features stay: week navigation, rebuild, not-checked-in prompt, add/edit/remove block, overlap warning, gym marking.

**Architecture:** `plan/dayLayout.ts` is pure and tested (visible hours, block placement with overlap lanes, day progress). `PlanPanel` keeps its queries and mutations and renders `PlanPageView` (new file) instead of the old markup, because the old plan view is used only from the computer page.

**Spec:** `docs/superpowers/specs/2026-12-08-stage-8-design.md` (settled kit) and the owner's pick on 2026-12-09: Daily plan A, Sunday check-in C (check-in is PR 3d).

## Global Constraints
- No new data or endpoints. No paragraphs; chips, bars, tiles. Times stay local, "HH:MM".
- The server decides what can change (past days read-only, gym marking window); the page only hides refused buttons.
- Commit messages end with the `Co-Authored-By` line from the session reminder. Run the blocked-words check result, not just gitleaks.

## Review Focus
1. Overlapping blocks never hide each other (lanes); blocks shorter than 30 minutes stay readable and clickable.
2. A day with no blocks, a day past midnight-ending block, and a week that is not saved yet.
3. The "now" line only on today, moves each minute, never outside the visible hours.
4. Editing and removing a block from the side card; keyboard reach of every block (they are buttons).
5. Gym Done/Skipped appears only inside the allowed window; past days read-only.

### Task 1: dayLayout (pure) — tests first in `frontend/tests/dayLayout.test.ts`
- `dayWindow(blocks)`: whole hours around the blocks, at least 6 h, default 08:00–18:00 when empty, clamped 00:00–24:00.
- `placeBlocks(blocks, win)`: `{id, top, height, lane, lanes}` with percentages; overlapping blocks share lanes.
- `dayProgress(blocks, nowMinutes, when: "past" | "today" | "future")`: `{done, total, value}`.
- `hourMarks(win)`: labels in 12-hour style without am/pm, with `top` percentages.

### Task 2: Page view
Create `plan/PlanPageView.tsx` and `plan/planPage.css`; `PlanPanel` renders it.

### Task 3: Check, review, PR
