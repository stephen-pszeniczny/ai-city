# Stage 8, PR 4: The Vault pages (design)

Parent: `2026-12-08-visual-redesign-stage-8-design.md`. Mockups: `docs/superpowers/mockups/2026-12-10-stage-8/1-vault-income.html`.

## Intent
Rebuild the Vault's three apps in the settled kit (aurora glass frame, gold-to-ice capsule bars, hero, check rows, no paragraphs) so they match Mission Control's pages. Same data, same rules.

## Goals
- Income in layout **B, Months first** (owner's pick, 2026-12-10): a slim top row (hero with goal bar, Monthly Net, Annual Gross, Tax Set Aside with its "placeholder" chip); the six-month stacked chart takes most of the page with a dashed goal line; side-work platforms as a sideways masked carousel of cards; main-job pay (list, Add pay, edit, remove until confirmed) reached from the page without crowding the chart.
- The Touch ID step restyled in glass (fingerprint, Unlock, Mac password as the fallback). Same behaviour as today: once per app session, before the dive.
- Side work and Statements rebuilt in the same kit after Income (no mockups needed; same patterns).

## Non-goals / anti-goals
- No change to what is shown, stored or sent; badge stays counts only; the Touch ID lock stays.
- No new tile for side hours (it was in mockup A only).
- The Vault room's several clickable 3D screens: not here; one combined PR with Mission Control's room later.
- Failure even if it works: text blocks, a page slower than 400 ms to open or switch, chart colours that lose contrast on the glass.

## Approaches
1. **Per app, Income first (chosen):** one PR each for the Touch ID step plus Income, then Side work, then Statements. Small, checkable live.
2. All three in one PR: fewer merges, a large review and a harder live check.
3. Restyle only (CSS on old markup): cheapest, but cannot reach the layout the owner picked.

## Design calls (assistant's, for the owner to correct)
- Gold glow and gold-to-ice bars via the existing Vault tint; chart source colours: main job gold, the first platform blue, the second green, further platforms from the kit palette.
- Main-job pay sits in a second panel under the chart, collapsed to the latest rows with "Add pay"; the pay form opens in place, as in the Mission Control apps.
- Pure helpers (goal fill, month stacking scale, pay status) keep their tests; any new pure logic gets tests first.
- Verified live in Sample mode with a screenshot in the PR; Touch ID step checked on the Mac.
