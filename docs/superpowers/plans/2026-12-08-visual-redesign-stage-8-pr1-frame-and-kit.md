# Stage 8 PR 1: Computer page frame and kit Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Replace the Mac-style monitor with a full-screen computer page. The page opens with a dive-and-glow, has a push rail, aurora glass, the new type and a shared kit. The 3D scene stops drawing while a page is open. Every current app runs inside the new frame unchanged.

**Architecture:**
- Pure timing and rule modules (`desktop/opening.ts`, `desktop/presence.ts`, `desktop/railKeys.ts`, `ui/kitMath.ts`) carry everything a test can check.
- `App.tsx` keeps a "screen presence" (opening, open, closing) next to the URL view, so the page can fade out after the URL has gone back to the building.
- `BeltCanvas` stops its frame loop once the page fully covers it.
- `ScreenPage.tsx` replaces `Desktop.tsx`. The app routing moves unchanged into `AppView.tsx`.

**Tech Stack:** React 19 + TypeScript, React Three Fiber, plain CSS (OKLCH tokens), Motion (after the owner's install yes), `node --test`.

**Spec:** `docs/superpowers/specs/2026-12-08-visual-redesign-stage-8-design.md` (and the parent `2026-12-01-visual-redesign-design.md`). Settled look: `docs/superpowers/mockups/2026-12-08-stage-8/4-final-page-and-snow.html`. Motion lab: `2-motion-and-snowman.html`. Bars: `3-fonts-and-bars.html`.

## Global Constraints

- Responses under 400 ms (opening the page aside, which is a deliberate animation); a smooth frame rate on the fanless MacBook Air.
- Every "how much" value lives in `frontend/src/belt/look.ts` (new `LOOK.screens` block); nothing is hard-coded in components.
- Fontshare (ITF licence) font files are never committed: they go in the gitignored `frontend/public/fonts/`, with a system fallback.
- New library (Motion): show its source repo, what it adds (hooks, scripts, network access) and the exact command, then wait for the owner's yes. Pin an exact version at least 14 days old.
- Badges and counts only: no task names, amounts or other content in badges.
- The Vault's and career views' Touch ID step is unchanged and still runs before the page opens.
- Reduced motion: no camera dive, no glow, short crossfades, numbers jump straight to the new value.
- No visual layout tests (SPEC section 10). Pure logic gets `node --test` tests in `frontend/tests/`.
- No emoji on the pages: icons come from the one line-icon set.
- Commit messages end with the `Co-Authored-By` line from the session's attribution reminder.

## Review Focus

1. **Back pressed mid-dive (or the page reopened mid-close):** the page must never be left half visible and the 3D scene must never stay paused on the building view. Tested in Task 2 (`back during opening goes straight to closing`, `reopen during closing restarts opening`).
2. **Typing in a field inside the page:** Escape and the number keys belong to the field. They must not close the page or switch apps. Tested in Task 4 (`digits typed in a text field never switch apps`). The Escape rule already exists in `App.tsx`.
3. **Unsaved changes:** switching apps from the rail or a number key, or leaving via the rail's Back, must still ask first. The rail calls the existing `switchTo` (`mayLeaveApp`), and Back calls `go()` (`confirmLeave`). Tested in Task 4 (`rail switching asks before leaving unsaved changes`).
4. **Hidden belt controls:** while the page is open, Tab and the screen reader must not reach the belt behind it (labels, XP bubble, mode switch, ticker). Task 5 sets `inert` on the belt while the page is open.
5. **Reduced motion:** no dive or glow, and the page still opens and closes cleanly. Tested in Task 2 (`reduced motion never glows and fades in reducedFade seconds`).

---

## File map

| File | Responsibility |
|---|---|
| `frontend/src/belt/look.ts` | add `LOOK.screens` (timings, rail widths, dive depth, count and crossfade seconds, rubber-band limit) |
| `frontend/src/ui/fonts.css`, `docs/fonts.md` | Tanker heading face, the `--font-num` stack |
| `frontend/src/desktop/opening.ts` | pure: the opening and closing frame (glow, page opacity, scene visible) and the canvas frame-loop rule |
| `frontend/src/desktop/presence.ts` | pure: screen presence state machine |
| `frontend/src/desktop/useScreenPresence.ts` | hook: drives presence and the frame with requestAnimationFrame |
| `frontend/src/ui/icons.tsx` | the line-icon set |
| `frontend/src/desktop/apps.ts` | add an `icon` to every app |
| `frontend/src/desktop/railKeys.ts` | pure: rail groups, shortcut labels, key to app, rail width |
| `frontend/src/belt/badges.ts` | `overdueCount` (reused by `plannerBadge`) |
| `frontend/src/desktop/Rail.tsx` | the push rail |
| `frontend/src/desktop/pageTheme.ts` | replaces `deskTheme.ts`: accent, aurora background, bar tone |
| `frontend/src/desktop/AppView.tsx` | the app switch moved out of `Desktop.tsx` unchanged |
| `frontend/src/desktop/ScreenPage.tsx`, `screenPage.css` | the full-screen frame (glow, fade, rail, content) |
| `frontend/src/ui/kitMath.ts`, `Kit.tsx`, `kit.css` | count-through, rubber band, week strip; the kit components |
| Delete | `desktop/Desktop.tsx`, `desktop/appTabs.ts`, `tests/appTabs.test.ts`, `desktop/deskTheme.ts` (and its test, replaced), monitor rules in `desktop/desktop.css` |

---

### Task 1: Look settings and fonts

**Files:**
- Modify: `frontend/src/belt/look.ts` (new `screens` block after `notifications`)
- Modify: `frontend/src/ui/fonts.css`, `docs/fonts.md`
- Test: `frontend/tests/fonts.test.ts`

**Interfaces:**
- Produces:
  - `LOOK.screens.opening`: `{ glowStart: 0.75, glowPeak: 1.0, glowEnd: 1.6, pageStart: 0.95, pageEnd: 1.3, closeFade: 0.3, reducedFade: 0.2 }` (seconds from the click; the camera lean stays `FLIGHT_SECONDS = 1.2`).
  - `LOOK.screens.diveDepth`: `0.85` (share of the way from the screen camera to the screen).
  - `LOOK.screens.rail`: `{ collapsed: 64, open: 248, seconds: 0.38 }`.
  - `LOOK.screens.countSeconds`: `0.8`, `LOOK.screens.crossfadeSeconds`: `0.6`, `LOOK.screens.rubberBandMax`: `22`, `LOOK.screens.pageTop`: `104` (px of headroom above the top panels, kept for the snow tree in PR 2).
  - CSS: `--font-display: "Tanker", system-ui, sans-serif`; `--font-num: -apple-system, system-ui, sans-serif`.

- [ ] **Step 1: Write the failing test.** In `fonts.test.ts`, extend `font variables end in the system fallback stack` to cover `font-num`, and add:

```ts
test("Tanker is the display face and numbers use the Mac's own font", () => {
  assert.match(fonts, /font-family:\s*"Tanker"/);
  assert.match(fonts, /--font-display:\s*"Tanker"/);
  assert.match(fonts, /--font-num:\s*-apple-system,\s*system-ui/);
});
```

- [ ] **Step 2: Run `cd frontend && node --test tests/fonts.test.ts`.** Expected: FAIL (no Tanker face).
- [ ] **Step 3: Implement.** Add a Tanker `@font-face` (`/fonts/Tanker-Regular.woff2`, weight 400, `font-display: swap`), the two variables, and a `.num { font-family: var(--font-num); font-variant-numeric: tabular-nums; }` rule in `fonts.css`. Add `LOOK.screens` with the values above, each with a one-line comment. In `docs/fonts.md`, replace "Provisional font" with the chosen set (Tanker headings, Satoshi body, SF Pro numbers through the system stack) and list Tanker under the same never-commit licence rule.
- [ ] **Step 4: Run `node --test tests/fonts.test.ts`.** Expected: PASS.
- [ ] **Step 5: Ask the owner to download Tanker from Fontshare** and copy `Tanker-Regular.woff2` and its licence into `frontend/public/fonts/`. Until then, check that `git status` shows no font file.
- [ ] **Step 6: Commit** `feat: stage 8 screen settings and Tanker / SF Pro type`.

### Task 2: Opening timing and screen presence (pure)

**Files:**
- Create: `frontend/src/desktop/opening.ts`, `frontend/src/desktop/presence.ts`
- Test: `frontend/tests/screenOpening.test.ts`

**Interfaces:**
- Consumes: `LOOK.screens.opening` (Task 1), `View` from `belt/levels.ts`, `BuildingId`.
- Produces:
  - `type ScreenPhase = "opening" | "open" | "closing"`
  - `type OpeningFrame = { glow: number; page: number; sceneVisible: boolean }`
  - `openingFrame(phase: ScreenPhase, t: number, reducedMotion: boolean, timing = LOOK.screens.opening): OpeningFrame`
  - `phaseDone(phase: ScreenPhase, t: number, reducedMotion: boolean, timing = LOOK.screens.opening): boolean`
  - `canvasFrameloop(pageHidden: boolean, pageCovers: boolean): "always" | "never"`
  - `type Presence = { id: BuildingId; phase: ScreenPhase; startedAt: number } | null`
  - `nextPresence(prev: Presence, view: View, now: number): Presence`: reacts to the view changing.
  - `settlePresence(prev: Presence, now: number, reducedMotion: boolean): Presence`: opening becomes open, and closing becomes null, once `phaseDone`.

Frame rules:
- **Opening:**
  - glow is 0 before `glowStart`, rises linearly to 1 at `glowPeak`, and falls back to 0 at `glowEnd`;
  - page goes from 0 to 1 between `pageStart` and `pageEnd`;
  - `sceneVisible = page < 1`.
- **"open":** `{glow: 0, page: 1, sceneVisible: false}`.
- **Closing:**
  - page goes from 1 to 0 over `closeFade`;
  - glow peaks at 0.6 at `closeFade / 2` and is 0 by `closeFade * 2`;
  - `sceneVisible` is always true.
- **Reduced motion:** glow is always 0, and the page fades linearly over `reducedFade` both ways.
- **When a phase is done:** opening at `glowEnd` (reduced: `reducedFade`); closing at `closeFade * 2` (reduced: `reducedFade`).

- [ ] **Step 1: Write the failing tests:**

```ts
const T = { glowStart: 0.75, glowPeak: 1.0, glowEnd: 1.6, pageStart: 0.95, pageEnd: 1.3, closeFade: 0.3, reducedFade: 0.2 };
test("opening starts dark and with the scene showing", () =>
  assert.deepEqual(openingFrame("opening", 0, false, T), { glow: 0, page: 0, sceneVisible: true }));
test("the glow peaks at glowPeak", () => assert.equal(openingFrame("opening", 1.0, false, T).glow, 1));
test("once the page is opaque the scene is hidden", () => {
  const f = openingFrame("opening", 1.3, false, T);
  assert.equal(f.page, 1); assert.equal(f.sceneVisible, false);
});
test("closing shows the scene at once and fades the page out", () => {
  assert.equal(openingFrame("closing", 0, false, T).sceneVisible, true);
  assert.equal(openingFrame("closing", 0, false, T).page, 1);
  assert.equal(openingFrame("closing", 0.3, false, T).page, 0);
});
test("reduced motion never glows and fades in reducedFade seconds", () => {
  for (const t of [0, 0.1, 0.2, 1]) assert.equal(openingFrame("opening", t, true, T).glow, 0);
  assert.equal(openingFrame("opening", 0.2, true, T).page, 1);
});
test("canvas draws unless the window is hidden or the page covers it", () => {
  assert.equal(canvasFrameloop(false, false), "always");
  assert.equal(canvasFrameloop(false, true), "never");
  assert.equal(canvasFrameloop(true, false), "never");
});
test("opening the screen starts the opening phase", () =>
  assert.deepEqual(nextPresence(null, { level: "screen", id: "planner" }, 5), { id: "planner", phase: "opening", startedAt: 5 }));
test("back during opening goes straight to closing", () =>
  assert.deepEqual(nextPresence({ id: "planner", phase: "opening", startedAt: 5 }, { level: "building", id: "planner" }, 5.4),
    { id: "planner", phase: "closing", startedAt: 5.4 }));
test("reopen during closing restarts opening", () =>
  assert.equal(nextPresence({ id: "planner", phase: "closing", startedAt: 1 }, { level: "screen", id: "planner" }, 1.1)!.phase, "opening"));
test("the same view keeps the presence as it is", () => {
  const p = { id: "planner", phase: "open", startedAt: 1 } as const;
  assert.equal(nextPresence(p, { level: "screen", id: "planner" }, 9), p);
});
test("settling: opening becomes open, closing ends", () => {
  assert.equal(settlePresence({ id: "planner", phase: "opening", startedAt: 0 }, 1.6, false)!.phase, "open");
  assert.equal(settlePresence({ id: "planner", phase: "closing", startedAt: 0 }, 0.6, false), null);
  assert.equal(settlePresence({ id: "planner", phase: "opening", startedAt: 0 }, 1.0, false)!.phase, "opening");
});
```

- [ ] **Step 2: Run `node --test tests/screenOpening.test.ts`.** Expected: FAIL (modules missing).
- [ ] **Step 3: Implement the two modules** to the rules above. Times are in seconds (`performance.now() / 1000` from the hook). A screen view for a *different* id than an open presence starts a new opening.
- [ ] **Step 4: Run `node --test tests/screenOpening.test.ts`.** Expected: PASS.
- [ ] **Step 5: Commit** `feat: pure timing and presence rules for opening the computer page`.

### Task 3: Line icons and app icons

**Files:**
- Create: `frontend/src/ui/icons.tsx`
- Modify: `frontend/src/desktop/apps.ts`
- Test: `frontend/tests/apps.test.ts`

**Interfaces:**
- Produces:
  - `ICON_NAMES` (readonly array) and `type IconName = (typeof ICON_NAMES)[number]`, covering: `check, sun, calendar, cart, tools, dollar, timer, statement, satellite, pencil, spark, target, archive, lines, clock, construction, back, station, vault`.
  - `Icon({ name, size = 22 }: { name: IconName; size?: number }): JSX.Element`: a 24×24 viewBox, `stroke="currentColor"`, `fill="none"`, stroke width 1.7, round caps and joins, `aria-hidden`.
  - `App` gains `icon: IconName`.

Mapping (replaces the emoji `ICONS` in `Desktop.tsx`): todo check, plan sun, checkin calendar, grocery cart, projects tools, income dollar, sidework timer, statements statement, platforms satellite, log pencil, skills spark, monthly pencil, competencies target, archive archive, resume lines, study clock, construction construction. Draw `station` and `vault` as the building marks. The check, sun, calendar, cart, tools, back and station paths are in the final mockup.

- [ ] **Step 1: Write the failing test** in `apps.test.ts`: `every app on every building has an icon from the set`. Loop over `["planner","finance","jobs","career","mail"]` with `appsFor`, and assert `ICON_NAMES.includes(app.icon)`.
- [ ] **Step 2: Run `node --test tests/apps.test.ts`.** Expected: FAIL.
- [ ] **Step 3: Implement `icons.tsx`** (one `Record<IconName, ReactNode>` of paths) and add `icon` to every entry in `apps.ts`.
- [ ] **Step 4: Run `node --test tests/apps.test.ts`.** Expected: PASS.
- [ ] **Step 5: Commit** `feat: one line-icon set for the computer pages`.

### Task 4: Rail rules and the push rail

**Files:**
- Create: `frontend/src/desktop/railKeys.ts`, `frontend/src/desktop/Rail.tsx`
- Modify: `frontend/src/belt/badges.ts`
- Test: `frontend/tests/railKeys.test.ts`, `frontend/tests/badges.test.ts` (existing)

**Interfaces:**
- Consumes: `App` with `icon` (Task 3), `Icon`, `LOOK.screens.rail`.
- Produces:
  - `railGroups(apps: readonly App[]): { now: App[]; later: App[] }` (`ready` vs not, order kept)
  - `shortcutLabel(index: number): string | null`: `"1"` to `"9"` for the ready apps; null past nine
  - `appForKey(key: { key: string; metaKey: boolean; ctrlKey: boolean; altKey: boolean; inTextField: boolean }, apps: readonly App[]): string | null`
  - `railWidth(open: boolean, rail = LOOK.screens.rail): number`
  - `overdueCount(tasks: readonly BadgeTask[], now?: Date): number`
  - `Rail({ name, apps, openApp, onPick, onBack, badges, sample, dateLabel, open, onOpenChange }): JSX.Element`, where `badges: Partial<Record<string, number>>`

Shortcuts are **plain number keys 1 to 9**, shown as "1" to "9" in the rail's key column, plus Esc. The mockup's ⌘1 to ⌘4 changed because ⌘+number switches browser tabs and a page cannot reliably take it over. This is the plan's call; the owner sees it in the summary.

- [ ] **Step 1: Write the failing tests:**

```ts
const apps = appsFor("planner"); // 4 ready + Projects (later)
test("ready apps come first, later apps are grouped", () => {
  const g = railGroups(apps);
  assert.deepEqual(g.now.map((a) => a.id), ["todo", "plan", "checkin", "grocery"]);
  assert.deepEqual(g.later.map((a) => a.id), ["projects"]);
});
test("shortcuts are 1 to 9", () => {
  assert.equal(shortcutLabel(0), "1"); assert.equal(shortcutLabel(8), "9"); assert.equal(shortcutLabel(9), null);
});
const k = (key: string, extra = {}) => ({ key, metaKey: false, ctrlKey: false, altKey: false, inTextField: false, ...extra });
test("a number key opens that ready app", () => assert.equal(appForKey(k("2"), apps), "plan"));
test("digits typed in a text field never switch apps", () => assert.equal(appForKey(k("2", { inTextField: true }), apps), null));
test("number keys with a modifier are left to the browser", () => {
  for (const m of ["metaKey", "ctrlKey", "altKey"]) assert.equal(appForKey(k("1", { [m]: true }), apps), null);
});
test("a number past the ready apps does nothing", () => assert.equal(appForKey(k("5"), apps), null));
test("rail width follows the look settings", () => {
  assert.equal(railWidth(false), 64); assert.equal(railWidth(true), 248);
});
test("rail switching asks before leaving unsaved changes", () => {
  setDirty(true);
  assert.equal(mayLeaveApp("todo", "plan", () => false), false);
  setDirty(false);
});
```

In `badges.test.ts`, add `overdueCount counts only open tasks due before today` (an open task due yesterday counts; open due today, done due yesterday and no date do not).

- [ ] **Step 2: Run `node --test tests/railKeys.test.ts tests/badges.test.ts`.** Expected: the new tests FAIL.
- [ ] **Step 3: Implement `railKeys.ts` and `overdueCount`.** Make `plannerBadge` use `overdueCount`, so its existing tests still pass.
- [ ] **Step 4: Build `Rail.tsx`** to the settled look:
  - **Opening and closing:** glass, `width = railWidth(open)` with a `LOOK.screens.rail.seconds` transition. `onOpenChange(true)` on pointer enter and on focus inside; false on leave or blur out.
  - **Header:** the building mark (`station`, or `vault` for finance), name, `dateLabel` ("Tue, Dec 8") and "Sample" when `sample`.
  - **App rows:** one per `now` app: the icon, the count bubble on the icon's top-right corner when `badges[id] > 0` (count only), the name starting at one fixed line, and the shortcut right-aligned in a fixed-width column. The open row gets the glowing blue marker.
  - **Later apps:** under "Coming later", dimmed. Clicking one shows the existing "arrives in a later phase" note.
  - **Footer:** "Back to the room" with "Esc", calling `onBack`.
  - **Spacing:** every row keeps a 12 px gap from both rail edges.
  - **Accessibility:** `nav` with `aria-label="Apps"`; rows are buttons with `aria-current="page"` on the open app; the names stay in the accessibility tree while collapsed (hidden visually only).
- [ ] **Step 5: Run the full frontend suite with `npm test`.** Expected: PASS.
- [ ] **Step 6: Commit** `feat: the computer page's push rail with number-key shortcuts`.

### Task 5: The full-screen page, dive and glow, scene pause

**Files:**
- Create: `frontend/src/desktop/pageTheme.ts`, `frontend/src/desktop/AppView.tsx`, `frontend/src/desktop/ScreenPage.tsx`, `frontend/src/desktop/screenPage.css`, `frontend/src/desktop/useScreenPresence.ts`
- Modify: `frontend/src/App.tsx`, `frontend/src/belt/BeltCanvas.tsx`, `frontend/src/belt/CameraRig.tsx`, `frontend/src/desktop/desktop.css`
- Delete: `frontend/src/desktop/Desktop.tsx`, `frontend/src/desktop/appTabs.ts`, `frontend/tests/appTabs.test.ts`, `frontend/src/desktop/deskTheme.ts`
- Test: `frontend/tests/pageTheme.test.ts` (replaces `deskTheme.test.ts`)

**Interfaces:**
- Consumes: Tasks 1 to 4.
- Produces:
  - `pageTheme(id: BuildingId): { accent: string; aurora: string; bar: "blue" | "gold" }`. Accent: Mission Control `#9db8ff` (as before), otherwise `tintOf(id)`. Aurora: three radial glows (the accent at about 35% top-left, a fixed violet `#4a1f8a` bottom-right, a fixed teal `#0d6a7a` top-right) over `#050816`. Bar: `gold` for finance, otherwise `blue`.
  - `useScreenPresence(view: View, reducedMotion: boolean): { presence: Presence; frame: OpeningFrame }`. It runs a requestAnimationFrame loop only while the phase is opening or closing, calls `settlePresence`, and holds still otherwise.
  - `AppView({ id, name, openApp }): JSX.Element`: the `openApp === …` switch from `Desktop.tsx`, moved unchanged (including the `UnderConstruction` fallback restyled in kit classes and the skills web full-bleed case).
  - `ScreenPage({ id, name, frame, onBack }): JSX.Element`.
  - `BeltCanvas` prop `pageCovers: boolean`.

- [ ] **Step 1: Write the failing tests** in `pageTheme.test.ts`:
  - `Mission Control keeps its readable blue accent` (`#9db8ff`);
  - `the aurora is built from the building's accent`;
  - `the Vault's bars are gold and everyone else's blue`.
  Port the existing deskTheme assertion that the accent is never pure white.
- [ ] **Step 2: Run `node --test tests/pageTheme.test.ts`.** Expected: FAIL.
- [ ] **Step 3: Implement `pageTheme.ts`.** Delete `deskTheme.ts` and its test, then run `node --test tests/pageTheme.test.ts`. Expected: PASS.
- [ ] **Step 4: Build `ScreenPage.tsx` and `screenPage.css`:**
  - **Layers:** a fixed full-viewport layer (`z-index` above every belt overlay). The aurora background comes from `pageTheme`, a glow layer (a radial royal-blue flood from the centre) has opacity `frame.glow`, and the page content has opacity `frame.page`.
  - **Rail:** it uses the open state, and the content's left padding transitions between `railWidth(false) + 32` and `railWidth(true) + 32` over `rail.seconds`, so the page narrows and reflows (push, not slide).
  - **Headroom:** the content's top padding is `LOOK.screens.pageTop`.
  - **App switching:** this state and its logic move over from `Desktop.tsx`: `openApp`, the `switchTo` / `mayLeaveApp` rule, the `OpenAppContext`, the pane rebuilt on a mode change (`key={openApp-mode}`), focus moving into the pane, and the later-phase note.
  - **Pane change:** a 160 ms slide-and-fade, or instant with reduced motion.
  - **Keys:** a keydown listener calls `appForKey` and `switchTo`. Escape stays with `App.tsx`.
  - **Badge:** the To-do count is `overdueCount` from the existing tasks query (Mission Control only).
  - **Labels:** the date label comes from `toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric" })`.
  - **Look:** panels use the kit's glass (Task 6 refines it); for now the existing app panels sit on a glass container.
- [ ] **Step 5: Wire up `App.tsx`:**
  - `const { presence, frame } = useScreenPresence(view, reducedMotion)`.
  - Render `<ScreenPage key={presence.id} id={presence.id} name={nameOf(presence.id)} frame={frame} onBack={() => go(back(view))} />` whenever `presence` is not null. During closing, `view` is already the building, so `onBack` is not used then.
  - Remove the `<Desktop>` line.
  - Hide `.belt__back` when `view.level === "screen"` (the rail's Back replaces it).
  - Pass `pageCovers={presence?.phase === "open" || !frame.sceneVisible}` to `BeltCanvas`, and set the `inert` attribute on the belt's `<main>` while `presence?.phase === "open"`.
  - In `BeltCanvas`, use `frameloop={canvasFrameloop(hidden, pageCovers)}`.
- [ ] **Step 6: Add the camera dive to `CameraRig.tsx`.** In the "screen" branch of the pose function, after position and target are set, `out.position.lerp(out.target, LOOK.screens.diveDepth)`. The existing 1.2 s lean then carries the camera into the screen. Reduced motion still jumps, as today.
- [ ] **Step 7: Delete `Desktop.tsx`, `appTabs.ts` and `appTabs.test.ts`.** Remove the monitor, menubar, window and dock rules from `desktop.css` (keep any rule `appsOnKit.css` panels still need), then fix the imports.
- [ ] **Step 8: Run `npm test && npm run typecheck && npm run build`.** Expected: all PASS.
- [ ] **Step 9: Live check in Sample mode** (use the project's run skill: start the app and open it):
  - each building's computer dives, glows and shows only the page;
  - Back, the rail's Back and Esc all reverse it;
  - Back clicked mid-dive leaves no half-visible page and the building view keeps animating;
  - the rail pushes the page;
  - keys 1 to 4 switch apps and do nothing inside a text field;
  - Tab never reaches the belt behind the page;
  - with Reduce Motion on, the page opens with a plain fade.
  Measure an app switch (target under 400 ms) and note the frame rate on the building view after closing.
- [ ] **Step 10: Commit** `feat: full-screen computer page with dive and glow; scene pauses while open`.

### Task 6: The kit (numbers, bars, rows, motion)

**Files:**
- Modify: `frontend/src/ui/kitMath.ts`, `frontend/src/ui/Kit.tsx`, `frontend/src/ui/kit.css`, `frontend/src/ui/tokens.css`, `frontend/package.json`, `frontend/package-lock.json`
- Test: `frontend/tests/kit.test.ts`

**Interfaces:**
- Consumes: `LOOK.screens` (Task 1), `Icon` (Task 3), `pageTheme().bar` (Task 5).
- Produces:
  - `countFrame(from: number, to: number, t: number): number`: an ease-out cubic over `t` in 0..1, rounded, exactly `to` at `t >= 1` and `from` at `t <= 0`.
  - `rubberBand(distance: number, max = LOOK.screens.rubberBandMax): number`: `max * Math.tanh((distance * 0.1) / max)`, sign kept.
  - `weekStrip(today: Date): { label: string; day: number; state: "done" | "today" | "ahead" }[]`: Monday to Sunday of today's week (`"Mon"`, day of month).
  - Components:
    - `GlassPanel({ children, className? })`
    - `CountNumber({ value, format? }: { value: number; format?: (n: number) => string })`: counts through over `countSeconds`; jumps with reduced motion; a new value mid-count starts from the number on screen
    - `CapsuleBar({ value, tone }: { value: number; tone: "blue" | "gold" })`: the glossy capsule; `ProgressBar` renders through it so existing apps change look without edits
    - `Hero({ title, date, summary, progress?, days? })`
    - `CheckRow({ icon, name, sub?, kind, late?, done, onToggle })`: the round check pulses on tick
    - `BlurSwap({ show, a, b })`: a still, blur-and-fade crossfade over `crossfadeSeconds`
    - `Skeleton({ lines })`
    - `MaskedRow({ children })`: a sideways row with masked edges
    - `useUndoToast(): { show(message: string, onUndo: () => void): void; node: JSX.Element }`: about 5 s, with a big Undo target
    - `ExpandCard({ summary, detail })`: grows in place using Motion's `layout`
  - CSS: `.kit-stage` (pointing at one child dims the others to 35% opacity with a 1.5 px blur), `.kit-reveal` (soft-edged mask wipe on mount), `.kit-pulse` (success pulse plus send nudge, for Save buttons), and tokens `--bar-blue: linear-gradient(90deg,#2453d6,#5b8bff 65%,#a9c4ff)` and `--bar-gold: linear-gradient(90deg,#a16207,#e3b23c 55%,#fff1c7)`.

- [ ] **Step 1: Motion install review (owner gate).** Look up the newest `motion` release at least 14 days old (`npm view motion time --json`). Show the owner:
  - the source repo (github.com/motiondivision/motion) and its MIT licence;
  - that it adds no install scripts, hooks or network access (confirm with `npm view motion@<v> scripts`);
  - the exact command: `npm install --save-exact motion@<v>`.
  **Wait for a yes.** If the owner declines, build `ExpandCard` with the Web Animations API (FLIP) instead and skip the install.
- [ ] **Step 2: Write the failing tests** in `kit.test.ts`:

```ts
test("count-through starts at the old value and lands exactly on the new one", () => {
  assert.equal(countFrame(6240, 7490, 0), 6240);
  assert.equal(countFrame(6240, 7490, 1), 7490);
  assert.equal(countFrame(6240, 7490, 2), 7490);
  const mid = countFrame(0, 100, 0.5);
  assert.ok(mid > 50 && mid < 100); // eases out: past halfway at half time
});
test("count-through works downward", () => assert.equal(countFrame(12, 11, 1), 11));
test("rubber band gives a little and never passes its limit", () => {
  assert.equal(rubberBand(0), 0);
  assert.ok(rubberBand(10) > 0 && rubberBand(10) < 10);
  assert.ok(rubberBand(10_000) <= 22);
  assert.equal(rubberBand(-40), -rubberBand(40));
});
test("week strip runs Monday to Sunday around today", () => {
  const s = weekStrip(new Date(2026, 11, 8)); // a Tuesday
  assert.deepEqual(s.map((d) => d.label), ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"]);
  assert.deepEqual(s.slice(0, 3).map((d) => d.state), ["done", "today", "ahead"]);
  assert.equal(s[0].day, 7);
});
```

- [ ] **Step 3: Run `node --test tests/kit.test.ts`.** Expected: FAIL.
- [ ] **Step 4: Implement the three pure functions.** Run `node --test tests/kit.test.ts`. Expected: PASS.
- [ ] **Step 5: Build the components and CSS** to the settled look (mockup 4) and the motion lab (mockup 2, with the round 2 fixes: still icons in the crossfade, the stiffer rubber band). `CheckRow` pulse: the ring scales to 2.4 and fades over 0.65 s; the check pops 1.18 at the midpoint. Everything respects `useReducedMotion()`.
- [ ] **Step 6: Run `npm test && npm run typecheck && npm run build`.** Expected: PASS. Check live that the existing apps' progress bars now render as glossy capsules (gold in the Vault).
- [ ] **Step 7: Commit** `feat: the stage 8 kit: count-through numbers, glossy bars, check rows, motion pieces`.

### Task 7: Final check, graph, docs and the pull request

- [ ] **Step 1: Fresh re-run (SPEC section 2):**
  - clear `__pycache__` and `.pytest_cache`;
  - run the full backend suite, hook tests, lint, format, typecheck, frontend tests and build;
  - run gitleaks over the full history and the blocked-words check over every tracked file.
- [ ] **Step 2: Run `graphify update .`** from the repo root.
- [ ] **Step 3: Request one final whole-branch review** (superpowers:requesting-code-review, Opus reviewer) against the spec and this plan's Review Focus. Fix what it finds.
- [ ] **Step 4: Take Sample-mode screenshots** of the Mission Control, Vault, Opportunity Office and Flight School pages, plus one mid-glow frame, for the owner.
- [ ] **Step 5: Push the branch `visual-redesign-computers-frame` and open the PR** (code-only description), then write the scorecard per SPEC section 2. Note for the handoff: the SPEC section 7 computer lines are to be updated (private file); the next security audit list gets the new frame and the Motion dependency.
