import assert from "node:assert/strict";
import test from "node:test";

import {
  addedChip,
  barPixels,
  isShortNote,
  percent,
  pointsChecked,
  segments,
  sinceText,
  sourceChip,
  sparkHeights,
  stepperState,
} from "../src/career/flightKit.ts";

test("stepper follows the month's status", () => {
  assert.deepEqual(stepperState(null), ["on", "todo", "todo"]);
  assert.deepEqual(stepperState("draft"), ["on", "todo", "todo"]);
  assert.deepEqual(stepperState("proposed"), ["done", "on", "todo"]);
  assert.deepEqual(stepperState("done"), ["done", "done", "done"]);
});

test("a short or missing quote is flagged, an own point never is", () => {
  assert.equal(isShortNote({ own: true, source: null, quote_found: null }), false);
  assert.equal(isShortNote({ source: null, quote_found: null }), true);
  assert.equal(isShortNote({ source: "fixed the report layout thing", quote_found: true }), true);
  assert.equal(isShortNote({ source: "x".repeat(60), quote_found: true }), false);
  assert.equal(isShortNote({ source: "x".repeat(60), quote_found: false }), true);
});

test("points checked counts decided out of all, including late arrivals", () => {
  const counts = {
    bullet: { decided: 2, total: 3 },
    example: { decided: 1, total: 2 },
  } as never;
  assert.deepEqual(pointsChecked({ counts, pending: new Array(2).fill({}) }), { done: 3, total: 5 });
  const late = { bullet: { decided: 3, total: 3 } } as never;
  assert.deepEqual(pointsChecked({ counts: late, pending: [{}] as never }), { done: 3, total: 4 });
  assert.deepEqual(pointsChecked({ counts: {} as never, pending: [] }), { done: 0, total: 0 });
});

const months = ["2026-07", "2026-08", "2026-09", "2026-10", "2026-11", "2026-12"];

test("since text compares with three months back", () => {
  assert.deepEqual(sinceText([0, 1, 1, 2, 3, 4], months), { text: "+3 since Sep", good: true });
  assert.deepEqual(sinceText([2, 2, 2, 2, 2, 2], months), {
    text: "no change since Sep",
    good: false,
  });
  assert.deepEqual(sinceText([], []), { text: "no change", good: false });
  assert.deepEqual(sinceText([1, 2], ["2026-11", "2026-12"]), {
    text: "+1 since Nov",
    good: true,
  });
});

test("spark heights scale to the category total", () => {
  assert.deepEqual(sparkHeights([0, 5, 10], 10), [4, 15, 26]);
  assert.deepEqual(sparkHeights([0, 0], 0), [4, 4]);
});

test("segments and percent", () => {
  assert.deepEqual(segments(4, 2, 1), ["ready", "ready", "draft", "none"]);
  assert.deepEqual(segments(0, 0, 0), []);
  assert.equal(percent(5, 9), 56);
  assert.equal(percent(0, 0), 0);
});

test("resume chips", () => {
  assert.equal(addedChip({ added_version: "v3 Nov 2026", added_month: "2026-11" }), "Added v3 Nov 2026");
  assert.equal(addedChip({ added_version: null, added_month: null }), "Not in a version yet");
  assert.equal(sourceChip("imported", "2026-06"), "from your Word file");
  assert.equal(sourceChip("log", "2026-11"), "from the November log");
  assert.equal(sourceChip("log", null), "from a log");
});

test("bar pixels give zero nothing and anything else a stub", () => {
  assert.equal(barPixels(0, 10, 100), 0);
  assert.equal(barPixels(1, 1000, 100), 6);
  assert.equal(barPixels(10, 10, 100), 100);
  assert.equal(barPixels(5, 0, 100), 0);
});
