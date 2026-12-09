# Visual redesign, stage 8: on-screen elements and computers (design, 2026-12-08)

Status: draft for the owner's approval. Nothing is built until approved.
Parent design: `2026-12-01-visual-redesign-design.md` (stage 8 and the computer-screen design rules).
Mockups (fake sample data, open in a browser): `docs/superpowers/mockups/2026-12-08-stage-8/`.
`4-final-page-and-snow.html` is the settled look; the others are the options the owner chose from.

## Intent and why

Every building's computer should open as a clean, professional, full-screen page that feels like a premium web page with life in it, not a computer model sitting in the 3D scene. All four computers must feel like one system (anti-goal 1 of the parent design: systems that do not mesh), stay fast on a fanless MacBook Air (responses under 400 ms), and stay calm. Stage 8 also refreshes the three things that float over the belt: the XP bubble, the ticker and the building badges.

## Goals, non-goals, anti-goals

Goals:
- One shared page frame and kit used by every computer: the opening flight, the rail, the panels, type, bars, icons and motion.
- All 15 working apps rebuilt on that kit: Mission Control 4, the Vault 3, Opportunity Office 2, Flight School 6. Unbuilt buildings get an "under construction" page in the same style.
- Station rooms with several clickable screens (Mission Control and the Vault).
- A seasonal snow theme on the computer pages, including the snowman scene.
- A visual upgrade for the XP bubble, the ticker and the badges, which still show counts only.

Non-goals: new features or data in any app (pages show what they show today); phone layouts (Phase 2); sound; snow in the 3D scene.

Anti-goals (failure even if it works): pages that look like separate products; anything slower than today; text that loses contrast against the glass or the snow; motion on things you did not touch (other than the opening, the snow and the snowman); paragraphs of text (SPEC: no large text blocks).

## Constraints

- SPEC.md rules hold: local only, counts-only badges, the Touch ID locks on the Vault and the career views (Flight School, Opportunity Office), Sample mode for every screenshot, nothing personal in tracked files.
- Every "how much" value (timings, blur, flake count, snowman frequency, rail widths) lives in the look-settings file (`frontend/src/belt/look.ts`); the quality setting (High, Balanced) can pull effects back without code changes.
- New libraries follow the tooling rules: source, what it adds and the exact command are shown first, then wait for a yes; pinned to a version at least 14 days old.
- Fonts with the ITF licence (Fontshare) are never committed (`docs/fonts.md`).
- No visual layout tests (SPEC section 10); pure logic gets unit tests.

## Approaches

- **A. Shared frame and kit first, then one building at a time (chosen by the owner).** PR 1 builds the frame, kit, fonts and motion; each building then gets its own PR; the floating belt elements come last. Slower to a finished building, but everything meshes, and it matches how the last computer overhaul went.
- B. Finish Mission Control completely first and reuse it. The first finished building comes soonest, but the kit gets shaped by one building and later buildings would force rework back into it.
- C. Restyle only (new CSS on the current screens). Cheapest, but keeps the current layouts, including the text-heavy Daily plan and check-in, so it cannot reach "premium web page". Dropped.

Animation engine: **Motion** (the React animation library) was recommended, because "expand the same element", interruptible animations and lists that rearrange are its strength. The owner had it explained; it is installed only after the source review and a yes, at the start of PR 1. If the owner declines, the same effects are built in CSS and the Web Animations API, with more code.

## What the owner decided

### Opening and closing the computer
- **Dive and glow.** "Use the computer" (or clicking a screen) pushes the camera into the screen; at the moment of entry a soft royal-blue light floods the view, and the page fades up. After that, only the page is on screen: no monitor, no bezel, no scene around it.
- While a page is open the 3D scene stops drawing completely (`BeltCanvas` already supports a paused frame loop) and resumes where it left off when the page closes. This replaces "belt motion pauses" with something stronger and frees the GPU for the page.
- Closing (Back, the rail's "Back to the room", or Esc) plays it in reverse: the glow fades and the camera pulls back to the robot's desk.
- Reduced motion: a plain crossfade, no camera move.

### Page frame
- **Aurora glass.** A deep navy background with soft colour glows, and frosted glass panels floating over it. The glow is tinted per building (assistant's call): blue for Mission Control, gold for the Vault, each asteroid's tint for the others.
- **Hero summary** (from the "Editorial" option): a large heading with the date beside it (for example "Tuesday" with "December 8"), a short line of counts, a progress bar with its percentage, and a strip of days with today highlighted.
- **Checklist rows** (from the "Soft fintech" option): an icon tile, the name with a short subline, a kind chip (Routine, Overdue, To-do, Grocery), and a round check on the right.
- **Icons** (from the "Command first" option): simple monochrome line icons in one set, the stroke matched to the text weight. No emoji anywhere on the pages.

### The rail (app switcher)
- A slim glass icon rail on the left, 64 px wide. **Hovering it opens it to about 248 px and pushes the page to the right** (the owner chose push over cover); moving away closes it and the page slides back. Keyboard focus inside the rail opens it too.
- Top: the building's mark, its name, the date, and "Sample" when in Sample mode.
- One row per app: icon, name, and its shortcut (⌘1, ⌘2 …) right-aligned in a fixed column. Every row, Esc included, keeps the same gap from both rail edges.
- A red count bubble sits on the icon's top-right corner (counts only). All names start at the same line, clear of the bubble.
- The open app has a glowing blue marker on its left and a tinted row.
- Apps not built yet sit under a dimmed "Coming later" label.
- Bottom: "Back to the room" with Esc.

### Type
- **Headings: Tanker.** It ships in one weight, so it is used for page and hero headings only. Fontshare ITF licence: the file goes in the gitignored `frontend/public/fonts/` like Satoshi, falling back to the system font when missing; `docs/fonts.md` is updated.
- **Body: Satoshi**, unchanged.
- **Numbers: SF Pro**, the Mac's own system font (`-apple-system, system-ui`), with tabular figures. It replaces Satoshi's numbers, which the owner finds boxy. Nothing to download or license.

### Bars
- **Glossy capsule.** A smooth gradient fill with a soft, still shine along its top. Once it has filled, nothing moves across it (the owner rejected moving stripes).
- Colour: **royal blue to ice** everywhere, and **gold to ice** in the Vault.
- The same bar is used in the XP bubble and the building XP bars.

### Motion (Balanced strength)
Kept, as tried in the motion lab:
- pulse to confirm when something is ticked or saved;
- expand the same element (a card grows in place into its detail);
- blurred icon crossfade: icons stay still and only blur and fade, about 0.6 s;
- stiff rubber band past the end of a scroll (at most about 22 px);
- reveal with a soft-edged mask;
- staged focus: pointing at one tile dims the rest;
- numbers that change **count through** to the new value (about 0.8 s, easing out);
- success pulse with a short send nudge on Save;
- undo toast after removing something;
- skeleton loaders while data loads;
- sideways rows (carousels) that fade out at their edges.

Dropped: fading things the more they are used (the owner found it "meh") and rolling odometer digits (count-through preferred). Every response stays under 400 ms. Reduced motion turns movement into instant changes or short fades.

### Snow theme
- A seasonal toggle, like day/night, that affects the computer pages only.
- **Snow sits only on the tops of the top row of panels**, the rail included, as if it fell from above.
  - The drifts are uneven: big panels get a few tall drifts of different widths and some dips; narrow panels (like the rail) get one smooth, rounded mound so they never turn spiky.
  - Overhangs come from the drift above them: deep snow spills further over the front edge and thin snow leaves it nearly clean. There are no thin drips.
  - At each rounded corner the snow rolls a short way (about 10 to 22 px) down the side as a thick, rounded lump.
  - Flakes fall gently over the page.
- **The rail's snow follows the rail** as it opens and closes, stretching with it, and the page's snow moves with the panels when they are pushed.
- **A Christmas tree with presents** stands on the top panel: snow on the branches, slowly twinkling lights, a softly glowing star. The page keeps enough room above the top row that the star is never cut off.
- **The snowman scene** happens now and then:
  1. A small robot (with arms, tinted in the building's colour) flies in and pushes a growing snowball across the snow on top of a panel, stopping at a random spot.
  2. It rolls a smaller ball and lifts it on top.
  3. It adds coal eyes, a carrot nose, a coal smile and a hat, then flies off waving.
  4. Later the wind tips the snowman over. The balls break into chunks that spill across the snow and slowly merge into the drift, leaving it a little higher there; the hat tumbles off and fades.

### On-screen elements over the belt
These were not mocked up. They follow the parent design (stage 8 line) in the settled kit, and are shown to the owner as screenshots in their PR before merging.
- **XP bubble:** better frosted glass and the glossy capsule bar, the XP total counting through when it changes, the day/night/auto switch kept.
- **Ticker:** frosted, bigger and easier to read, with more interaction: it pauses on hover (as now), dismissing shows an undo toast, and clicking flies to the task (as now).
- **Badges:** frosted pills on the building labels, still counts only.

## The build (approach A, seven PRs)

Each PR is runnable and mergeable on its own and is checked live in Sample mode.

1. **Frame and kit.** Motion (after the install review), Tanker, SF Pro numbers, the dive-and-glow opening and closing, the scene pause, the full-screen frame with the aurora background, the push rail with shortcuts, and the kit pieces: glass panel, hero, checklist row, capsule bar, counting number, toast with undo, skeleton, masked carousel, icon set. The current apps run inside the new frame unchanged until their building's PR.
2. **Snow theme.** The toggle, drifts, corner rolls, overhangs, flakes, tree and presents, rail-following snow, and the snowman scene (assistant's call: placed second so it arrives during December).
3. **Mission Control.** To-do, Daily plan, Sunday check-in and Grocery list rebuilt; the Daily plan and check-in lose their text blocks. The room gains several clickable screens, each opening its own app.
4. **The Vault.** Income, Side work and Statements rebuilt with gold bars; the Touch ID step restyled in the kit; the room's several screens.
5. **Opportunity Office.** Platforms and Log rebuilt.
6. **Flight School.** All six apps in the frame. The skills web stays edge to edge beside the rail.
7. **Belt elements.** XP bubble, ticker, badges.

## Performance

- While a page is open the 3D scene does not draw at all.
- Snow shapes are built once per layout change: on open, on resize, and on every frame only while the rail or panels are moving.
- Flakes are CSS-animated: about 55 on High and 25 on Balanced.
- Frosted-glass blur is limited to the panels and the rail.
- Balanced quality also turns off the snowman's chunk physics (the snowman fades instead of breaking).
- Each PR's live check measures the time to open a page and to switch apps (target under 400 ms) and the frame rate while the snow is on.

## Testing

Unit tests cover the logic that can be wrong:
- rail shortcut mapping and which app opens;
- the counting-number easing (it starts at the old value, ends exactly on the new one, and is interrupted cleanly);
- snow geometry from a fixed seed: drift height limits, that narrow panels get one mound, that corner rolls stay within their length, and that overhangs follow the drift;
- the snowman's step order and timing;
- the season rule for the snow toggle's automatic setting;
- that the 3D scene pauses while a page is open and resumes after.

There are no visual layout tests. Each building PR includes Sample-mode screenshots for the owner.

## Privacy and security

No change in what data is shown, stored or sent. Badges stay counts only. The Vault and career pages keep their Touch ID step. The snow and snowman are decoration with no data. No new way in or out, so no security audit checkpoint; the next audit's list gets the new frame and the Motion dependency.

## Spec changes needed (SPEC.md is private, updated at the end of each PR)

Section 7: replace the computer-overhaul lines (Mac-style all-in-one, left app list, bezel) with the full-screen page, dive-and-glow opening, push rail, aurora glass, Tanker/Satoshi/SF Pro type, glossy capsule bars (blue to ice, gold to ice in the Vault), and the snow theme with the tree and snowman.

## Left to the builder

- Exact layout of each app within the kit, following Hick's law (about four main actions per screen at most) and the no-text-blocks rule.
- Drawing the icon set.
- Exact timings within Balanced.
- Each building's aurora tint.
- Which room screen opens which app.
- The tree's spot on each building's page.
- The Belt elements' exact look.
- How to meet the performance targets.

## The assistant's calls (check these)

1. Snow toggle: Off / On / Auto, with Auto turning snow on from December 1 to January 6. The control sits in the rail's footer.
2. Snowman frequency: at most once per page visit, and only after the page has been open about 20 seconds.
3. Snow PR second, so the theme is usable this December.
4. The tree and snowman appear on every building's computer, with the robot in that building's colour.
5. Asteroid side monitors stay decorative and the main desk screen opens the computer; in the two station rooms, each screen opens its own app.
6. Unbuilt buildings show one "under construction" page in the new frame.
7. When the rail pushes, the page narrows and reflows; it does not slide off the right edge.
8. The Flight School skills web has no top panels, so it gets falling flakes and rail snow only, with no tree or snowman.
9. Snow that a fallen snowman adds to a drift resets the next time the page opens.
10. The Touch ID step stays where it is today (once per app session, when the Vault or a career page is first opened) and runs before the dive into the page.
