// Tests for the computer page's opening timing and presence. Run: npm test.
import assert from "node:assert/strict";
import { test } from "node:test";

import { canvasFrameloop, openingFrame, pageInteractive, phaseDone } from "../src/desktop/opening.ts";
import { nextPresence, settlePresence } from "../src/desktop/presence.ts";

const T = { glowStart: 0.75, glowPeak: 1.0, glowEnd: 1.6, pageStart: 0.95, pageEnd: 1.3, closeFade: 0.3, reducedFade: 0.2 };

test("opening starts dark and with the scene showing", () =>
  assert.deepEqual(openingFrame("opening", 0, false, T), { glow: 0, page: 0, sceneVisible: true }));
test("the glow peaks at glowPeak", () => assert.equal(openingFrame("opening", 1.0, false, T).glow, 1));
test("once the page is opaque the scene is hidden", () => {
  const f = openingFrame("opening", 1.3, false, T);
  assert.equal(f.page, 1);
  assert.equal(f.sceneVisible, false);
});
test("closing shows the scene at once and fades the page out", () => {
  assert.equal(openingFrame("closing", 0, false, T).sceneVisible, true);
  assert.equal(openingFrame("closing", 0, false, T).page, 1);
  assert.equal(openingFrame("closing", 0.3, false, T).page, 0);
});
test("reduced motion never glows and fades in reducedFade seconds", () => {
  for (const t of [0, 0.1, 0.2, 1]) assert.equal(openingFrame("opening", t, true, T).glow, 0);
  assert.equal(openingFrame("opening", 0.2, true, T).page, 1);
});
test("phases finish at the documented times", () => {
  assert.equal(phaseDone("opening", 1.59, false, T), false);
  assert.equal(phaseDone("opening", 1.6, false, T), true);
  assert.equal(phaseDone("closing", 0.6, false, T), true);
  assert.equal(phaseDone("opening", 0.2, true, T), true);
  assert.equal(phaseDone("open", 0, false, T), false);
});
test("canvas draws unless the window is hidden or the page covers it", () => {
  assert.equal(canvasFrameloop(false, false), "always");
  assert.equal(canvasFrameloop(false, true), "never");
  assert.equal(canvasFrameloop(true, false), "never");
});
test("opening the screen starts the opening phase", () =>
  assert.deepEqual(nextPresence(null, { level: "screen", id: "planner" }, 5), { id: "planner", phase: "opening", startedAt: 5 }));
test("back during opening goes straight to closing", () =>
  assert.deepEqual(nextPresence({ id: "planner", phase: "opening", startedAt: 5 }, { level: "building", id: "planner" }, 5.4),
    { id: "planner", phase: "closing", startedAt: 5.4 }));
test("reopen during closing restarts opening", () =>
  assert.equal(nextPresence({ id: "planner", phase: "closing", startedAt: 1 }, { level: "screen", id: "planner" }, 1.1)!.phase, "opening"));
test("the same view keeps the presence as it is", () => {
  const p = { id: "planner", phase: "open", startedAt: 1 } as const;
  assert.equal(nextPresence(p, { level: "screen", id: "planner" }, 9), p);
});
test("a different building's screen starts a new opening", () =>
  assert.deepEqual(nextPresence({ id: "planner", phase: "open", startedAt: 1 }, { level: "screen", id: "finance" }, 3),
    { id: "finance", phase: "opening", startedAt: 3 }));
test("settling: opening becomes open, closing ends", () => {
  assert.equal(settlePresence({ id: "planner", phase: "opening", startedAt: 0 }, 1.6, false)!.phase, "open");
  assert.equal(settlePresence({ id: "planner", phase: "closing", startedAt: 0 }, 0.6, false), null);
  assert.equal(settlePresence({ id: "planner", phase: "opening", startedAt: 0 }, 1.0, false)!.phase, "opening");
});
test("a flight still under way keeps the scene drawing even under the page", () => {
  assert.equal(canvasFrameloop(false, true, true), "always");
  assert.equal(canvasFrameloop(true, true, true), "never");
});
test("the page takes clicks and keys only when fully open", () => {
  assert.equal(pageInteractive("open"), true);
  assert.equal(pageInteractive("opening"), false);
  assert.equal(pageInteractive("closing"), false);
});
