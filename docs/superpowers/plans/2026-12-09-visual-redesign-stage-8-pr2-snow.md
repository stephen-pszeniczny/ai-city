# Stage 8 PR 2a: Snow theme (drifts, flakes, tree, toggle) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: superpowers:executing-plans (owner chose native inline, Sonnet build, one final Opus review).

**Goal:** Seasonal snow on the computer pages' top-row panels (rail included): uneven drifts, overhangs that follow the drift, short thick corner rolls, falling flakes, a Christmas tree with presents, and an Off / On / Auto toggle in the rail footer.

**Architecture:** `desktop/snow/snowShape.ts` is pure and seeded (all geometry, tested). `SnowLayer.tsx` measures panels marked `data-snow` and renders one SVG per panel from `snowShape`; it rebuilds on resize and every frame while the rail moves. `snowSeason.ts` is the pure toggle rule. The snowman scene is **PR 2b** (ruling: split off, it is a separate state machine and animation, and review quality drops if it rides along).

**Spec:** `docs/superpowers/specs/2026-12-08-visual-redesign-stage-8-design.md` (Snow theme, calls 1, 3, 4, 8). Look reference: `docs/superpowers/mockups/2026-12-08-stage-8/4-final-page-and-snow.html` (its `build()` and `treeSVG()` are the algorithm to port).

## Global Constraints
- Snow only on top-row panels (rail and the main panel); never on lower panels.
- Every "how much" value in `LOOK.snow` (`frontend/src/belt/look.ts`).
- Decoration only: no data, `pointer-events: none`, `aria-hidden`.
- Reduced motion: no falling flakes, no tree twinkle, no per-frame rebuild animation (rebuild once at the end).
- Snow shapes are rebuilt on open, resize, and per frame only while the rail moves.
- No visual layout tests; pure logic gets `node --test` tests.
- Commit messages end with the `Co-Authored-By` line from the session's attribution reminder.

## Review Focus
1. Rail opens or closes repeatedly (hover flicker): snow must end exactly on the final rail width, never stuck stretched. Test: rebuild frames end on the final measurement (follow-window rule in Task 2).
2. Very narrow or very wide panels, zero-size panels (page not laid out yet): no NaN paths. Task 1 tests.
3. Snow toggle with a bad stored value: falls back to Auto. Task 1 test.
4. Flight School's skills web (no top panels): flakes and rail snow only, no tree. Task 3.
5. Snow must not cover text or controls (pointer-events none, layered under the app's focus ring is not required).

---

### Task 1: Pure snow shape and season rules
**Files:** Create `frontend/src/desktop/snow/snowShape.ts`, `frontend/src/desktop/snowSeason.ts`; modify `frontend/src/belt/look.ts` (`LOOK.snow`); Test `frontend/tests/snow.test.ts`.

**Interfaces (produces):**
- `snowShape(input: { width: number; radius: number; maxH: number; seed: number }): SnowShape`
- `type SnowShape = { h: number[]; xs: number[]; lip: number[]; cornerLen: [number, number]; tiny: boolean; margin: number; top: number; topPath: string; lipPath: string }`
- `surfaceAt(shape: SnowShape, x: number): number` (drift height at panel x)
- `type SnowMode = "off" | "on" | "auto"`; `snowActive(mode: SnowMode, now: Date): boolean` (auto: Dec 1 to Jan 6 inclusive); `parseSnowMode(raw: string | null): SnowMode` (bad value: "auto"); `nextSnowMode(m): SnowMode` (off, on, auto, off).
- `LOOK.snow`: `{ maxHeights: { rail: 9, main: 22, small: 16 }, flakes: 55, cornerRollMin: 10, cornerRollMax: 22, narrowFlat: 140, treeAt: 0.8 }`.

- [ ] Tests (assert): same seed gives identical shape; different seed differs; all `h` within `[2.5, maxH]` (wide) and within `[4, maxH]` (others); narrow panel (`width - 2*radius < 140`) is `tiny` and its tallest point lies in the middle third; `cornerLen` within `[cornerRollMin, cornerRollMax]`; lip offset at the tallest point >= lip offset at the thinnest point (overhang follows the drift); zero or negative width returns empty-safe paths without NaN; `snowActive("auto", Dec 1)` true, Jan 6 true, Jan 7 false, Nov 30 false; `snowActive("off")` false always; `parseSnowMode("junk")` is "auto".
- [ ] Run `node --test tests/snow.test.ts` (FAIL), implement by porting the mockup `build()` (seeded `rnd`, lumps for wide panels, one smooth mound for narrow ones, lip from the smoothed drift), run (PASS), commit.

### Task 2: SnowLayer, flakes, tree, toggle, wiring
**Files:** Create `snow/SnowLayer.tsx`, `snow/Tree.tsx`, `snow/Flakes.tsx`, `snow/snow.css`; modify `desktop/ScreenPage.tsx` (snow state in localStorage key `aicity.snow`, `data-snow` on rail and main, tree on main), `desktop/Rail.tsx` (footer snow button cycling Off / On / Auto, label shows the mode), `ui/iconNames.ts` + `ui/icons.tsx` (`snow` icon).

- [ ] `SnowLayer` props `{ rootRef, active, followKey }`: measures every `[data-snow]` panel against the root, renders `snowShape` per panel (`seed` stable per page open), rebuilds on `ResizeObserver`, and runs a requestAnimationFrame loop for `LOOK.screens.rail.seconds * 1000 + 100` ms whenever `followKey` changes (the rail state). With reduced motion it rebuilds once after the transition instead.
- [ ] `Tree` stands on the panel marked `data-tree` at `LOOK.snow.treeAt` of its width, base from `surfaceAt`, with snow on the branches, twinkling lights (CSS, off for reduced motion) and a glowing star; port `treeSVG()`.
- [ ] No tree when the page has no `data-tree` panel (Flight School skills web: flakes and rail snow only; its panel is not marked).
- [ ] `npm test`, typecheck, build, live check in Sample mode (dev server on 5173), commit.

### Task 3: Check, review, PR
- [ ] Fresh re-run (backend pytest, frontend tests, typecheck, build, gitleaks), one Opus whole-branch review, fix Important findings, screenshots, PR (code-only description), scorecard.
