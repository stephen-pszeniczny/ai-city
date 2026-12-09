# Stage 8 PR 3d: Mission Control's Sunday check-in page

Owner's pick (2026-12-09): layout C, the week builder (mockup `5-daily-plan-and-checkin.html`).

**Goal:** the check-in as a week board: chips on the left (tap or drag onto a day), seven day cards in the middle with fixed blocks, added events (with remove) and a drop zone, grocery day on the left, a slim to-do review on the right, the platform check round and the finish button below. All features stay.

**Architecture:** `CheckinPanel` keeps queries and mutations; the new `CheckinBoard` draws the page. `checkin.ts` gains the pure `blockForDrop`. The old mini timeline (`timeline.ts` and its test) is deleted: nothing uses it any more.

## Review Focus
1. A chip with its own day still adds on that day at once; a chip without a day waits for a day (tap or drag); the Study chip still opens its form.
2. Past days never accept a drop; a day dropped twice does not double-add (the chip shows added).
3. Keyboard: chips are buttons, drop zones are buttons, remove has a name.
4. A week that is closed or not configured shows the same notes as before.
