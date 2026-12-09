# Stage 8 PR 2b: The snowman scene Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: superpowers:executing-plans (native inline, one final Opus review).

**Goal:** Now and then, a small robot (with arms, in the building's colour) flies onto the snow on top of the main panel, pushes a growing ball to a random spot, rolls a smaller one and lifts it on top, adds coal eyes, a carrot nose, a coal smile and a hat, then flies off. Later the wind tips the snowman over; the balls break into chunks that spread and merge into the drift (leaving it slightly higher there); the hat tumbles off and fades.

**Architecture:** `desktop/snow/snowmanPlan.ts` is pure: the timeline (`snowmanAt(t)`), the start rule, the stop position and the chunk motion, all tested. `Snowman.tsx` renders from it with one requestAnimationFrame loop (delta capped so a hidden tab doesn't skip ahead). `SnowLayer` mounts it on the panel marked `data-tree`. Stacked on PR 2a (`visual-redesign-snow`).

**Spec:** `docs/superpowers/specs/2026-12-08-visual-redesign-stage-8-design.md` (Snow theme, calls 2, 4, 8, 9). Reference: `2-motion-and-snowman.html` (`buildSnowman()`).

## Global Constraints
- At most once per page visit, and only after the page has been open about 20 s (calls 2). Never with reduced motion.
- Every number lives in `LOOK.snow.snowman` (look.ts).
- Decoration only: pointer-events none, aria-hidden. Snow the snowman adds resets when the page reopens (call 9).
- Never stands on the tree's side of the panel; only on the main panel with `data-tree`.
- Commit messages end with the `Co-Authored-By` line from the session's attribution reminder.

## Review Focus
1. Page closed or app switched mid-scene: no leftover timers, no errors (rAF cancelled on unmount).
2. Hidden window for a long time: the scene continues from where it was (delta cap), never jumps to the end.
3. Rail opens mid-scene or the window resizes: the snowman stays on the drift at its fraction of the panel width.
4. Stop spot never overlaps the tree. Test in Task 1.

### Task 1: Pure plan
**Files:** Create `frontend/src/desktop/snow/snowmanPlan.ts`; modify `look.ts` (`LOOK.snow.snowman`); Test `frontend/tests/snowman.test.ts`.
**Produces:**
- `LOOK.snow.snowman`: `{ startAfterSeconds: 20, stopMin: 0.15, stopMax: 0.55, push: 3.4, pause: 0.35, back: 0.6, roll: 0.9, lift: 1.1, settle: 0.25, face: 2.24, flyOff: 1.6, stand: 4.5, wobble: 0.5, tip: 0.9, spread: 3.0, merge: 4.0, chunks: 7 }`
- `type SnowmanPhase = "push" | "pause" | "back" | "roll" | "lift" | "settle" | "face" | "flyOff" | "stand" | "wobble" | "tip" | "spread" | "merge" | "done"`
- `snowmanAt(t: number): { phase: SnowmanPhase; p: number }` (p is 0..1 inside the phase; `done` after the total).
- `snowmanTotal(): number`
- `shouldStartSnowman(a: { openSeconds: number; alreadyShown: boolean; reducedMotion: boolean }): boolean`
- `snowmanStop(seed: number): number` (fraction of panel width in `[stopMin, stopMax]`)
- `snowmanChunks(seed: number): { dx: number; r: number; delay: number }[]` (`chunks` items; dx in px, signed; r 3..9 px).
- `faceStep(p: number): { eyeL: boolean; eyeR: boolean; nose: boolean; smile: boolean; hat: boolean }` (items appear in that order across the face phase).
- [ ] Tests: phases come in order and sum to `snowmanTotal`; `snowmanAt(0)` is push at p 0; at total it is done; start rule (needs openSeconds >= 20, not shown, not reduced); stop inside range for 200 seeds and deterministic; chunks count and ranges; faceStep order (at p 0 nothing, at p 1 everything, hat last).
- [ ] RED, implement, GREEN, commit.

### Task 2: Snowman renderer and wiring
**Files:** Create `snow/Snowman.tsx`, `snow/snowman.css`; modify `snow/SnowLayer.tsx` (mount it for the tree panel: `left`, `width`, ground y from `surfaceAt` at the stop fraction, accent colour prop), `desktop/ScreenPage.tsx` (pass `accent` to SnowLayer).
- [ ] Robot: capsule body in the accent colour, dark visor with glow, antenna with blinking tip, two arms (swing while pushing and rolling, lift while placing, wave at the end), small jet glow. Snowman: big ball, small ball (head), coal eyes, carrot nose, coal smile, hat with a band in the accent colour. Tip: wobble then rotate about its base; hat tumbles off and fades; balls become chunks that spread across the snow and shrink while a small mound grows on the drift and stays.
- [ ] Starts when `shouldStartSnowman` is true (checked once the page has been open `startAfterSeconds`), runs the whole timeline, unmounts its elements at `done` but leaves the mound until the page closes. rAF with `dt = min(now - last, 0.1)`.
- [ ] Live check (a test hook: `?snowman=now` is NOT added; instead check by temporarily setting `startAfterSeconds` low in a local, uncommitted edit), `npm test`, typecheck, build, commit.

### Task 3: Check, review, PR (base: `visual-redesign-snow`)
