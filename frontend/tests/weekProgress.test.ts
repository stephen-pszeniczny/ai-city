// Tests for the To-do page's week progress. Run: npm test.
import assert from "node:assert/strict";
import { test } from "node:test";

import { weekProgress } from "../src/todo/weekProgress.ts";

type T = Parameters<typeof weekProgress>[0][number];
const tue = new Date(2026, 11, 8, 10, 0); // Tuesday Dec 8
const open = (goal: string | null): T => ({ status: "open", goal_date: goal, completed_at: null });
const done = (at: string): T => ({ status: "done", goal_date: null, completed_at: at });

test("counts done this week, the week's total, overdue and open", () => {
  const tasks = [
    done("2026-12-07T09:00"), // Monday: this week
    done("2026-12-08T08:00"), // today
    done("2026-12-06T22:00"), // Sunday: last week
    open("2026-12-04"), // overdue
    open("2026-12-10"), // due this week
    open("2026-12-14"), // next week: not in the total
    open(null), // no date: not in the total
  ];
  const w = weekProgress(tasks, tue);
  assert.equal(w.done, 2);
  assert.equal(w.total, 4);
  assert.equal(w.value, 0.5);
  assert.equal(w.overdue, 1);
  assert.equal(w.open, 4);
});
test("the week changes at local midnight between Sunday and Monday", () => {
  const sunday = new Date(2026, 11, 13, 23, 30);
  const monday = new Date(2026, 11, 14, 0, 10);
  const t = [done("2026-12-12T10:00"), open("2026-12-13")];
  assert.equal(weekProgress(t, sunday).done, 1);
  assert.equal(weekProgress(t, monday).done, 0);
});
test("no tasks gives zeros, never NaN", () => {
  const w = weekProgress([], tue);
  assert.deepEqual(w, { done: 0, total: 0, value: 0, overdue: 0, open: 0 });
});
test("backend times in UTC are read as local days (Monday 03:30Z is still Sunday evening in an eastern time zone)", () => {
  const prev = process.env.TZ;
  process.env.TZ = "America/Toronto";
  try {
    const now = new Date(2026, 11, 15, 10, 0); // Tuesday Dec 15
    assert.equal(weekProgress([done("2026-12-14T03:30:00Z")], now).done, 0); // Sunday Dec 13 22:30 local
    assert.equal(weekProgress([done("2026-12-14T06:00:00Z")], now).done, 1); // Monday 01:00 local
  } finally {
    if (prev === undefined) delete process.env.TZ;
    else process.env.TZ = prev;
  }
});
