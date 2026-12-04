// Tests for the belt events cursor: no replay on load, new events launch in order, and a mode
// change starts over from that mode's newest id and launches nothing. Run: npm test.
import assert from "node:assert/strict";
import { test } from "node:test";

import { nextCursor } from "../src/belt/traffic/useBeltEvents.ts";

const ev = (id: number, route: "career>jobs" | "jobs>finance" = "career>jobs") => ({ id, route });

test("first load: the cursor is set to latest and nothing launches (no replay on reload)", () => {
  const r = nextCursor(
    { mode: "sample", cursor: null },
    { events: [ev(1), ev(2), ev(3)], latest: 3 },
    "sample",
  );
  assert.deepEqual(r, { cursor: 3, launch: [] });
});

test("new events after the cursor launch in id order", () => {
  const r = nextCursor(
    { mode: "sample", cursor: 3 },
    { events: [ev(6, "jobs>finance"), ev(4), ev(5)], latest: 6 },
    "sample",
  );
  assert.deepEqual(r.launch, ["career>jobs", "career>jobs", "jobs>finance"]);
  assert.equal(r.cursor, 6);
});

test("events at or before the cursor never launch again", () => {
  const r = nextCursor(
    { mode: "sample", cursor: 5 },
    { events: [ev(4), ev(5), ev(6)], latest: 6 },
    "sample",
  );
  assert.deepEqual(r.launch, ["career>jobs"]);
  assert.equal(r.cursor, 6);
});

test("a reply with more events than it carries moves the cursor only as far as it sent", () => {
  const r = nextCursor(
    { mode: "sample", cursor: 0 },
    { events: [ev(1), ev(2)], latest: 50 },
    "sample",
  );
  assert.deepEqual(r.launch.length, 2);
  assert.equal(r.cursor, 2, "the rest come on the next poll");
});

test("nothing new: the cursor stays and nothing launches", () => {
  const r = nextCursor({ mode: "sample", cursor: 7 }, { events: [], latest: 7 }, "sample");
  assert.deepEqual(r, { cursor: 7, launch: [] });
});

test("a mode change resets the cursor to that mode's latest and launches nothing", () => {
  const r = nextCursor(
    { mode: "sample", cursor: 40 },
    { events: [ev(1), ev(2)], latest: 2 },
    "personal",
  );
  assert.deepEqual(r, { cursor: 2, launch: [] });
});

test("a newest id below the cursor (a database restored) starts over without launching", () => {
  const r = nextCursor({ mode: "sample", cursor: 9 }, { events: [], latest: 3 }, "sample");
  assert.deepEqual(r, { cursor: 3, launch: [] });
});
