# Visual redesign stage 7: day/night cinematic and robot jobs

Date: 2026-12-07. Part of the visual redesign (docs/superpowers/specs/2026-12-01-visual-redesign-design.md, stage 7).

## Intent

The belt should feel alive. Two things carry that in this stage:

1. **The sky change is an event you see.** Today, opening the app after a sunrise or sunset jumps straight to the new mode, so the owner almost never sees the change. The Mac sleeps in the mornings, so most opens are in the evening, after sunset.
2. **Robots look like they keep their buildings running.** Today every robot sits at its desk all day. In this stage they leave now and then to tend their asteroid's own features, and they are always back at the desk when the owner visits.

Success: an evening open shows day first, then a slow change to night with Earth's cities lighting up in a wave. From the belt, now and then a robot is out working at a dome, a pit or a garden. Clicking that asteroid always finds the robot at its desk, typing.

## Goals

- On open after a sunrise or sunset has passed, show the previous mode first, then play the transition once.
- The transition: the existing day-to-night look changes (sun, station lights, stars, glow) plus Earth's city lights switching on (or off at sunrise) in a staggered wave that follows the edge of night.
- The same transition replaces today's plain 20 s fade when sunrise or sunset passes while the app is open.
- The 7 asteroid robots do small jobs at their own asteroid's surface features, mostly staying at the desk.
- A robot that is out when its asteroid is clicked rushes back during the flight in and is at its desk working on arrival.

## Non-goals

- The two station robots (Mission Control, the Vault) get no jobs. Their behaviour is unchanged.
- No feature models move or react (the dish does not turn, the crane does not swing). Possible later, one asteroid at a time.
- No camera movement for the transition.
- No sound.
- No change to when the app thinks it is day or night (the backend's sunrise and sunset for the configured location stay the source).

## Anti-goals (a failure even if it technically works)

- The transition ever blocks the owner: no input locked, no waiting, no camera taken over.
- A robot ever seen leaving the desk, or away from it, in its own desk view.
- A robot that clips through rock, its desk, a feature, a pad, a rocket or a level-up piece.
- Stutter or frame drops (budget: about 60 fps on High, 30 on Balanced), including during the wave.
- A busy belt: several robots wandering at once.
- The transition playing when nothing changed (same mode as last time).

## Decisions made by the owner (2026-12-07)

- **Jobs are unique per asteroid** (A), each at that asteroid's own features, not a shared set of chores.
- **The robot stays put while visited.** In an asteroid's desk view the robot never leaves the desk. Jobs happen only when that asteroid is not being visited.
- **The camera stays put during the transition.** It plays around the owner, who can click buildings as normal.
- **Glide and gesture** (approach A below): the robot floats along a path and does arm gestures at each spot; the features do not react.

## Approaches considered (robots)

- **A. Glide and gesture (chosen).** The robot floats off its chair (the off-chair `RobotAway` system the Vault greeting already uses), glides along a curve that hugs the rock, and plays an arm gesture at each spot. Jobs live in one data table; one belt-wide schedule decides who goes out when. About 3 to 4 PRs. Chosen because robots are small from the belt, so motion and timing do most of the work.
- **B. A plus reacting features.** The dish turns, the crane swings, the sprinkler sprays. Much more life, but it reworks all seven asteroids' feature models and their clearance tests; roughly double the work. Deferred.
- (Rejected early: a shared set of generic chores for every robot. Every asteroid would look alike.)

Day/night has one sensible way: a remembered last-shown mode plus a shader-driven wave. Repainting the night-light texture each frame was the only alternative, and it would stutter.

## Design: day/night

### The remembered mode
- The browser stores the last mode actually shown (day or night), next to the existing sky-choice setting (`aicity.sky` in `frontend/src/belt/dayNight.ts`). It is a per-viewer convenience: guarded reads and writes, and if storage is blocked or empty there is no cinematic (just show the current mode).
- On open, with the sky choice on **Auto**: if the backend's answer differs from the stored mode, show the stored mode instantly, then play the transition once. If it matches, show it and play nothing. Update the stored mode when a change starts (a reload mid-change then simply shows the new mode).
- With the sky choice on **Day** or **Night**, the stored mode is updated but nothing plays (the override wins).
- Pressing Day, Night or Auto during the transition skips it: the existing quick button fade (3 s) takes over from wherever the scene is.

### The transition
- Duration: about 20 s (today's `LOOK.dayNight.fadeSeconds`), tunable in the look-settings file.
- Everything that today blends between day and night (sun strength and direction, fill light, earthshine, stars, station window glow, moon, atmosphere glow) keeps blending as now.
- **City-light wave:** instead of every light brightening together, each light switches on when the edge of night sweeps past it. Each light gets a small random delay so they sparkle on, with the brightest cities (the existing megacities) a touch earlier. At sunrise the lights go out in the same wave, in reverse. This runs in Earth's shader from one progress value; nothing is repainted per frame.
- Used both on open (as above) and when sunrise or sunset passes with the app open (replacing today's plain fade).
- **Reduced motion** (designer's call, revised at planning 2026-12-07 to match the existing reduced-motion rule, where the sky already switches instantly): no cinematic; the current mode shows at once.

## Design: robot jobs

### The jobs (one set per asteroid, at its existing features in `frontend/src/belt/surfaceLayout.ts`)

| Asteroid (id) | Jobs |
|---|---|
| Opportunity Office (`jobs`) | adjusts the scanning dish; peeks into the observatory dome |
| Post Office (`mail`) | checks the launch hangars; waves a rocket off (only when one really launches, see below) |
| Training Bay (`gym`) | glides a lap through the lit hoops; polishes the rover |
| Shipyard (`projects`) | peers into the drill pit; works the crane controls |
| Crew Quarters (`relationships`) | waters the garden bubble; knocks on a cabin door |
| Flight School (`career`) | walks (glides) the runway; taps the windsock light |
| Data Core (`library`) | wipes a crystal spire; adjusts the satellite dish |

The exact gesture for each (reach, wipe, tap, wave, peer) is the builder's to pick and tune; each job should read as different from its neighbours. Unbuilt asteroids do their jobs too, at the same features; the hologram and scaffolding stay where they are and must be clear of the paths.

**Waving a rocket off (designer's call, 2026-12-07).** Robot jobs never cause or wait for a launch, and the two schedules stay independent. The Post Office robot's job is checking the hangars. If a rocket happens to launch from one of its hangars while the robot is out, the robot turns and waves as it leaves; otherwise there is no wave. The robot reads the traffic schedule's `launched` list and does not change it. Job spots beside hangars and visitor bays keep clear of a rocket's take-off and landing paths, and the path tests cover that.

### Rhythm
- Mostly at the desk. Every few minutes one robot goes out; rarely two at once, never more. It spends about 20 to 40 s on its job (one or two spots), then glides back and sits down.
- All timing (how often, how long, glide speed, the cap on robots out) lives in the look-settings file, like the rocket traffic.
- One belt-wide, seeded, pure schedule (modelled on `frontend/src/belt/traffic/trafficSchedule.ts`) decides who goes out. A robot whose asteroid is being visited, or whose asteroid the camera is flying to, is never picked. Nor is one whose asteroid the camera left in the last minute or so (a short cooldown, tunable; designer's call), so the robot never gets up while the flight out still shows the deck up close.
- While a computer screen is open (`hold`), no new job starts; a job in progress finishes as now with other belt motion (or pauses with it, matching what the rest of the belt does).

### Rush back
- When an asteroid is clicked while its robot is out, the robot glides back fast along its path during the ~3 s flight in, sits, and is typing on arrival. It must be seated before the camera is close enough to show the deck in detail.
- Reduced motion: the robot is simply at the desk.
- The station flights are unaffected.

### Motion
- Off the chair, the robot floats (no legs; same look as the Vault greeting). Paths are smooth curves that hug the rock at a small height and stay clear of the desk, features, pads, visitor bays, the hologram, level-up pieces at every tier, and the desk-view flight path. Pure layout tests check clearances, as `surfaceLayout` tests do today.
- Leaving and returning to the chair reuses the greeting's rise and sit, including the hand easing (no jumps; the greeting test style that checks every step for jumps applies).
- Paths are worked out in deck coordinates so they stay true when the asteroid grows with level-ups (up to about 1.3x).

## Constraints

- Performance: no per-frame allocation (follow the scratch-object pattern used in `armPose`); robots far from the camera keep using the lighter "far" detail.
- Belt XP growth and level-up scenes keep working; a level-up scene on an asteroid sends its robot home first (or the schedule does not pick it).
- No data involved: jobs are decoration only and carry no information.
- No sound.

## Left to the builder

- Gesture choreography per job, glide speeds, curve shapes, and the exact tuning values.
- How the wave's delay is distributed and how the megacities lead.
- PR split (expected: day/night first, then the robot schedule and motion system with one asteroid, then the remaining six).
- Whether a job in progress pauses or finishes while a computer screen is open (match the rest of the belt).
