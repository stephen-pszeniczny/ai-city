// The Study app's words, bars, rows and what each write refreshes. Made-up data only.
// Run: npm test.
import assert from "node:assert/strict";
import { test } from "node:test";

import type { StudyView } from "../src/api.ts";
import {
  afterStudyLog,
  afterStudySend,
  LOG_COOLDOWN_MS,
  loggedChip,
  logFailure,
  mayLog,
  monthHeader,
  recRows,
  refreshAfterLogError,
  skillOptions,
  targetChip,
  TARGET_CHOICES,
  targetChoice,
  weekBars,
} from "../src/career/study/studyView.ts";

// West of UTC, so reading a week's date as a Date would show the day before. CI runs in
// UTC, where that mistake wouldn't show.
process.env.TZ = "America/Toronto";

const weeks = (...minutes: number[]): StudyView["weeks"] =>
  ["2026-10-26", "2026-11-02", "2026-11-09", "2026-11-16", "2026-11-23"].map((start, i) => ({
    start,
    minutes: minutes[i] ?? 0,
  }));

test("the bars are measured against the largest week, and the last is this week", () => {
  assert.deepEqual(
    weekBars(weeks(30, 0, 120, 60, 15)).map((b) => [b.label, b.height, b.current]),
    [
      ["Oct 26", 25, false],
      ["Nov 2", 0, false],
      ["Nov 9", 100, false],
      ["Nov 16", 50, false],
      ["This week", 12.5, true],
    ],
  );
  assert.deepEqual(
    weekBars(weeks(0, 0, 75)).map((b) => b.title),
    ["Oct 26: 0 min", "Nov 2: 0 min", "Nov 9: 1 h 15 min", "Nov 16: 0 min", "This week: 0 min"],
  );
});

test("with nothing logged every bar is empty, with no NaN", () => {
  assert.deepEqual(
    weekBars(weeks()).map((b) => b.height),
    [0, 0, 0, 0, 0],
  );
  assert.deepEqual(weekBars([]), []);
});

test("the month and target chips", () => {
  assert.equal(monthHeader(0), "0 min this month");
  assert.equal(monthHeader(130), "2 h 10 min this month");
  assert.equal(targetChip(0), "Weekly target: none");
  assert.equal(targetChip(120), "Weekly target: 2 h");
  assert.equal(targetChip(90), "Weekly target: 1 h 30 min");
  assert.deepEqual([...TARGET_CHOICES], [0, 60, 120, 180, 300]);
  assert.deepEqual(TARGET_CHOICES.map(targetChoice), ["None", "1 h", "2 h", "3 h", "5 h"]);
});

test("the confirmation says what was logged, with hidden characters shown", () => {
  assert.equal(loggedChip(60, "Statistics"), "+1 h logged · Statistics");
  assert.equal(loggedChip(15, null), "+15 min logged");
  assert.equal(loggedChip(30, "Knots‮"), "+30 min logged · Knots\\u202e");
});

test("the picker shows a safe name but sends the stored one", () => {
  const skills = [{ name: "Knots‮", category: 1 }];
  assert.deepEqual(skillOptions(skills), [{ value: "Knots‮", label: "Knots\\u202e" }]);
});

const rec = (id: number): StudyView["recommendations"][number] => ({
  id,
  skill: "Imaginary rigging",
  category: 3,
  kind: "task",
  title: `Made-up task ${id}`,
  free: true,
  price: "",
  hours: null,
});

test("a sent row stays in its place as Sent after the engine stops listing it", () => {
  const rows = (open: number[], sent: number[]) =>
    recRows(open.map(rec), sent.map(rec)).map((r) => [r.rec.id, r.sent]);
  assert.deepEqual(rows([1, 2, 3], [2]), [
    [1, false],
    [2, true],
    [3, false],
  ]);
  assert.deepEqual(rows([1, 3], [2]), [
    [1, false],
    [2, true],
    [3, false],
  ]);
  assert.deepEqual(rows([], []), []);
});

test("a log refreshes the web, the Overview and XP; a send the to-dos as well", () => {
  const afterLog = [["career-web", "sample"], ["career-overview", "sample"], ["xp"]];
  assert.deepEqual(afterStudyLog("sample"), afterLog);
  assert.deepEqual(afterStudySend("sample"), [...afterLog, ["tasks", "open"]]);
});

test("after a failed log the totals are fetched again, but not after a refusal to look", () => {
  // No answer, or a server error: the minutes may have been saved, so show what's there.
  for (const status of [0, 422, 500]) assert.equal(refreshAfterLogError(status), true);
  // Locked, or the mode changed: a fetch could save the other mode's answer here.
  for (const status of [403, 409]) assert.equal(refreshAfterLogError(status), false);
});

// A tap that should go through: a first click, nothing in flight, long after the last.
const tap = { detail: 1, now: 10_000, lastAcceptedAt: 1_000, busy: false };

test("a normal tap logs: the first one, and one after the cooldown", () => {
  assert.equal(mayLog({ ...tap, lastAcceptedAt: null }), true);
  assert.equal(mayLog(tap), true);
  assert.equal(mayLog({ ...tap, lastAcceptedAt: tap.now - LOG_COOLDOWN_MS }), true);
  assert.equal(LOG_COOLDOWN_MS, 600);
});

test("the keyboard (detail 0) logs once", () => {
  assert.equal(mayLog({ ...tap, detail: 0 }), true);
  assert.equal(mayLog({ ...tap, detail: 0, lastAcceptedAt: tap.now - 30 }), false);
});

test("the later clicks of a double or triple click are refused, however slow", () => {
  for (const detail of [2, 3]) assert.equal(mayLog({ ...tap, detail }), false, String(detail));
});

test("a click while a write is in flight is refused", () => {
  assert.equal(mayLog({ ...tap, busy: true }), false);
});

test("a click just after a log is refused even if it counts as a first click", () => {
  for (const since of [0, 40, LOG_COOLDOWN_MS - 1]) {
    assert.equal(mayLog({ ...tap, lastAcceptedAt: tap.now - since }), false, String(since));
  }
});

test("with no clear answer the page says to check the total, not that it failed", () => {
  const unclear = "No clear answer. Check the total before logging again.";
  // Nothing came back, or a reply that couldn't be read (not an ApiError: no status).
  assert.equal(logFailure(null, "Unexpected token"), unclear);
  assert.equal(logFailure(0, "The engine isn't reachable. Is the backend running?"), unclear);
  assert.equal(logFailure(500, "The engine answered with an error (500)."), unclear);
});

test("a clear refusal keeps the engine's own words", () => {
  for (const status of [403, 409, 422, 503]) {
    assert.equal(logFailure(status, "A made-up refusal."), "A made-up refusal.", String(status));
  }
});
