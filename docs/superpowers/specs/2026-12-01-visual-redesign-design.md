# Visual redesign: design (2026-12-01)

Status: draft for the owner's approval. Nothing is built until approved.

## Intent and why

The concept, layout and buildings stay. The finish changes. The owner wants the first ten seconds to feel spectacular: real visible detail instead of specks, believable lighting, a busy but calm belt, flights so smooth direction changes cannot be felt, and computer screens that feel like premium, living web pages. Lighting is the single biggest lever.

Style rule: stylised with a thin layer of realism (believable materials, light and scale). Not photo-real, not gritty.

## Goals, non-goals, anti-goals

Goals: the eight stages below, all passing the city-feel rule (anti-goals).

Non-goals (decided): sound (maybe later); trackpad haptics (a web page cannot trigger them, so visual pulse and motion instead); snow in the 3D scene (snow is on the computer screens only); looping video backgrounds; pre-rendering and blurhash (no images to load in a local app); phone items (dvh, safe-area insets, swipe-to-dismiss sheets, predictive back, hit slop, idempotency keys) until Phase 2 phone access.

Anti-goals, each one is a failure even if it works:
1. Systems that do not mesh. Everything must feel like one city: shared lighting, one font system, one glass and motion kit. Each piece is unique and fun, with no copy-pasted parts.
2. Lag. Responses under 400 ms; a smooth frame rate on a fanless MacBook Air.
3. Clutter that is not clean. Busy is fine if tidy.
4. Text that loses visibility. Readability beats glow and effects, especially at night.
5. Losing the calm. Calm stays, with a bit more life.

## Constraints

- SPEC.md rules still apply (privacy, no day-job content, counts only on badges, Touch ID locks, local only). The tracked repo stays free of personal data; fonts with a restrictive licence stay out of the repo.
- All "how much" settings live in the one look-settings file, plus a quality setting (High default, Balanced) that pulls effects back without code changes.
- Building display names come from the settings file (code uses generic IDs), so the Post Office rename is a settings change.
- New libraries follow the tooling rules: show source, what it adds and the exact command, wait for a yes; pin to a version at least 14 days old.

## Approaches considered

A. Eight staged PRs by area, shared foundation first (chosen, recommended). Lighting, fonts and the glass kit touch everything, so doing them first avoids rework. Each PR is runnable and mergeable on its own.
B. Redesign one building at a time, top to bottom. Each building would be finished early, but every building would need reworking once the shared lighting and fonts landed.
C. One big-bang branch. Fastest to a coherent result, but a very large unreviewable diff and a long time without anything working.

The staged order below is the assistant's recommendation; the owner has not yet confirmed the order.

## The eight stages

1. **Foundation.** One lighting system (dramatic at night but never hiding detail; slightly darker night, glowing accents kept). Fonts (Fontshare; OFL fonts committable, ITF fonts kept in a local gitignored folder). Shared frosted-glass kit, OKLCH colour tokens, tabular numbers, continuous corners, the quality setting. Build-in performance budget and a frame-rate check.
2. **Station flights.** Fly toward the door, slow down, door slides open, inside is visible, then fly in and bend left (Mission Control) or right (the Vault). One stop only; all other paths are gradual curves (drone-tour smooth); never cuts into the hull; no jerk or delay before entering; no odd rotation. Flying out mirrors it. The spec's "no stops" rule was revised on 2026-12-01.
3. **Exterior and backdrop.** Sleek modern orbital hub with holographic and glowing lights, a few solar arrays, an antenna or two. The Vault exterior is redesigned to belong to the same family (options will be shown for the owner to pick). Earth: realistic land and water detail, city lights, atmosphere glow kept (more dramatic at night), size unchanged for now. Backdrop: nebula, a galaxy band in another direction, a few small distant planets (desert world, ringed gas giant) with some life, none generic. Belt rocks: varied shapes and sizes, some lit or glowing.
4. **Asteroids.** Only the desk circle is flat; the rest is rounded. Terrain and texture detail (especially at night), craters, cracks, glowing mineral veins, haze and motion in place of a flat hologram glow below or behind. Warm colours (red, orange, yellow) brightened with life; Shipyard reads as vivid orange, never brown. Each asteroid gets unique surface features (building, rover, space bubble, lights, rigs, excavation site), related but not identical, plus landing pads in differing styles (some on the side). Must keep working with Belt XP growth (up to about 1.3x) and level-up scenes.
5. **Interiors.** Decided: the desk setting is the open desk under the stars, much more detailed (wide curved desk, main screen, two decorative vertical side monitors, glowing pad edge). Mission Control and the Vault: realistic interior walls, more windows, a wide ergonomic rounded control-panel desk with the computer built in, a more spacious and welcoming room, stray buttons removed (every piece has a purpose), moving wall panels kept and made more realistic. Robots no longer phase through the chair: the chair back bends with the lean. Vault flight: robot is closer in the hallway or the hallway is wider. Level rule: every room is fully realistic from level 1; levelling up adds features (windows, panels, depth), not first-time realism.
6. **Traffic.** Ambient rockets on varied non-loop-looking paths; each asteroid has its own returning rocket (styled individually); data rockets carry real information between buildings in a distinct colour or glow (visual system first, then one event wired at a time, for example Flight School to Opportunity Office); a detailed new notification shuttle in the same style; fire trails, smoke, a small robot in the front window. Post Office is the departure terminal (rename later, "Landing Bay" suggested). A landing pad on top of the station and on asteroids.
7. **Day/night cinematic and robot behaviour.** When the app opens after a sunrise or sunset has passed, show the previous mode first, then play the slow cinematic transition once, with Earth's city lights switching on or off in a staggered wave. Manual override skips the cinematic. Robots do small jobs on their asteroid while mostly working at the desk, and rush back to the desk and act busy when the camera arrives at their asteroid.
8. **On-screen elements and computers.** XP bubble: better frosted glass, bars that fill like liquid. Ticker: frosted, bigger, better text and interactivity. Badges: visual upgrade (still counts only). Computers (supersedes the old Mac-style design): the desk screens are decorative; in Mission Control and the Vault the station rooms show several screens, and clicking one opens the full-screen page; no monitor or bezel in the opened view; belt motion pauses while a screen is open. Pages are premium web-page quality with life. Design rules below.

## Deferred to the end of the redesign (after stage 8)

- **App form (owner, 2026-12-02).** Discuss turning the app into a standalone app. Today it is a local web page served by a background service on the Mac and opened from the Dock. Options to weigh then: an installable web app, or a native wrapper with its own window.
- **Vault upgrade tiers (owner, 2026-12-02).** The armoured Vault's base already has plates and gold edging, so its level-10 upgrade (gold trim lights) and level-20 upgrade (armour plates) show less visible change than the Belt XP design promises (a visible change every 10 levels). The owner chose to leave both tiers as they are for now and revise them after stage 8.
- **Sky layout revision (owner, 2026-12-02; do after stage 8).** The planets, the galaxy and the nebulas look great but sit too close together in space. Spread them out: move one nebula to the other side of the screen (180 degrees away from where the cluster is now), make it larger with more colour variance and add some green and blue glow to it; then spread the other planets, nebulas and the galaxy out across their own side of the screen. Keep the existing constraints (clear of the station and labels, away from the sun and Earth, not washing out the stars) and extend the pure layout tests to cover the new spread.
- **Asteroid proximity of flight routes** (existing before the redesign): routes ignore asteroids, and from the behind-the-station start view the camera can pass within about 4.7 units of an asteroid centre (rock radius about 5). To be handled with the asteroid and traffic work or at the end.
- **Exit-flight frame hitch** (83 to 233 ms about 7 s into a flight out, also on `main` before the redesign): needs a feel check on the owner's Mac and a profiler run on real hardware.

## Computer-screen design rules

Use: frosted glass and frosted buttons, continuous corners, nested radii (outer = inner + padding), alpha borders, OKLCH colour and gradients (to avoid grey middles), lighter surfaces for depth in dark mode and shadows in light mode, icon stroke matched to adjacent font weight, tabular numbers, balanced headlines, grouped labelled menus with navigation icons, a few charts, carousels with masked fade-out, immersive layered backgrounds, haze and motion instead of a flat glow.

Motion and interaction: skeleton loaders, optimistic updates, view transitions, elements that expand in place, interruptible animations, blurred icon crossfades, masked reveals, staged focus that dims the rest, success pulses, win-style hover text, a short send animation on submit, rubber-band scrolling, a command menu, shortcut hints, undo toasts, big close targets for frequent actions, fewer choices per screen, under 400 ms response, animation that fades the more often something is used.

Avoid by default (allowed only when a design calls for it): arrows on every button, dot separators, overused eyebrow labels, cream backgrounds, one italic word per sentence, sparkle icons, everything in cards, numbered sections, coloured left borders, pills above headlines.

Seasonal snow theme: a toggle (like day/night) that adds snow on buttons and modules, snowman icons and interactive snow, on the computer screens only.

The owner will send a longer list of computer changes; those will be grouped and checked against these rules before stage 8 starts.

## Tools

Approved in principle (source review and exact command shown before install): GSAP (animation timelines, door sequence pacing), Lenis (smooth scrolling inside screens, not for camera flights). React Bits: cherry-pick individual components, never the paid Pro version, avoid heavy canvas backgrounds. Inspiration only, nothing installed: 21st.dev, OriginKit, Supahero, getdesign.md (not installed). Rejected: MotionSites (paid, built for landing pages), and any MCP server that sends prompts outside. Fontshare for fonts (licence rule above). Added 2026-12-02, all inspiration only (nothing installed): motion-primitives (MIT, beta, built on the Motion library), KokonutUI (MIT overall but some components carry other licences; needs Tailwind v4), Watermelon UI (free and open source; Tailwind and shadcn registry), Bklit UI (MIT charts, pre-release; the app already uses Recharts), anime.js (MIT; would be a third animation engine, so skipped unless a need appears). The app uses plain CSS, not Tailwind, so shadcn-style components would have to be ported by hand. One animation engine for the screens is to be chosen at stage 8: GSAP (approved in principle) or Motion (powers three of these libraries and suits React layout animation); flights and the hatch door need neither. kawaitech is dropped. interfaces.dev was described as the "interface-design" Claude skill: the search found two different projects (a skill named interface-design by a different author, and a design skill collection by Jakub Krehel), so the owner is asked which; nothing is installed until its source is reviewed.

## Spec changes needed

Section 7: station flights (already revised); level rule for interiors; computer overhaul (replace the Mac-style all-in-one and left app list with full-screen pages and clickable screens); Vault exterior; day/night cinematic on open; traffic rockets (was "later"); quality setting. Section 8: Post Office display name (later). SPEC.md is private and never committed.

## Left to the builder

Exact flight curves and timings, asteroid feature designs, the Vault exterior options (shown to the owner before building), font choices from Fontshare, chart choices, rocket and shuttle models, and how to meet the performance budget.

## The assistant's calls (check these)

- Frame-rate target: about 60 fps on High and no lower than 30 fps on Balanced on the owner's Mac, measured in the real app at each stage.
- Each day/night cinematic plays once per transition; reopening later shows the current mode.
- The asteroid desk setting is "open desk under the stars" (confirmed by the owner).
- The "no blurry glows" rule applies to the computer pages only; the 3D scene keeps glow, with haze and motion.
- Stage order (above) is a recommendation, not yet confirmed.

## Open items for the owner

Confirm the stage order; send the computer-change list and the font choices; send the URLs for the two missing sites; choose the Vault exterior from the options in stage 3.
