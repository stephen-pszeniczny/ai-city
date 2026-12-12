# Stage 8, PR 7a: faster station flight and "Desk view" button (design, 2026-12-12)

Parent design: `2026-12-08-visual-redesign-stage-8-design.md`. PR 7 is split: this is 7a; the XP
bubble, ticker and badges are 7b.

## Intent

The flight into the station feels too long, and leaving a computer page should be an obvious,
labelled button.

## Flight speed

The owner tried a test version on 2026-12-12 and is satisfied with its speed. Keep it:

- Smoothness limits doubled in terms of playback: `maxTurnRate` 1.8, `maxSpeedChange` 72,
  `maxTurnRateChange` 10. This replaces the limits set on 2026-12-02.
- `toStationSeconds` 4.9, `fromStationSeconds` 4.4 (targets; easing makes the real times longer).
- Every push and brake eases in and out (`EASE_SECONDS`).
- Flying in, speed does not surge and dip inside the station.
- Room to room keeps its 5.3 s. Asteroid flights do not change.
- From the home view: in about 6.8 s (with the door pause), out about 5.7 s (both were 9.2 s).

Known and accepted: flying out still eases off through the hub, as before.

Tests that encode the old speeds and timings are updated to read the limits from the
look-settings file, and the easing and no-surge rules get their own tests.

### Approaches considered

- **Turns 2x faster (chosen).** One continuous shot, about a third quicker in and out.
- Turns 3x faster: close to asteroid flights, likely to feel whippy.
- Fade from the door to the robot: gentle turns, but loses the hallway fly-through.

## "Desk view" button

- On every computer page, at the top left just right of the rail, label always visible.
- It moves with the page when the rail opens.
- It does what "Back to the room" does today, which it replaces at the bottom of the rail.
  Esc still works.
- It sits in the page's top headroom without covering the snow tree or any panel.
- Unsaved changes are asked about exactly as they are today.

Approaches: a button on the page (chosen: label always visible); renaming the rail's bottom row
(not top left, and the label hides when the rail is closed).

## Checks

Unit tests as above, a live check in Sample mode of every building's computer page, and the
owner's look at the flight and button on the Mac.

## Privacy and security

No change to data, storage or network access. No security checkpoint.
