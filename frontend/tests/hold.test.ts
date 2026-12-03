// Tests for when 3D pieces animate (the scene holds still behind the computer). Run: npm test.
import assert from "node:assert/strict";
import { test } from "node:test";

import { shouldAnimate, visibleUp } from "../src/belt/hold.ts";

test("held behind the computer screen, pieces stop", () => {
  assert.equal(shouldAnimate({ hold: true, inView: true, keepMoving: false }), false);
});

test("the asteroid orbit keeps moving even when held", () => {
  assert.equal(shouldAnimate({ hold: true, inView: true, keepMoving: true }), true);
});

test("out of view, pieces stop", () => {
  assert.equal(shouldAnimate({ hold: false, inView: false, keepMoving: false }), false);
});

test("in view and not held, pieces animate (leaving the screen resumes at once)", () => {
  assert.equal(shouldAnimate({ hold: false, inView: true, keepMoving: false }), true);
});

test("visibleUp: an object counts as in view only if it and every group above it is visible", () => {
  const root = { visible: true, parent: null };
  const interior = { visible: true, parent: root };
  const panel = { visible: true, parent: interior };
  assert.equal(visibleUp(panel), true);
  interior.visible = false; // the parent hides the interior when the camera is outside the station
  assert.equal(visibleUp(panel), false);
  interior.visible = true;
  panel.visible = false;
  assert.equal(visibleUp(panel), false);
  assert.equal(visibleUp(null), false);
});
