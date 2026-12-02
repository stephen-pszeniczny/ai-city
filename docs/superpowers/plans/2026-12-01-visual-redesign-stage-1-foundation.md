# Visual Redesign, Stage 1: Foundation Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Lay the shared base every later redesign stage builds on: a quality setting, a frame-rate check, one testable lighting rule, OKLCH design tokens, a font system, and a glass kit that uses them.

**Architecture:** Pure TypeScript modules (no three.js) hold the rules so Node's test runner can pin them; thin wiring connects them to the scene and CSS. Existing day/night maths in `belt/space/index.ts` moves into a pure `lightingAt()`. The existing `ui/kit.css` keeps its class names and is re-based on new OKLCH tokens, so the apps look near-identical until stage 8.

**Tech Stack:** TypeScript, React 19, three.js 0.187 via React Three Fiber, plain CSS, `node --test` (tests import `.ts` directly). No new dependencies in this stage.

**Spec:** `docs/superpowers/specs/2026-12-01-visual-redesign-design.md` (stage 1). Read it first.

## Global Constraints

- Frame-rate budget: about 60 fps on High (budget: average at least 55), no lower than 30 fps on Balanced.
- Responses under 400 ms (Doherty threshold).
- All "how much" settings live in `frontend/src/belt/look.ts`.
- Quality levels are exactly `"high"` (default) and `"balanced"`.
- Night is slightly darker than day but lighting must never hide detail.
- Font files with a restrictive licence (Fontshare ITF) are never committed; they live in the gitignored `frontend/public/fonts/`.
- OKLCH for all new colours (not HSL). Outer radius = inner radius + padding. Tabular numbers everywhere. Balanced headlines.
- No new libraries in this stage. Gitleaks and the blocked-words check run on every commit.
- After changing `.gitignore`, re-verify with `git status --ignored` before committing.
- No personal data or day-job content in any tracked file.

## Review Focus

- A quality value that is missing, misspelled or the wrong type behaves as `"high"`, never crashes.
- The frame meter gets zero, negative, NaN or huge frame times (a tab that slept): stats stay finite and an empty meter reports a clear "no data" result, not NaN.
- Night amount outside 0 to 1 (a fade overshoot) is clamped, never producing negative light.
- A colour or gradient helper called with too few stops or an out-of-range value fails loudly, not as silent invalid CSS.
- Font files missing from `public/fonts/` (fresh clone): text still renders in the fallback stack, nothing breaks.

## File Structure

- Create `frontend/src/belt/quality.ts`: quality presets and the safe resolver.
- Create `frontend/src/belt/perf.ts`: frame meter and budget check.
- Create `frontend/src/belt/space/lighting.ts`: pure day/night lighting values.
- Modify `frontend/src/belt/space/index.ts`: use `lightingAt()`.
- Modify `frontend/src/belt/look.ts`: `quality`, extra `dayNight` fields.
- Modify `frontend/src/belt/BeltCanvas.tsx`, `BeltScene.tsx`: dpr from quality, dev frame meter.
- Create `frontend/src/ui/oklch.ts`, `frontend/src/ui/radius.ts`: helpers.
- Create `frontend/src/ui/tokens.css`, `frontend/src/ui/fonts.css`; modify `frontend/src/styles.css`, `frontend/src/ui/kit.css`, `frontend/src/main.tsx`.
- Tests in `frontend/tests/`: `quality.test.ts`, `perf.test.ts`, `lighting.test.ts`, `oklch.test.ts`, `radius.test.ts`, `tokens.test.ts`, `fonts.test.ts`.
- Create `docs/fonts.md` (licence rule and provisional font).

---

### Task 1: Branch and quality setting

**Files:**
- Create: `frontend/src/belt/quality.ts`
- Modify: `frontend/src/belt/look.ts`, `frontend/src/belt/BeltCanvas.tsx:81`
- Test: `frontend/tests/quality.test.ts`

**Interfaces:**
- Produces: `type QualityLevel = "high" | "balanced"`; `type QualityPreset = { dprMax: number; effectScale: number; particleScale: number }`; `QUALITY_PRESETS: Record<QualityLevel, QualityPreset>`; `resolveQuality(value: unknown): QualityLevel`; `qualityPreset(level: unknown): QualityPreset`. `LOOK.quality.level: QualityLevel`.

- [ ] **Step 1:** From `main`, create branch `visual-redesign-foundation`; commit the design doc and this plan as the first commit.
- [ ] **Step 2: Write failing tests** in `quality.test.ts`: `resolveQuality("balanced") === "balanced"`; `resolveQuality("ultra")`, `undefined`, `null`, `42` all return `"high"`; `qualityPreset("high").dprMax === 2` and `qualityPreset("balanced").dprMax === 1.5`; `balanced.effectScale < high.effectScale` and `balanced.particleScale < high.particleScale`; every preset value is finite and greater than 0.
- [ ] **Step 3:** Run `cd frontend && node --test tests/quality.test.ts`. Expected: FAIL (module missing).
- [ ] **Step 4:** Implement `quality.ts` with the interfaces above (high: dprMax 2, effectScale 1, particleScale 1; balanced: 1.5, 0.6, 0.5). Add `quality: { level: "high" as QualityLevel }` to `LOOK` with a comment on how to switch. In `BeltCanvas.tsx` replace `dpr={[1, 2]}` with `dpr={[1, qualityPreset(LOOK.quality.level).dprMax]}`.
- [ ] **Step 5:** Run the test, then `npm run typecheck`. Expected: PASS, no type errors.
- [ ] **Step 6:** Commit `feat: quality setting (high and balanced)`.

### Task 2: Frame meter and performance budget

**Files:**
- Create: `frontend/src/belt/perf.ts`
- Modify: `frontend/src/belt/BeltScene.tsx` (the `useFrame` at line 284)
- Test: `frontend/tests/perf.test.ts`

**Interfaces:**
- Consumes: `QualityLevel` from `quality.ts`.
- Produces: `type FrameStats = { frames: number; avgFps: number; p95Ms: number; worstMs: number }`; `createFrameMeter(windowSize?: number): { push(dtMs: number): void; stats(): FrameStats | null; reset(): void }` (null when no valid frames); `FPS_BUDGET: Record<QualityLevel, { minAvgFps: number }>` (high 55, balanced 30); `withinBudget(stats: FrameStats | null, level: QualityLevel): boolean` (null means false).

- [ ] **Step 1: Write failing tests:** 100 pushes of 16.67 ms give avgFps about 60 and `withinBudget(…, "high")` true; 100 pushes of 25 ms (40 fps) fail High and pass Balanced; an empty meter returns `null`; pushing 0, -5, NaN, Infinity is ignored (frames stays 0); one 5000 ms frame among 100 normal ones raises `worstMs` to 5000 but keeps `avgFps` finite; the window keeps only the last `windowSize` frames.
- [ ] **Step 2:** Run `node --test tests/perf.test.ts`. Expected: FAIL.
- [ ] **Step 3:** Implement `perf.ts` (ring buffer; p95 by sorting a copy; ignore non-finite or non-positive dt).
- [ ] **Step 4:** In `BeltScene.tsx`, inside the existing `useFrame`, when `import.meta.env.DEV` is true push `delta * 1000` into a module-level meter and expose it as `window.__aicityPerf = () => meter.stats()`. Add the `Window` type declaration in a `.d.ts` beside it. Nothing runs in production builds.
- [ ] **Step 5:** Run tests and `npm run typecheck`. Expected: PASS.
- [ ] **Step 6:** Commit `feat: frame meter and frame-rate budget`.

### Task 3: Lighting rule

**Files:**
- Create: `frontend/src/belt/space/lighting.ts`
- Modify: `frontend/src/belt/space/index.ts:36-113`, `frontend/src/belt/look.ts`
- Test: `frontend/tests/lighting.test.ts`

**Interfaces:**
- Produces: `type Lighting = { sunIntensity: number; sunColour: number; fillIntensity: number; earthshineIntensity: number }`; `lightingAt(night: number, look: typeof LOOK.dayNight): Lighting` (night clamped to 0..1, NaN treated as 0); `totalLight(l: Lighting): number` (sum of the three intensities); `mixHex(a: number, b: number, t: number): number`. New `LOOK.dayNight` fields: `earthshineNightStrength` (0.75), `minNightReadability` (0.45, the least night may fall to as a share of day).

- [ ] **Step 1: Write failing tests:** `lightingAt(0)` equals the current day values (sun 3.4, fill 0.55, earthshine 0.75, colour `0xfff1dc`); `lightingAt(1)` uses `LOOK.dayNight.nightSunStrength`, `nightFillStrength` and colour `0x9fb6ff`; `lightingAt(2)` equals `lightingAt(1)` and `lightingAt(-1)` equals `lightingAt(0)`; `lightingAt(NaN)` equals day; `totalLight(lightingAt(1)) < totalLight(lightingAt(0))` (night is darker); `totalLight(lightingAt(1)) >= LOOK.dayNight.minNightReadability * totalLight(lightingAt(0))` (never hides detail); no intensity is negative for any night in a sweep 0, 0.1 … 1; `mixHex(0x000000, 0xffffff, 0.5)` equals `0x808080`.
- [ ] **Step 2:** Run `node --test tests/lighting.test.ts`. Expected: FAIL.
- [ ] **Step 3:** Implement `lighting.ts` (linear mix, day constants moved here and exported as `DAY_LIGHTING`).
- [ ] **Step 4:** In `space/index.ts` replace the inline intensity and colour maths in `apply()` with one `lightingAt(a, LOOK.dayNight)` call; set `earthshine.intensity` too. Behaviour at day and night must be unchanged apart from the new earthshine hook (same defaults).
- [ ] **Step 5:** Run all tests: `npm test`, then `npm run typecheck`. Expected: PASS, including existing `dayNight.test.ts`.
- [ ] **Step 6:** Commit `refactor: one testable day and night lighting rule`.

### Task 4: OKLCH tokens, gradient helper, radius rule

**Files:**
- Create: `frontend/src/ui/oklch.ts`, `frontend/src/ui/radius.ts`, `frontend/src/ui/tokens.css`
- Modify: `frontend/src/main.tsx` (import `tokens.css`)
- Test: `frontend/tests/oklch.test.ts`, `radius.test.ts`, `tokens.test.ts`

**Interfaces:**
- Produces: `oklch(l: number, c: number, h: number, alpha?: number): string` (l in 0..1, c in 0..0.5, h in 0..360, alpha in 0..1; throws `RangeError` otherwise); `oklchGradient(angleDeg: number, stops: string[]): string` returning `linear-gradient(in oklch <angle>deg, …)` (throws `RangeError` with fewer than 2 stops); `outerRadius(inner: number, padding: number): number`; `innerRadius(outer: number, padding: number): number` (never below 0; negative padding throws `RangeError`). CSS variables in `tokens.css`: `--ink`, `--ink-muted`, `--surface-0`, `--surface-1`, `--surface-2`, `--accent`, `--accent-soft`, `--good`, `--warn`, `--bad`, `--line` (alpha border), `--radius-s`, `--radius-m`, `--radius-l`, `--pad-s`, `--pad-m`, `--pad-l`.

- [ ] **Step 1: Write failing tests:** `oklch(0.62, 0.19, 264)` equals `"oklch(0.62 0.19 264)"`; with alpha 0.5 it ends `/ 0.5)`; `oklch(1.2, 0, 0)`, `oklch(0.5, 0.2, 400)` and `oklch(0.5, 0.2, 10, 2)` throw `RangeError`; `oklchGradient(135, [a, b])` starts `linear-gradient(in oklch 135deg,` and contains both stops; one stop throws. `outerRadius(8, 4) === 12`; `innerRadius(12, 4) === 8`; `innerRadius(2, 4) === 0`; `innerRadius(12, -1)` throws. In `tokens.test.ts` read `src/ui/tokens.css` as text and assert every variable named above is declared, every colour value uses `oklch(`, and no `hsl(` or `#` colour literal appears.
- [ ] **Step 2:** Run the three tests. Expected: FAIL.
- [ ] **Step 3:** Implement the helpers; write `tokens.css`. Surfaces rise lighter as they stack (`--surface-0` darkest to `--surface-2` lightest) so dark mode shows depth without shadows. `--line` is a low-alpha oklch. Keep today's royal blue as the accent hue.
- [ ] **Step 4:** Import `tokens.css` in `main.tsx` before `styles.css`. Run `npm test` and `npm run typecheck`. Expected: PASS.
- [ ] **Step 5:** Commit `feat: OKLCH tokens, gradient helper and nested radius rule`.

### Task 5: Fonts and typography rules

**Files:**
- Create: `frontend/src/ui/fonts.css`, `docs/fonts.md`
- Modify: `.gitignore`, `frontend/src/styles.css`, `frontend/src/main.tsx`
- Test: `frontend/tests/fonts.test.ts`

**Interfaces:**
- Produces: CSS variables `--font-ui` and `--font-display` (each ending in a system fallback stack); body gets `font-variant-numeric: tabular-nums`; `h1, h2, h3` get `text-wrap: balance`.

- [ ] **Step 1: Write failing tests** in `fonts.test.ts`: `git check-ignore -q frontend/public/fonts/anything.woff2` exits 0 (via `child_process.spawnSync`); `fonts.css` contains `font-display: swap` for every `@font-face`; both `--font-ui` and `--font-display` values end with `system-ui, sans-serif`; `styles.css` contains `tabular-nums` and `text-wrap: balance`.
- [ ] **Step 2:** Run `node --test tests/fonts.test.ts`. Expected: FAIL.
- [ ] **Step 3:** Add `frontend/public/fonts/` to `.gitignore`; run `git status --ignored` and confirm the folder shows as ignored. Create `fonts.css` with `@font-face` rules pointing at `/fonts/*.woff2`, and the two variables with fallbacks. Update `styles.css` (body uses `--font-ui`; tabular numbers; balanced headings).
- [ ] **Step 4:** Choose the provisional font: pick one Fontshare family that has `tnum` (tabular figures) in its feature list and show the owner its licence text before downloading. Download the `.woff2` files into the ignored folder only. Write `docs/fonts.md` stating the licence rule, the provisional choice and that the 10-font dashboard mockups come in stage 8.
- [ ] **Step 5:** Run `npm test`. Then start the app (`npm run dev`) and use the Playwright MCP on `http://127.0.0.1:5173` to confirm numbers render with equal-width digits and that renaming `public/fonts` away still shows readable fallback text. Expected: PASS and both checks seen.
- [ ] **Step 6:** Commit `feat: font system with licence-safe local files`.

### Task 6: Glass kit on the new tokens

**Files:**
- Modify: `frontend/src/ui/kit.css`
- Test: extend `frontend/tests/tokens.test.ts`

**Interfaces:**
- Consumes: tokens from Task 4, fonts from Task 5.

- [ ] **Step 1: Write failing tests:** in `tokens.test.ts` read `kit.css` and assert: no `#` hex colour or `hsl(` remains; borders use `var(--line)`; the kit font is `var(--font-ui)`; every nested radius uses `calc(` with a `--radius-*` and a `--pad-*` variable (no bare matching radii).
- [ ] **Step 2:** Run the test. Expected: FAIL.
- [ ] **Step 3:** Re-base `kit.css` on the tokens: colours from tokens, borders alpha, surfaces lighter instead of shadows in dark mode, nested radii via `calc(var(--radius-l) - var(--pad-m))`, `@supports (corner-shape: squircle)` adding continuous corners, `font-variant-numeric: tabular-nums`. Keep every existing class name so no TSX changes are needed. Keep the look close to today.
- [ ] **Step 4:** Run `npm test`, `npm run typecheck`, `npm run build`. Expected: PASS.
- [ ] **Step 5:** Commit `feat: glass kit re-based on OKLCH tokens`.

### Task 7: Real-run check, docs and handoff

**Files:**
- Modify: `docs/tooling-roadmap.md` (only if a tool status changed), `handoff/` (new note)

- [ ] **Step 1:** Clear caches (`__pycache__`, `.pytest_cache`), then run the full suite: backend `pytest`, frontend `npm test`, `npm run typecheck`, `npm run build`, format check, gitleaks over full history, blocked-words over every tracked file.
- [ ] **Step 2:** Run the app on the throwaway test server (`http://127.0.0.1:5173` only) and with the Playwright MCP: take day and night screenshots of the belt and one desk screen; call `window.__aicityPerf()` after about 10 seconds of belt view and again after a flight; confirm `withinBudget` for High. Record the real numbers. Anything not seen live is marked "not verified live".
- [ ] **Step 3:** Run `graphify update .`. Write the session handoff note with the scorecard (counts only, no data) and list stage 1 in it for the next security audit.
- [ ] **Step 4:** Open the pull request (code-only description); do not merge.

---

## Self-review

- **Spec coverage (stage 1):** lighting system (Task 3), fonts (Task 5), glass kit and OKLCH tokens (Tasks 4, 6), tabular numbers, balanced headlines, continuous corners (Tasks 5, 6), quality setting (Task 1), performance budget and frame-rate check (Tasks 2, 7). Stages 2 to 8 are separate plans.
- **Types:** `QualityLevel` is defined in Task 1 and used in Task 2; `Lighting` fields match across Task 3's tests and use; radius and oklch signatures match their tests.
- **Review Focus:** each of the five lines is pinned by a test (Task 1 resolver, Task 2 meter, Task 3 clamp, Task 4 helpers, Task 5 fallback check).
- **Proportion:** one stage of eight, seven tasks.
