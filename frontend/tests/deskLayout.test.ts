// Tests for the curved desk layout: it fits the deck, keeps the screen, leaves swivel room. Run: npm test.
import assert from "node:assert/strict";
import { test } from "node:test";

import { DECK_R } from "../src/belt/growth/deck.ts";
import { CURVED_DESK, PAD, SIDE_MONITORS, deskFootprint } from "../src/interior/deskLayout.ts";
import { BODY_R, SCREEN } from "../src/interior/deskSize.ts";
import { MONITOR_AT, WORK_AT, WORK_SCALE } from "../src/interior/workspace.ts";

const rad = (d: number) => (d * Math.PI) / 180;
/** Polar position of a work-space point about the desk's arc centre: radius and angle from +z. */
const polar = (x: number, z: number) => ({
  r: Math.hypot(x, z - CURVED_DESK.centreZ),
  deg: (Math.atan2(x, z - CURVED_DESK.centreZ) * 180) / Math.PI,
});
const onDesk = (x: number, z: number) => {
  const p = polar(x, z);
  return (
    p.r >= CURVED_DESK.innerR &&
    p.r <= CURVED_DESK.innerR + CURVED_DESK.depth &&
    Math.abs(p.deg) <= CURVED_DESK.sweepDeg / 2
  );
};

test("the desk, side monitors and pad fit on the fixed deck", () => {
  const offset = Math.hypot(WORK_AT.x, WORK_AT.z);
  const reach = deskFootprint().maxRadius * WORK_SCALE + offset;
  assert.ok(reach <= DECK_R - 0.15, `reach ${reach} > ${DECK_R - 0.15}`);
});

test("the footprint covers the pad, the desk's outer arc and its ends", () => {
  const f = deskFootprint().maxRadius;
  const { innerR, depth, sweepDeg, centreZ } = CURVED_DESK;
  assert.ok(f >= PAD.radius);
  const outer = innerR + depth;
  const a = rad(sweepDeg / 2);
  for (const r of [innerR, outer]) {
    // the arc's end corners, measured from the work origin (the seat)
    assert.ok(f >= Math.hypot(r * Math.sin(a), centreZ + r * Math.cos(a)) - 1e-9);
  }
  assert.ok(f >= centreZ + outer - 1e-9, "front of the arc");
});

test("the pad is a round platform wide enough for the desk's own outer arc", () => {
  const { innerR, depth, sweepDeg, centreZ } = CURVED_DESK;
  const a = rad(sweepDeg / 2);
  const endR = Math.hypot((innerR + depth) * Math.sin(a), centreZ + (innerR + depth) * Math.cos(a));
  assert.ok(PAD.radius >= endR, "pad covers the desk ends");
  assert.ok(PAD.radius >= centreZ + innerR + depth, "pad covers the desk front");
  assert.ok(PAD.edgeGlowWidth > 0 && PAD.edgeGlowWidth < 0.15);
});

test("the main screen keeps its size and place", () => {
  assert.equal(SCREEN.width, 1.28);
  assert.equal(SCREEN.height, 0.8);
  assert.deepEqual(MONITOR_AT.toArray(), [0, 1.36, 0.95]);
  assert.ok(onDesk(MONITOR_AT.x, MONITOR_AT.z), "the screen stands on the desk top");
});

test("two vertical side monitors mirror each other and stand on the desk", () => {
  assert.equal(SIDE_MONITORS.length, 2);
  const [a, b] = SIDE_MONITORS;
  assert.equal(a.angleDeg, -b.angleDeg);
  for (const m of SIDE_MONITORS) {
    assert.ok(m.height > m.width, "vertical");
    const abs = Math.abs(m.angleDeg);
    assert.ok(abs >= 35 && abs <= 60, `angle ${m.angleDeg}`);
    assert.ok(abs < CURVED_DESK.sweepDeg / 2, "inside the arc's sweep");
    // its middle sits on the desk strip; both of its edges stay inside the strip
    const mid = CURVED_DESK.innerR + CURVED_DESK.depth / 2;
    const x = mid * Math.sin(rad(m.angleDeg));
    const z = CURVED_DESK.centreZ + mid * Math.cos(rad(m.angleDeg));
    assert.ok(onDesk(x, z));
    assert.ok(m.width / 2 < CURVED_DESK.depth / 2, "its base fits the desk depth");
  }
});

test("the robot can swivel: the desk's nearest point to the seat is clear of the body", () => {
  const { innerR, sweepDeg, centreZ } = CURVED_DESK;
  // nearest desk point to the seat (origin) over the swept arc, inner edge
  let nearest = Infinity;
  for (let d = -sweepDeg / 2; d <= sweepDeg / 2; d += 0.5) {
    nearest = Math.min(
      nearest,
      Math.hypot(innerR * Math.sin(rad(d)), centreZ + innerR * Math.cos(rad(d))),
    );
  }
  assert.ok(nearest >= BODY_R + 0.12, `nearest ${nearest}`);
  assert.ok(innerR >= BODY_R + 0.12);
});

test("the desk is 5 to 10 percent larger than the 0.62/0.58 desk", () => {
  const ratio = (CURVED_DESK.innerR + CURVED_DESK.depth) / (0.62 + 0.58);
  assert.ok(ratio >= 1.05 && ratio <= 1.1001, `ratio ${ratio}`);
  assert.equal(CURVED_DESK.innerR, 0.68);
  assert.equal(CURVED_DESK.depth, 0.64);
  assert.equal(CURVED_DESK.sweepDeg, 150);
  assert.equal(CURVED_DESK.topY, 0.75);
});
