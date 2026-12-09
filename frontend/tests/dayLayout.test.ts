// Tests for the Daily plan's day timeline layout. Run: npm test.
import assert from "node:assert/strict";
import { test } from "node:test";

import { dayProgress, dayWindow, hourMarks, placeBlocks } from "../src/plan/dayLayout.ts";

const b = (id: number, start: string, end: string) => ({ id, start, end });

test("the window is whole hours around the blocks, at least six hours", () => {
  assert.deepEqual(dayWindow([b(1, "07:20", "16:30")]), { from: 7 * 60, to: 17 * 60 });
  assert.deepEqual(dayWindow([b(1, "09:00", "10:00")]), { from: 8 * 60 + 30 - 30, to: 14 * 60 });
  assert.deepEqual(dayWindow([]), { from: 8 * 60, to: 18 * 60 });
  assert.deepEqual(dayWindow([b(1, "20:00", "23:59")]).to, 24 * 60);
});
test("blocks are placed by their share of the window", () => {
  const win = { from: 8 * 60, to: 18 * 60 };
  const [p] = placeBlocks([b(1, "09:00", "12:00")], win);
  assert.equal(p?.top, 10);
  assert.equal(p?.height, 30);
  assert.equal(p?.lanes, 1);
});
test("overlapping blocks share lanes, separate ones do not", () => {
  const win = { from: 8 * 60, to: 18 * 60 };
  const p = placeBlocks(
    [b(1, "09:00", "11:00"), b(2, "10:00", "12:00"), b(3, "13:00", "14:00")],
    win,
  );
  assert.deepEqual(
    p.map((x) => [x.id, x.lane, x.lanes]),
    [
      [1, 0, 2],
      [2, 1, 2],
      [3, 0, 1],
    ],
  );
});
test("touching blocks (end = start) are not overlapping", () => {
  const win = { from: 8 * 60, to: 18 * 60 };
  const p = placeBlocks([b(1, "09:00", "10:00"), b(2, "10:00", "11:00")], win);
  assert.deepEqual(
    p.map((x) => x.lanes),
    [1, 1],
  );
});
test("a block outside the window is clamped, a zero-length one is dropped", () => {
  const win = { from: 8 * 60, to: 12 * 60 };
  const p = placeBlocks([b(1, "07:00", "09:00"), b(2, "11:00", "11:00")], win);
  assert.equal(p.length, 1);
  assert.equal(p[0]?.top, 0);
  assert.equal(p[0]?.height, 25);
});
test("day progress: past is all done, future none, today by the clock", () => {
  const blocks = [b(1, "08:00", "09:00"), b(2, "09:00", "10:00"), b(3, "12:00", "13:00")];
  assert.deepEqual(dayProgress(blocks, 0, "past"), { done: 3, total: 3, value: 1 });
  assert.deepEqual(dayProgress(blocks, 0, "future"), { done: 0, total: 3, value: 0 });
  assert.deepEqual(dayProgress(blocks, 9 * 60 + 30, "today"), { done: 1, total: 3, value: 1 / 3 });
  assert.deepEqual(dayProgress([], 0, "today"), { done: 0, total: 0, value: 0 });
});
test("hour marks use 12-hour numbers and sit at their share of the window", () => {
  const marks = hourMarks({ from: 11 * 60, to: 15 * 60 });
  assert.deepEqual(
    marks.map((m) => m.label),
    ["11", "12", "1", "2"],
  );
  assert.equal(marks[1]?.top, 25);
});
