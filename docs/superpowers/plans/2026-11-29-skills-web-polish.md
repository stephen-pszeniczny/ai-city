# Skills Web Polish (PR 2b) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans (owner's earlier choice for small follow-ups) to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Make the skills web look like the approved v4 mockup on the owner's Mac: mockup-level detail in Sample mode, a glow sized to the screen, an expand button that opens the web to the full window, and short competency names the owner approved (2026-11-29).

**Architecture:** Short names live beside the official wording in `competencies.py` and travel in the web graph as `short`. Sample gets a second, once-only batch of made-up bullets so each skill has mockup-level evidence. The bloom pass sizes its buffers as if the canvas were the mockup's height. The Skills app renders its contents through a portal into `document.body` when expanded (the monitor's `transform` traps `position: fixed`), keeping the build-in clock and selection in `SkillsApp` so the remount neither replays the build-in nor loses the panel.

**Tech Stack:** as PR 2 (FastAPI, SQLite, React 19, R3F 9, three 0.187).

**Spec:** `docs/superpowers/specs/2026-11-28-flight-school-screens-design.md` (skills web; anti-goal "generic or cartoonish visuals … must look like the approved v4 mockup … density"). Owner decisions 2026-11-29: short names approved as listed below; expand button wanted; Sample looks better after the density test.

## Global Constraints

- No new dependencies. No migration (short names are code, not data).
- Never show the official competency sentence except in the clicked competency's panel, in small text (spec: no text blocks).
- Sample text is invented; nothing from the owner's real data or main job.
- Everything else from PR 2's plan still binds (lock, no stored text in the graph, Reduced Motion).

## Approved short names (verbatim)

1.1 Codes and standards · 1.2 Design constraints · 1.3 Technical risk · 1.4 Engineering design · 1.5 Verifying results · 1.6 Safety codes · 1.7 Systems thinking · 1.8 Project life cycle · 1.9 Peer review and QA · 1.10 Drawings and documents · 2.1 Verbal communication · 2.2 Written communication · 2.3 Document review · 3.1 Project management · 3.2 Planning responsibility · 3.3 Resource limits · 3.4 Financial awareness · 3.5 Seeking feedback · 4.1 Collaboration · 4.2 Resolving differences · 5.1 Code of Ethics · 5.2 Scope of practice · 5.3 Conflict of interest · 5.4 Accountability · 5.5 Stamp and seal · 5.6 Self-awareness · 6.1 Protecting the public · 6.2 Engineering and the public · 6.3 Regulatory bodies · 6.4 Sustainability guidelines · 6.5 Applying sustainability · 7.1 Professional development · 7.2 Knowledge gaps · 7.3 Development plan

## Review Focus

- Expanding, then collapsing, with a panel open: the panel stays open on the same node and the build-in does not replay. Pinned by the clock/selection being owned by `SkillsApp` (Task 4) and checked live.
- Escape order when expanded: first closes the panel, then collapses, and only then (not expanded, no panel) goes Back. Checked live.
- An older Sample database (already has the first extra batch) gets the second batch once. Pinned in Task 2.
- Bloom on a canvas taller than the mockup (expanded on a big window): no downscaling below the canvas's own size. Pinned in Task 3.

---

### Task 1: Short competency names

**Files:** `src/aicity/competencies.py`, `src/aicity/flight_web.py`, `frontend/src/api.ts`, `frontend/src/career/web/{graph.ts,panelRows.ts,WebCanvas.tsx,WebPanel.tsx}`, `frontend/src/career/SkillsApp.tsx`; tests `tests/test_competencies.py` (or where `COMPETENCIES` is tested), `tests/test_flight_web.py`, `frontend/tests/{skillsWeb,skillsPanel}.test.ts`.

- `Competency` gains `short: str` (required, 1–30 chars, unique). Values verbatim from the list above.
- Web graph: competency nodes and `next` gain `"short"`.
- Screen: Next label `Next · {short}`; Next bar `Next: {short}`; hover `{id} {short} · ready|still to do`; competency panel title `{short}`, subtitle `Competency {id} · {category}`, plus the official sentence in small muted text under the rows; evidence row "Competency" → `{id} {short}`. `competencyName` is removed (no other callers).
- Tests: all 34 have a unique short name ≤ 30 chars; graph carries `short`; panel rows and labels use it.

### Task 2: Mockup-level Sample detail

**Files:** `src/aicity/sample_data.py` (`FLIGHT_EVIDENCE_MORE_KEY = "sample_flight_evidence_more_seeded"`, `seed_flight_evidence_more`, called right after `seed_flight_evidence`), `tests/test_sample_data.py`.

- Inserts more made-up bullets into the six done months (proposal_id NULL), once, only when the first extra batch's key is set; refuses a non-Sample database.
- Target after all seeds: every skill has at least `3 + 3 × level` evidence points and the total is 330–380 evidence nodes (the mockup's density); latest month keeps ≥ 10 fresh. Higher-level skills get more.
- Text: invented lines, unique, ≤ 300 characters, each naming 1–3 existing Sample skills; module-level tuples (generated from small invented phrase lists is fine).
- Tests: density targets above via `web_graph`; once-only on an older database; refuses Personal; text only from the module's lists. Existing tests keep passing.

### Task 3: Glow sized to the screen

**Files:** `frontend/src/career/web/WebScene.tsx`, new pure helper in `frontend/src/career/web/motion.ts`: `bloomScale(cssHeight: number): number` = `max(1, 822 / cssHeight)` (822 = the mockup's canvas height). The bloom pass's `setSize` multiplies by it. Test: `bloomScale(519) ≈ 1.58`, `bloomScale(822) = 1`, `bloomScale(1200) = 1`, `bloomScale(0) = 1`.

### Task 4: Expand button

**Files:** `frontend/src/career/SkillsApp.tsx`, `frontend/src/career/web/{WebCanvas.tsx,WebScene.tsx,web.css}`.

- A glass icon button top-right of the web ("Expand", ⤢; when expanded "Close full view", ⤡). Expanded: the whole Skills view (web, numbers, Next bar, legend, panel) renders via `createPortal` into `document.body` as a fixed full-window layer above the app (`z-index` above the belt UI), background `#03050a`.
- `SkillsApp` owns the build-in start time (`useRef<number | null>`) and the selection, and passes the clock into `WebCanvas`, so the remount continues where it was (no second build-in, same panel). The camera refits to the new canvas.
- Escape (capture phase, `preventDefault`): panel open → close it; else expanded → collapse; else leave it to the app's Back.
- Leaving the Skills app or the computer while expanded unmounts the portal (it belongs to `SkillsApp`).
- Reduced Motion: no animation on expand.

### Task 5: Checks, live run, PR

- Fresh checks as in PR 2 (pytest, ruff, hooks, frontend tests/typecheck/build/prettier, gitleaks full history, blocked words, `graphify update .`).
- Live (scratch data, port 5173, app paused and restarted): side-by-side with the mockup in the computer and expanded; expand/collapse with a panel open; Escape order; frame rate expanded.
- Runbook line for the expand button. PR with code-only description.
