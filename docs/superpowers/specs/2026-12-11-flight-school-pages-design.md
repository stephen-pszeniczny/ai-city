# Flight School pages (stage 8 PR 6): design

> Public file. Example values only. Builds on `2026-12-08-visual-redesign-stage-8-design.md` and
> `2026-11-28-flight-school-screens-design.md`. Mockups: `docs/superpowers/mockups/2026-12-11-stage-8/3`–`7`.

## Why
Flight School's five non-web apps still use the pre-kit look (a small title over a large box, tiny
dots). The owner wants them in the stage 8 kit (glass, Tanker headings, capsule bars, counting
numbers, snow), with bigger type, and a few small functions that make them more useful.

## Goals
1. **Skills web:** unchanged except its numbers and fonts follow the kit (same size and theme as the other pages). Keeps falling flakes only (no tree, snowman or rail-following panels).
2. **Monthly log** redesigned in three states: Write (stepper, notes area with Paste iPad notes and Add a photo, rules as a checklist, one Summarise button), Review (the AI's points as a list, one at a time beside the notes it came from, a "your note is short" warning, and **Add my own point**), Done (four stat tiles, highlights, next log date).
3. **Competencies**, option A: all 34 named inside their category, with a segmented ready/draft bar, a percent, a "+N since <month>" chip and a six-month sparkline per category.
4. **Archive:** big growth chart with values, experience record as a ring, the chosen month's bullets below.
5. **Resume:** each section opens to show its items with when each was added (version and month) and where it came from, plus a small row of facts about the section.
6. **Study:** bigger weekly bars with hours, proper quick-log buttons, recommendation cards tinted by competency colour. Behaviour unchanged.
7. Snow on every page except the web (the kit's existing rule; verify, don't rebuild).

## Non-goals
- Any change to the engine's rules, proposal schema, `/flight-log` helper, locks or XP.
- Linking resume items to skills (the "what it knows" idea beyond provenance): later.
- Per-category "levels" or scores beyond ready counts.

## Anti-goals
Long text blocks (spec section 7); a proposal approved unseen; anything the owner didn't state saved as his; the review screen hiding a change.

## Constraints
- Behind Flight School's existing Touch ID lock; Sample mode data only in screenshots.
- No new tables or migrations. Rows are never deleted.
- Kit pieces only (`frontend/src/ui/Kit.tsx`, `kitPage.css`); watch specificity against `desktop/appsOnKit.css` (use `.window__pane .sw button.<cls>:not(.x)`); keep the `sw` wrapper class.
- No real names or employers in tracked files; example data only.
- Cancel/undo rule (2026-12-11): any entered value can be undone.
- Aim: opening a page and switching apps under 400 ms; 60 fps on High with snow.

## Approaches considered
- **Add my own point:** (a) a new pending proposal of kind bullet that appears in the list and is accepted, edited or rejected like the others (chosen: reuses validation and gives Reject as the undo, no migration); (b) a separate "own points" table (rejected: new schema and a second save path).
- **Category progression:** (a) derive each month's ready count per category from existing examples (chosen: no new data, honest label "estimate from when examples were marked ready"); (b) store snapshots monthly (rejected: needs a migration and a backfill).
- **Resume provenance:** (a) derive from the version snapshots: an item's first version and its month, "imported" for version 1, "from the <month> log" after (chosen); (b) store a source on every item (rejected: migration, and old items have none).
- **Competencies layout:** option A chosen by the owner (all named, by category) over rings.

## Design
**Backend (read models and one write):**
- `POST /api/flight/log/points` `{month, text, mode}` adds a pending bullet proposal (source "Added by you") to a month that is `proposed`; refused otherwise. Returns the log view.
- `competencies_view` gains per category `history` (cumulative ready count for each of the last 6 months, oldest first), and a page-level `history_months` list. A competency counts as ready in the month of its earliest ready example (its `month`, else the month of `updated_at`).
- `resume_view` gains per section `items`: `[{text, added_version, added_month, source}]` and `last_changed`. `source` is `imported` for the first version, else `log`. The header section sends no text.

**Front end:** a shared Flight School page style (`career/flightPage.css`: step bar, glass rows, sparkline, segment bar) and the kit hero; each app rewritten on it; pure helpers (sparkline heights, "since" chip text, stepper state, short-note rule, point counts, resume line text) with `node:test` tests.

## Left to the builder
Exact spacing, the "short note" threshold (default: quote under 40 characters or not found), sparkline height math, and which Sample data to add so every state is visible in screenshots.
