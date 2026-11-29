# Flight School screens: skills web front door and five apps (design)

> Public file. Example values only. Real skills, logs, examples and the resume live in the
> Personal database. Builds on `2026-11-26-flight-school-design.md` (the engine, already built)
> and `2026-11-26-computer-overhaul-design.md` (the desk computer and its design kit).

## Why

Flight School's engine works (monthly drafts, proposals, competencies, resume, the `/flight-log`
helper), but nothing of it can be seen in the app yet. The owner wants to open Flight School's
computer and see, at a glance, **how his skills are growing and what to work on next**. The skills
web is that front door: a dense, realistic web in the style of an Obsidian "second brain" graph.
The other five apps hold the monthly log, competencies, archive, resume and study.

## Goals

1. **Skills web as the front door.** The Skills app opens first when Flight School's computer is
   opened. It shows growth and what's next before anything is clicked.
2. **Monthly log in the app.** Write the month's dump with the rules shown as chips, then review
   Opus's proposals one at a time, each beside the words it came from.
3. **Competencies, Archive, Resume, Study** as visual screens in the design kit (chips, bars,
   dots, short labels; text only where the regulator requires sentences, and only in an editor).
4. **Outside the computer:** a "Log due" belt badge, a **Study** chip in the Sunday check-in, the
   Touch ID lock, Sample-mode data, and Flight School joining Belt XP.

## Non-goals

- Any change to the engine's rules, the proposal schema or `/flight-log` beyond what the screens need.
- Resume tailoring, cover letters, Data Core (later; the web is built so Data Core can reuse it).
- A local-model **Analyse** button flow beyond calling what the engine already has (`flight_local`).
- Phone access (Flight School is sensitive data, never on the phone).

## Anti-goals (a failure even if it works)

- **Generic or cartoonish visuals.** The owner rejected flat, chip-covered sketches as "slop". The
  web must look like the approved v4 mockup: realistic glow, depth, hair-thin links, density.
- Long text on screen (spec section 7). Competency example text appears only inside its editor.
- Anything a proposal adds that the owner didn't state; tick-all approval that skips reading.
- Main-job specifics on screen or in Sample data (spec section 5).
- Study that nags, turns red or fills free time.

## Constraints

- Career data is sensitive (spec section 4): a **third Touch ID lock** (`career`), the same pattern
  as the Vault's and Opportunity Office's (`vault_lock.py`'s lock class, own key header, asked once
  per app session in Personal mode, forgotten on mode change). The belt badge needs no Touch ID and
  is a count/state only ("Log due" or nothing). Sample mode: no lock, made-up data only.
- The XP routes need no Touch ID (counts only, as today). `xp_rules.py` already holds Flight
  School's rules; they switch on with these screens.
- No new dependencies. The web uses three.js and React Three Fiber (already installed) and
  three's own post-processing (`three/examples/jsm`: EffectComposer, RenderPass, UnrealBloomPass,
  OutputPass).
- STRICT tables via numbered migrations; never edit an applied migration (018 is the newest and
  has run on the real database). Rows are never hard-deleted.
- Competency example limits come from `competencies.py` (`LIMITS`: situation 300, action 1650,
  outcome 300 characters), never re-typed.
- After changes to locks, imports or anything an AI model can drive, a security audit checkpoint
  is due (CLAUDE.md). This work adds a lock and routes over the proposal flow: say so at the end.

## Approaches considered

**How the skills web is drawn inside the computer screen.** The desk computer is a DOM overlay on
top of the belt's 3D canvas, which keeps rendering behind it.

1. **A second React Three Fiber `<Canvas>` inside the Skills app window (chosen).** Self-contained,
   testable, reusable by Data Core; its frame loop stops when the app is hidden or closed. Cost:
   two WebGL contexts while Skills is open; measured, expected fine on the owner's M5.
2. Render the web inside the belt's canvas and show it on the screen: one context, but couples
   Flight School to the belt scene, much harder to build and test, poor reuse. Rejected.
3. A flat 2D graph library: can't produce the approved glow and depth, adds a dependency. Rejected.

**How proposals are reviewed.** (a) **One at a time (chosen by the owner):** a card per proposal
with the quote from the dump it came from, Accept / Edit / Reject with keys A / E / R. (b) A grouped
list with tick-all: faster, but invites approving unread items, against the "only what I stated"
rule. Rejected.

## Design

### The skills web (Skills app, the front door)

The approved reference is the v4 mockup, committed at
`docs/superpowers/mockups/2026-11-28-flight-school/skills-web-v4.html` (made-up data; how to view it
is in its header comment). The builder reproduces it, not reinterprets it: its shader, layout and
hover code are the starting point and its values the defaults below. The other two files in that
folder are the approved Monthly log review (option A) and the drafts of the other apps.

**Nodes** (one `THREE.Points` cloud with a custom glow shader; additive blending):

| Kind | What it is | Look |
|---|---|---|
| Overview | One orb pinned at the centre | Small soft white orb, faint lines to the 7 hubs. Label "Overview" always shown. Click opens the Overview panel. |
| Category hub | The regulator's 7 competency categories | Large orb in its category colour; label always shown. |
| Competency | The 34 competencies | Ready (has a ready example): small lit orb. Still to do: hollow grey dashed ring, slowly rotating. |
| Next | The suggested next competency (see below) | No ring: a soft white orb whose glow rises and fades over about 5 s (0.25 → 1.0). |
| Skill | `fs_skills` | Glowing orb in its primary category colour: white-hot centre fading into the colour, then soft spill. **No outer ring.** Size grows strongly with level: `size = 4 + 6 × level` (level 5 ≈ 3.4 × level 1). |
| Evidence | Accepted bullets (around the skills they name), examples (around their competency), courses/tasks (around their skill) | Small points clustered tightly around their anchor, tinted toward white; the latest log month's are brighter. They give the web its density and grow it month by month. |

**Colours** (category hues, softened ~22 % toward white for orbs, as the owner preferred the
first mockup's brightness with the later hues): Technical `#2fa8ff` ion blue · Communication
`#19f0d2` aqua · Project & financial `#ffc21a` solar gold · Team `#9d5cff` ultraviolet ·
Professional accountability `#ff5a3c` ember · Social, economic & environmental `#4cc93a` green ·
Continuing learning `#e23cf2` magenta. Contrast-check them on the black background; small shifts
are the builder's call, the hues are not.

**Links:** hair-thin additive lines coloured from both ends (blended 25 % toward white), brightness
by link strength: skill↔hub, skill↔competency (`fs_skill_links` supports), skill↔skill (related),
evidence↔skill, example↔competency, Overview↔hub (drawn, no physics). Faint particles drift along
skill→competency links and the latest log's evidence links.

**Layout:** a 3D force simulation run once on open (links pull, nodes push apart, evidence pulled
tightly to its skill, hubs gently pinned on a tilted ring, Overview pinned at the centre, speeds
capped so it never explodes), then a slow drift (±1.6 units) and a 1–2 % glow pulse. Slow
auto-rotate; drag to orbit, scroll to zoom. On open the web **builds in by month**: older evidence
fades in first, the latest log's last (about 3 s).

**Brightness and hover (exact behaviour the owner asked for):**
- Nothing hovered: every orb at **40 %** brightness; only the 7 hub labels and "Overview" shown.
- Hovering a node: that node and its **direct** connections at full brightness, with labels;
  **every other skill in the same category** half-lit with its label shown; nodes in **other
  categories reached by a link from this category** lit at about 40 % (no label), and those
  cross-category links drawn brighter; everything else fades to about 3 %. Links touching the
  hovered node brightest. Hub labels of other categories stay visible but dimmed.
- Click: the camera eases to the node and a Liquid Glass side panel opens:
  - Skill: name, category, level bar (5 segments) and "up in the October log" if so, evidence count, new
    in the latest log, competencies supported, its top recommendation, **Send to to-dos**.
  - Competency: status, skills feeding it; for Next, the suggested course or task and **Send to to-dos**.
  - Hub: ready / total in the category, skill count.
  - Evidence: its kind, month and linked skill (its text is not shown on the web).
  - Overview: competencies ready, skills and levels gained this year, months logged and the last
    one, next log due, study this month, resume version, strongest and thinnest category.
- Clicking empty space closes the panel; Escape too.

**What's next (owner agreed):** the still-to-do competency with the most of the owner's existing
skills linked to it; ties broken by the most recent open recommendation's skill, then by
competency id. Shown as the breathing orb and a small glass bar bottom-left ("Next: … · free
course, 6 h") that flies the camera there.

**On-screen numbers:** top-left, three large numbers with small captions: competencies ready
(N / 34), skills grown in the latest finished log (with ▲, captioned "in the October log"), skill count. Colour key bottom-right. Nothing else.

**Moments:** an approved level-up (seen on next open after the month's review) swells the orb,
flashes and settles at its new size over about 0.9 s; a new skill fades in and is pulled into place.

**Comfort and speed:** Reduced Motion turns off drift, particles, build-in and camera easing. The
canvas's frame loop is `never` when the Skills app isn't the open app or the computer is closed.
Hover picking is screen-space nearest-node (as in the mockup) or the builder's faster equivalent.
Target: smooth at a few hundred nodes; measure frame rate live. Pure functions (layout step,
sizing, next-competency choice, hover sets) are unit-tested; drawing is checked by eye.

### Monthly log

- **Write-up view** (when the month isn't analysed yet): month title and a "Draft · saved" chip;
  the rules as chips (General level only · No names · No documents or IDs · No meeting details ·
  Side work: no project names); one text area that autosaves (`save_draft`); **Paste iPad notes**;
  **Ready for analysis**, after which a chip says to run `/flight-log` in Claude Code (default) —
  or, when `[career] ai = "local"`, an **Analyse** button that runs the engine's local path.
  Photos are never uploaded in the app (they're shown to Opus in Claude Code only).
- **Review view** (owner's choice A), when proposals are pending: progress bar and chips per kind
  (Bullets 4/6, Examples, Levels, Resume, Courses); one focused card with a slight stack behind it;
  the card shows kind (chip in its category colour), the proposal set large, and **the quote from
  the dump it came from**; Accept / Edit / Reject (keys A / E / R). Edit opens the proposal's
  fields in place (examples respect the character limits). When none are pending the month is
  done (the engine saves the progress check, bumps the resume version, ticks the to-do) and the
  view shows the month's summary chips.
- **Source quote (engine change).** Today's proposal payloads have strict field sets
  (`flight_proposals.py`) and no quote. Add an optional `source` field (text, ≤ 300 characters,
  copied word for word from the dump) to every kind; it lives in the payload JSON, so no migration.
  Update `validate_proposals`, the `/flight-log` skill and the local prompt to fill it. Cards
  without one (older proposals) show "No quote given". The quote is shown only on the review card.

### Competencies

**Writing an example is not meeting the competency (owner, 2026-11-28).** An accepted example
lands as a **draft**; a competency counts as ready only when the owner marks one of its examples
**ready**: his own judgement that it meets the regulator's standard. Coverage bar and "N / 34
ready"; seven rows (one per category) of dots: filled = ready, outline = in progress (has draft
examples), dashed = no example yet. Click a row or dot: its examples as cards showing situation / action /
outcome **fill bars against the limits** (amber near the limit), status, month; **Open to edit**
(a sheet with the three text fields and live counters) and **Mark ready** (or **Back to draft**,
the owner's own choice; editing alone never changes the status). Example text is shown
only in that sheet.

### Archive

The growth timeline: one column per logged month, competencies ready (blue) with levels gained
stacked on top (green); the current month outlined. Clicking a month shows its chips (+N ready,
levels up, bullets, study time, resume version) and its bullets (short lines; first few, then
"+ N more").

### Resume

Version label ("v5 · Nov 2026"), version count, **Export Word file** (engine's export). Sections as
glass cards with item counts and "+N this version". "Changed in vN" as short green-edged lines.
"Platforms to update" chips (Opportunity Office's snapshots older than the current version).
Editing items beyond approving proposals is not in scope.

### Study

This month's total; weekly target chip ("none" by default) with **Change**; weekly bars; one-tap
**+15 min / +30 min / +1 h** with a skill picker; recommendations as rows (skill chip, title,
Free/price · hours chip, **→ To-dos**). No red, no streaks, no reminders.

### Outside the computer

- **Belt badge:** "Log due" when last month isn't done (from the reminder day on), else nothing.
- **Sunday check-in:** a **Study** chip beside the usual event chips, added only when tapped.
- **Robot monitor:** counts only, like the other buildings ("12 / 34 ready").
- **Belt XP:** Flight School's rules switch on in PR 5, when the building is finished (they're
  already in `xp_rules.py`).
- **Sample mode:** made-up skills, months, examples, a resume and study entries (generic titles,
  nothing from the owner's real data or main job), enough to make the web dense.

### Web routes (all behind the `career` lock except the badge)

Read: the web graph (nodes, links, levels, months, next), overview numbers, month status and draft,
pending proposals, competencies with examples, archive months, resume (sections, version, changes,
platforms to update), study (totals, weeks, target, recommendations). Write: save draft, decide
proposal (accept / edit / reject), edit and mark-ready an example, export resume, log study, set
target, send recommendation to to-dos, run local analysis (local mode only). Unlock route as the
other locks. All inputs validated strictly; the server enforces the key on every route.

## Decisions from the builder check (Claude's calls unless marked)

- **Platform assessments are not evidence on the web for now.** They are free-text tags on
  Opportunity Office's profiles with no skill link and no month; matching by name would be fragile
  and a link table is new scope. Evidence is bullets, examples and courses/tasks. Revisit with Data Core.
- **Recommendation hours:** an optional `hours` number (0.25 to 500) joins the recommendation payload,
  stored in a new nullable `fs_recommendations.hours` column (migration 019; the table keeps no
  payload JSON), allowed by `validate_proposals` and asked for in `/flight-log` and the local
  prompt. Chips show hours only when present ("Free" alone otherwise).
- **"This month" means the most recently finished log month** (the month whose review finished last,
  e.g. the October log reviewed in November). Captions name it ("3 skills grew in the October log");
  brighter evidence, "up in the … log" and "new in the latest log" all use that same month, so the numbers
  and the build-in order agree. Level events count toward the log month they came from.
- **"Ready for analysis" is not stored.** It only shows the next-step chip; the dump stays editable
  until proposals exist (the engine's `proposed` status), then the review view takes over.
- **Evidence placement:** bullets cluster around the skills named in their links (unlinked bullets
  are not drawn); examples cluster around their competency node; courses and tasks around their skill
  (open, sent and done; dismissed ones are not drawn). Study sessions are not nodes (they show in Study).
- **Example status (owner's decision):** accepted examples are saved as `draft` (today the engine
  saves them as `ready`; change `_apply_example`). New store methods: edit an example (limits
  enforced, status unchanged) and set its status (draft ↔ ready). XP stays as written: only ready
  examples earn `EXAMPLE_XP`, so XP arrives when the owner marks one ready. The skills web's lit
  competencies, coverage and the progress check all use ready examples only.
- **Source quotes are checked, not enforced:** the server compares the quote with the draft after
  normalising whitespace and case. A quote not found doesn't reject the proposal; its card shows a
  "Not found in your write-up" warning chip so the owner looks closer.

## Build order (about five pull requests, plus one before 1 December)

0. **Engine changes, merged before the first monthly run on 1 December:** accepted examples saved
   as `draft`; the optional `source` and `hours` payload fields in `validate_proposals`; the
   `/flight-log` skill and local prompt asking for them; edit-example and set-status store methods.
   Otherwise the first run would use the old rules.
1. The `career` lock, unlock and badge routes, Sample data, the "Log due" badge, robot monitor
   counts, apps registered (Skills first) as "coming later". Each later PR adds the routes its
   screens use.
2. The skills web and the Overview panel.
3. Monthly log: write-up and one-at-a-time review (plus the proposal `source` quote if needed).
4. Competencies and Archive.
5. Resume, Study and the check-in Study chip; Flight School marked built on the belt
   (`BUILT`, its sign comes down and the spaceship landmark shows) and joins Belt XP
   (`EARNING_BUILDINGS`); README/runbook notes; security audit checkpoint.

## Left to the builder

- Exact shader maths, bloom strength (start: 0.7 strength, 0.45 radius, 0.3 threshold), spring
  constants and particle counts, as long as the result matches the v4 mockup by eye.
- Route paths and response shapes; how the web graph is assembled server-side.
- Component structure, file layout and test split.
- Contrast tweaks to the category colours (hues fixed).

## Experience tracker (added 2026-11-28)

Months of experience toward a target, counted automatically from a start date.

- **Counting:** whole months completed since the start date, minus any months the owner marks as paused. Never negative. The target defaults to 24 months and is a setting.
- **Private:** the start date, target and paused months are optional `[career]` settings. Tracked files only ever hold made-up dates.
- **Lock:** served only by a keyed Flight School route. It is not part of the no-key belt badge or the robot's monitor. Sample mode uses an invented start date and never reads the real one.
- **Screens:** a ring in the Overview orb's summary (PR 2) and a line in the Archive (PR 4), both labelled as the owner's own estimate, because the regulator may count from a different date. The ring fills to the target and stops there. PR 1 builds the engine, the route and a read-only `flight.py experience` command only.
- **Not tracked:** hours.
