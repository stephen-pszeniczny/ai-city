# Stage 8 PR 3a: Mission Control's To-do page Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: superpowers:executing-plans (native inline, one final Opus review).

**Goal:** Rebuild the To-do app as the page in the settled look (mockup `4-final-page-and-snow.html`): a day hero with the date and a week capsule bar, the task list as check rows (icon tile, name with subline, kind chip, round check), and a slim stats column. No new data or features; everything the panel does today still works.

**Architecture:** `todo/weekProgress.ts` is pure and tested. `TodoPanel` gains `page` mode (used by the computer page; the standalone `/todo` route keeps the old layout). `TaskRow` renders through the kit's `CheckRow` in page mode.

**Scope split (ruling):** PR 3 is split by app because Daily plan and Sunday check-in have no mockup yet (the owner asked to design those himself in a later pass, and "no text blocks" needs his picks): 3a To-do (this plan), 3b Grocery list, 3c Daily plan and 3d Sunday check-in after the owner chooses layouts from mockups, 3e the room's clickable screens (3D).

**Spec:** `docs/superpowers/specs/2026-12-08-visual-redesign-stage-8-design.md`.

## Global Constraints
- No new data, no new requests beyond the existing task lists. Counts only in the stats.
- Hick's law: at most about four main actions visible at once (quick add, filters, rows' check, open).
- No emoji; icons from the one set. No text blocks.
- Everything keyboard reachable; the check keeps its accessible name; ticking pulses (kit).
- Commit messages end with the `Co-Authored-By` line from the session's attribution reminder.

## Review Focus
1. Week boundary (Sunday night, Monday morning) and time zone: counts use local dates. Task 1 tests.
2. An empty list, an engine-down page, a loading page: hero and side column never show NaN or wrong counts.
3. Opening a task from the ticker (`peekOpenTaskRequest`), returning focus to its row, the undo toast after archiving: unchanged behaviour in page mode.
4. Ticking a row while the Done/Archived filter is showing.

### Task 1: weekProgress (pure)
**Files:** Create `frontend/src/todo/weekProgress.ts`; Test `frontend/tests/weekProgress.test.ts`.
- `weekProgress(tasks: readonly Pick<Task,"status"|"goal_date"|"completed_at">[], now: Date): { done: number; total: number; value: number; overdue: number; open: number }`
  - week = Monday to Sunday of `now` in local time.
  - `done`: tasks done with `completed_at` in the week. `total`: done + open tasks due on or before Sunday (overdue included). `value` = done/total, 0 when total is 0. `overdue`: open with goal_date before today. `open`: all open tasks.
- Tests: counts for a mixed list; Sunday 23:30 still in the old week and Monday 00:10 starts a new one; no tasks gives value 0 with no NaN; done tasks completed last week do not count; open tasks with no date are not in `total`.

### Task 2: Page mode
**Files:** Modify `todo/TodoPanel.tsx`, `todo/TaskList.tsx`, `ui/Kit.tsx` (`CheckRow` gains `onOpen`, `busy`), `todo/todo.css` / new `todo/todoPage.css`, `desktop/AppView.tsx`.
- Hero: title = weekday, `date` = "Dec 9", summary "N open · M overdue" (from counts), progress `{ value, label: "This week · D of T done" }`.
- Side column: glass stat tiles Open, Overdue, Done this week, using `CountNumber`.
- Rows: category icon (`personal`→check, `work`→target, `side_work`→dollar, `city`→satellite), kind chip = category label, subline = first status note, `late` when overdue.
- [ ] `npm test`, typecheck, build, live check in Sample mode (dev server on 5173, snow on), commit.

### Task 3: Check, review, PR
