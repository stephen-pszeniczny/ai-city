# Opportunity Office pages and the weekly platform check (design)

Parent: `2026-12-08-visual-redesign-stage-8-design.md` (stage 8, PR 5). Mockups: `docs/superpowers/mockups/2026-12-11-stage-8/1-opportunity-office-platforms.html` (three layouts) and `2-opportunity-office-platforms-extras.html` (the chosen layout with extras). Supersedes the check-interval rules of `2026-11-22-opportunity-office-platform-tracker-design.md`.

## Intent
Owner (2026-12-11): checking platforms was clumsy. Opening a platform and then separately stamping it is two steps in two places, the 3-day rule for active platforms made "due" pile up, and Mission Control had no weekly progress. Make a check one click, make once a week enough, and show progress toward "every platform that counts, checked this week" in Mission Control too.

## Goals
- **Open is the check.** Pressing Open on a platform opens its login page and records a "nothing new" check at once, with a 5-second Undo toast. A checked platform shows "Checked today ✓" with **Found something** (opens the log-a-project form; saving it records a "found" check) and **Open again** (never a second check in the same week).
- **Weekly rule.** A platform that counts is due once per Monday-to-Sunday week; one check in the week is enough. Counts: applied, assessment, onboarding, active. Not counted and never due: not applied, rejected. Paused stays a monthly check and does not count. The 3-day and 7-day rolling intervals for the four counted statuses go away.
- **Weekly goal.** "N of M checked this week" (M = platforms that count), shown on the Platforms page, at the top of Mission Control's Daily plan, and at the top of the Sunday check-in's platform section, which then shows the same list as the Platforms page's "To check" group instead of its own copy.
- **Platforms page, layout A with extras** (owner's pick, 2026-12-11): hero with the weekly bar, an **Open next** button (first platform still to check), last-6-weeks mini bars; groups To check / Checked this week / Not counted; per row a Mon-Sun strip of the days checked (today outlined), a hit-rate chip ("found 3 in 12 checks", or "no finds yet"), an active-projects count, status, pay and resume chips; the profile editor opens in place from the platform's name. Not-counted rows are dimmed (Mark applied on a not-applied one).
- **Log page** in the same kit: hero with open/active counts and the pay floor, a glass row per project with status, pay in both currencies, hours, the "below floor" flag and one-tap status moves; Log a project in a glass card with Cancel; an Undo toast after logging.
- **Undo everywhere** (owner's rule 2026-12-11): Undo after a check and after logging a project.
- Same kit as the Vault pages: aurora glass in Opportunity Office's aqua, capsule bars, no paragraphs, Touch ID step unchanged.

## Non-goals / anti-goals
- Nothing is fetched from any platform; no credentials stored; no platform content copied. Unchanged privacy rules (section 12).
- No platform name, pay or project detail in Mission Control or on the belt: those show counts only ("2 of 4"), with no Touch ID, like the existing badge.
- No new nags: nothing turns red, no reminder beyond the existing Sunday round and badge.
- Failure even if it works: a check recorded that the owner did not intend and cannot take back; a platform counted that shouldn't be (not applied, rejected, paused); the weekly count disagreeing between the three places it shows.

## Behaviour details
- Week = Monday to Sunday of the Mac's local date (the same week the plan uses). A check made on the Sunday check-in counts for the week that day belongs to.
- "Checked this week" means at least one live check row dated in the week, from Open, from "Found something", or from the old Nothing new/Found something buttons if they remain anywhere.
- Undo of a check marks that check row undone (rows are never deleted), so the platform is "to check" again and the hit rate ignores it.
- Open records the check once per platform per week at most: a second Open the same week only opens the page. (Undo then Open records again.)
- Hit rate = checks of outcome found divided by live checks, all time. The history bars use the platforms that count today for every past week (an approximation; stated in the page's tooltip, not a paragraph).
- Belt badge for Opportunity Office: "N platforms to check" now means platforms that count and are not checked this week.
- A platform that moves from not applied to a counted status mid-week joins the week's goal immediately.

## Approaches (chosen: 1)
1. **Calendar-week rule, Open records the check (chosen):** simplest to explain ("once a week"), one click, same week as the plan.
2. Rolling 7 days since the last check: a platform checked Thursday is due again next Thursday. Spreads checks out, but the weekly goal and the history bars then have no clean week to count against.
3. Keep the old per-status intervals and add a weekly goal on top: the goal and the due list would disagree.

## Constraints
- Counts-only endpoint for Mission Control (no Touch ID): `{"checked": n, "counts": m}`; the Platforms page gets the rich data behind the existing key.
- Migration for the undone mark on checks; the never-delete trigger stays.
- Settings: the four counted statuses no longer use `check_days`; paused keeps its monthly interval. Existing settings files with `check_days` for those statuses must still load (ignored, not an error).
- Tests first for the pure parts (week boundaries, who counts, hit rate, history); a live check in Sample mode; Opus review; SPEC.md section 8 (private) updated after approval.

## Left to the builder
Exact response shapes beyond the above, how Open next picks between equally due platforms (settings order), the mini-bars' look, wording of toasts, where the weekly strip sits in the Daily plan page, and the Log page's glass-row details.

## Size
A project: backend (week rule, undo, counts endpoint, migration) then front end (Platforms, Log, Mission Control strip, Sunday check-in section). One plan, one PR, native execution, one Opus review.
