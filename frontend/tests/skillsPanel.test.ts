// The words in the skills web's side panels. Made-up data only. Run: npm test.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import type { CareerOverview, WebGraph, WebNode, WebRec } from "../src/api.ts";
import {
  competencyHover,
  competencyRows,
  dueText,
  evidenceRows,
  grewNote,
  hubRows,
  isAlreadySent,
  minutesText,
  overviewRows,
  recChip,
  recToSend,
  refreshAfterSendError,
  ringFraction,
  skillRows,
  type Row,
} from "../src/career/web/panelRows.ts";

const value = (rows: Row[], label: string) => rows.find((r) => r.label === label)?.value;

const rec: WebRec = {
  id: 4,
  kind: "course",
  title: "Intro to estimating",
  provider: "",
  free: true,
  price: "",
  hours: 6,
};

const skill: Extract<WebNode, { kind: "skill" }> = {
  id: "s1",
  kind: "skill",
  category: 1,
  name: "Python",
  level: 4,
  grew: true,
  new: false,
  evidence: 12,
  fresh: 3,
  supports: 2,
  top_rec: rec,
};

const graph: WebGraph = {
  latest_month: "2026-10",
  stats: { ready: 1, total: 34, grew: 1, skills: 1 },
  next: { competency: "1.2", name: "Second thing", short: "Second", rec },
  nodes: [
    { id: "h1", kind: "hub", category: 1, name: "Technical competence" },
    {
      id: "c1.1",
      kind: "competency",
      category: 1,
      name: "First thing",
      short: "First",
      status: "ready",
      next: false,
    },
    {
      id: "c1.2",
      kind: "competency",
      category: 1,
      name: "Second thing",
      short: "Second",
      status: "draft",
      next: true,
    },
    skill,
    {
      id: "b1-1",
      kind: "evidence",
      evidence: "bullet",
      month: "2026-10",
      fresh: true,
      anchor: "s1",
    },
    { id: "e1", kind: "evidence", evidence: "example", month: null, fresh: false, anchor: "c1.1" },
  ],
  links: [
    { a: "s1", b: "c1.2", strength: 0.5 },
    { a: "s1", b: "h1", strength: 0.35 },
  ],
};

const node = <K extends WebNode["kind"]>(id: string) =>
  graph.nodes.find((n) => n.id === id) as Extract<WebNode, { kind: K }>;

const emptyOverview: CareerOverview = {
  ready: 0,
  total: 34,
  skills: 0,
  levels_this_year: 0,
  months_logged: 0,
  last_month: null,
  next_log_due: "2026-12-01",
  study_minutes: 0,
  resume_label: null,
  strongest: null,
  thinnest: { category: 1, ready: 0, total: 8 },
  experience: { months: null, target: 24 },
};

test("overview rows for an empty Personal database", () => {
  const rows = overviewRows(emptyOverview, new Date(2026, 11, 2));
  assert.equal(value(rows, "Competencies ready"), "0 / 34");
  assert.equal(value(rows, "Skills"), "0");
  assert.equal(value(rows, "Months logged"), "0");
  assert.equal(value(rows, "Next log due"), "Due now");
  assert.equal(value(rows, "Study this month"), "0 min");
  assert.equal(value(rows, "Resume"), "—");
  assert.equal(value(rows, "Strongest"), "—");
  assert.equal(value(rows, "Thinnest"), "Technical competence · 0 / 8");
});

test("overview rows with a year of logs", () => {
  const rows = overviewRows(
    {
      ...emptyOverview,
      ready: 12,
      skills: 27,
      levels_this_year: 9,
      months_logged: 7,
      last_month: "2026-10",
      next_log_due: "2026-12-01",
      study_minutes: 130,
      resume_label: "v5 Oct 2026",
      strongest: { category: 1, ready: 6, total: 8 },
    },
    new Date(2026, 10, 29),
  );
  assert.equal(value(rows, "Skills"), "27 · +9 levels this year");
  assert.equal(value(rows, "Months logged"), "7 · last October");
  assert.equal(value(rows, "Next log due"), "1 December");
  assert.equal(value(rows, "Study this month"), "2 h 10 min");
  assert.equal(value(rows, "Resume"), "v5 Oct 2026");
  assert.equal(value(rows, "Strongest"), "Technical competence · 6 / 8");
});

test("the log is due on its day, not only after it", () => {
  assert.equal(dueText("2026-12-01", new Date(2026, 11, 1)), "Due now");
  assert.equal(dueText("2026-12-01", new Date(2026, 10, 30)), "1 December");
});

test("minutes read as hours and minutes", () => {
  assert.equal(minutesText(0), "0 min");
  assert.equal(minutesText(45), "45 min");
  assert.equal(minutesText(120), "2 h");
  assert.equal(minutesText(130), "2 h 10 min");
});

test("the ring caps at full and is absent without a start date", () => {
  assert.equal(ringFraction({ months: 6, target: 24 }), 0.25);
  assert.equal(ringFraction({ months: 30, target: 24 }), 1);
  assert.equal(ringFraction({ months: null, target: 24 }), null);
});

test("skill rows say which log it grew in", () => {
  assert.equal(grewNote(skill, "2026-10"), "▲ up in the October log");
  assert.equal(grewNote({ ...skill, grew: false }, "2026-10"), null);
  assert.equal(grewNote({ ...skill, grew: false, new: true }, "2026-10"), "New in the October log");
  const rows = skillRows(skill);
  assert.equal(value(rows, "Evidence"), "12");
  assert.equal(value(rows, "New in the latest log"), "3");
  assert.equal(value(rows, "Supports"), "2 competencies");
  assert.equal(value(rows, "Next step"), "Free course · 6 h");
  assert.equal(value(skillRows({ ...skill, top_rec: null, supports: 1 }), "Next step"), "—");
  assert.equal(value(skillRows({ ...skill, supports: 1 }), "Supports"), "1 competency");
});

test("the Next chip shows hours only when given", () => {
  assert.equal(recChip(rec), "Free course · 6 h");
  assert.equal(recChip({ ...rec, hours: null }), "Free course");
  assert.equal(recChip({ ...rec, free: false, price: "$40", hours: 2.5 }), "$40 course · 2.5 h");
  assert.equal(recChip({ ...rec, free: false, kind: "task", hours: null }), "Paid task");
});

test("competency, hub and evidence rows", () => {
  const next = competencyRows(node<"competency">("c1.2"), graph);
  assert.equal(value(next, "Status"), "Draft example");
  assert.equal(value(next, "Skills feeding it"), "1");
  assert.equal(value(next, "Suggested"), "Free course · 6 h");
  const ready = competencyRows(node<"competency">("c1.1"), graph);
  assert.equal(value(ready, "Status"), "Ready");
  assert.equal(value(ready, "Suggested"), undefined);

  const hub = hubRows(node<"hub">("h1"), graph);
  assert.equal(value(hub, "Ready"), "1 / 2");
  assert.equal(value(hub, "Skills"), "1");

  const bullet = evidenceRows(node<"evidence">("b1-1"), graph);
  assert.equal(value(bullet, "Kind"), "Log bullet");
  assert.equal(value(bullet, "Month"), "October");
  assert.equal(value(bullet, "Linked skill"), "Python");
  const example = evidenceRows(node<"evidence">("e1"), graph);
  assert.equal(value(example, "Month"), "—");
  assert.equal(value(example, "Competency"), "1.1 First");
});

test("a competency's hover names it by number and short name", () => {
  assert.equal(competencyHover(node<"competency">("c1.1")), "1.1 First · ready");
  assert.equal(competencyHover(node<"competency">("c1.2")), "1.2 Second · still to do");
});

test("only a skill's or the Next competency's recommendation can be sent", () => {
  assert.equal(recToSend(skill, graph)?.id, 4);
  assert.equal(recToSend(node("c1.2"), graph)?.id, 4);
  assert.equal(recToSend(node("c1.1"), graph), null);
  assert.equal(recToSend({ ...skill, top_rec: null }, graph), null);
  assert.equal(recToSend(node("h1"), graph), null);
});

test("only the engine's not-open refusal reads as already in to-dos", () => {
  const detail = "Only an open recommendation can be sent to the to-do list.";
  const store = readFileSync(new URL("../../src/aicity/flight_store.py", import.meta.url), "utf8");
  assert.ok(store.includes(`"${detail}"`), "the engine still sends these words");
  assert.equal(isAlreadySent(409, detail), true);
  // The other 409: the page was loaded in the other mode, so nothing was sent.
  assert.equal(isAlreadySent(409, "The app's mode changed; reload to continue."), false);
  assert.equal(isAlreadySent(404, detail), false);
});

test("a failed send refreshes only when the recommendation is no longer open", () => {
  const notOpen = "Only an open recommendation can be sent to the to-do list.";
  assert.equal(refreshAfterSendError(409, notOpen), true);
  assert.equal(refreshAfterSendError(404, "No recommendation with that id."), true);
  // Fetching now could save the other mode's answer under this mode's key.
  assert.equal(refreshAfterSendError(409, "The app's mode changed; reload to continue."), false);
  for (const status of [0, 403, 422, 500]) {
    assert.equal(refreshAfterSendError(status, notOpen), false, String(status));
  }
});
