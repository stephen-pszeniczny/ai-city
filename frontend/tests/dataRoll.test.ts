// Tests for the data rocket's pre-launch: it rolls out of Flight School's visitor hangar lying down
// (low enough to clear the mouth), is raised upright by an erector arm onto the bay's launch spot,
// and only then do the usual 1.6 s engine-lit hold and take-off follow. Run: npm test.
import assert from "node:assert/strict";
import { test } from "node:test";

import { LOOK } from "../src/belt/look.ts";
import { padGeometryOf } from "../src/belt/traffic/padPoints.ts";
import { rocketHitsPad } from "../src/belt/traffic/launchPads.ts";
import { DATA_STYLE } from "../src/belt/traffic/rocketStyles.ts";
import {
  PRE_SEC,
  erectorRaise,
  rollPose,
  type RollGeom,
  type RollPoseOut,
} from "../src/belt/traffic/dataRoll.ts";

const R = LOOK.traffic.dataRoll;
const g = padGeometryOf("career", 1);
const h = g.hangar!;
const L = DATA_STYLE.length;
const geom: RollGeom = {
  depth: h.depth,
  mouthH: h.mouthH,
  restY: g.rest[1],
  restZ: g.rest[2],
  lean: Math.atan2(g.axis[2], g.axis[1]),
  length: L,
  plateTop: g.top,
};
const out = (): RollPoseOut => ({
  tailY: 0,
  tailZ: 0,
  headY: 0,
  headZ: 0,
  deploy: 0,
  scale: 0,
});
/** The room's roof ends at the portal frame, about here (z of a point, not its reach: the body is long and lies along z). */
const ROOF_TO = 0.07;
const samples: number[] = [];
for (let t = 0; t <= PRE_SEC + 1e-9; t += 0.02) samples.push(Math.min(t, PRE_SEC));

test("the roll-out takes about 2 s and the erect about 1.5 s, and the values live in LOOK", () => {
  assert.equal(R.rollSec, 2);
  assert.equal(R.erectSec, 1.5);
  assert.equal(PRE_SEC, R.rollSec + R.erectSec);
  assert.equal((LOOK.traffic as Record<string, unknown>).dataRollOut, undefined);
  assert.equal((LOOK.traffic as Record<string, unknown>).dataGrowSec, undefined);
  assert.equal(R.profile.length, 8);
  assert.equal(R.profileLegs.length, 8);
});

test("the rocket's profile covers its built outline, folded for the roll and legs out for the stand", () => {
  // The built outline (tests/rocketKit.test.ts measures the same): fins 0.34, legs out 0.46.
  assert.ok(Math.max(...R.profile) >= 0.34 && Math.max(...R.profile) < 0.5);
  assert.ok(Math.max(...R.profileLegs) >= 0.46 && Math.max(...R.profileLegs) < 0.6);
});

test("rolling out, the rocket stays inside the hangar opening: under the roof, off the deck, short of the back wall", () => {
  const o = out();
  for (const tau of samples) {
    rollPose(tau, geom, o);
    for (let k = 0; k < 8; k++) {
      const f = k / 7;
      const y = o.tailY + o.headY * L * f;
      const z = o.tailZ + o.headZ * L * f;
      const r = (o.deploy > 0.5 ? R.profileLegs : R.profile)[k]!;
      if (z < ROOF_TO) {
        assert.ok(y + r <= h.mouthH - 0.04, `tau ${tau}: ${(y + r).toFixed(2)} meets the roof`);
        assert.ok(y - r >= 0.02, `tau ${tau}: ${(y - r).toFixed(2)} is in the deck`);
      }
    }
    assert.ok(o.tailZ >= -h.depth + 0.02, `tau ${tau}: tail through the back wall`);
  }
});

test("the whole sequence keeps off the deck and the cradle plate, and once it is erecting touches no part of the pad", () => {
  const o = out();
  let erecting = 0;
  for (const tau of samples) {
    rollPose(tau, geom, o);
    const pts = [] as { x: number; y: number; z: number }[];
    for (let k = 0; k < 8; k++)
      pts.push({ x: 0, y: o.tailY + o.headY * L * (k / 7), z: o.tailZ + o.headZ * L * (k / 7) });
    const profile = o.deploy > 0.5 ? R.profileLegs : R.profile;
    assert.ok(Math.abs(Math.hypot(o.headY, o.headZ) - 1) < 1e-9, "a unit heading");
    // Lowest reach of the disc square to the axis: r times the horizontal share of the axis.
    const down = Math.abs(o.headZ);
    for (let k = 0; k < 8; k++) {
      const q = pts[k]!;
      if (q.z < h.deckR)
        assert.ok(q.y - profile[k]! * down >= -0.02, `tau ${tau}: point ${k} below the deck`);
      // Lying, over the cradle plate (a flat plate of the cradle's radius at its top).
      if (o.headY === 0 && Math.abs(q.z - geom.restZ) < g.radius)
        assert.ok(
          q.y - profile[k]! >= geom.plateTop + 0.02,
          `tau ${tau}: point ${k} in the cradle plate`,
        );
    }
    if (o.headY > 0) {
      erecting++;
      assert.equal(rocketHitsPad(g, pts, profile, 0.06), null, `tau ${tau}: hits the pad`);
    }
  }
  assert.ok(erecting > 20);
});

test("the rocket is at full scale throughout", () => {
  const o = out();
  for (const tau of samples) {
    rollPose(tau, geom, o);
    assert.equal(o.scale, 1);
  }
});

test("it rolls out lying (before the erect it points along the hangar's axis), then ends upright on the launch spot", () => {
  const o = out();
  rollPose(0, geom, o);
  assert.equal(o.headY, 0);
  assert.equal(o.headZ, 1, "lying, nose out");
  assert.ok(o.tailZ + L > 0.5, "starts with its nose already at the mouth, in the hangar");
  rollPose(R.rollSec, geom, o);
  assert.ok(
    Math.abs(o.tailZ - geom.restZ) < 1e-9,
    "the tail is over the launch spot when the erect begins",
  );
  assert.equal(o.headY, 0);
  // Upright, on the spot, before the hold starts: the very pose the hold begins with.
  rollPose(PRE_SEC, geom, o);
  assert.ok(Math.abs(o.tailY - geom.restY) < 1e-9);
  assert.ok(Math.abs(o.tailZ - geom.restZ) < 1e-9);
  assert.ok(Math.abs(o.headY - g.axis[1]) < 1e-9);
  assert.ok(Math.abs(o.headZ - g.axis[2]) < 1e-9);
  assert.equal(o.deploy, 1, "legs out on the spot");
  rollPose(PRE_SEC + 5, geom, o);
  assert.ok(Math.abs(o.headY - g.axis[1]) < 1e-9, "stays there");
  // Moves smoothly: no step larger than a little between samples.
  const a = out();
  const b = out();
  for (let i = 1; i < samples.length; i++) {
    rollPose(samples[i - 1]!, geom, a);
    rollPose(samples[i]!, geom, b);
    assert.ok(Math.hypot(b.tailY - a.tailY, b.tailZ - a.tailZ) < 0.12, "no jump");
    assert.ok(Math.hypot(b.headY - a.headY, b.headZ - a.headZ) < 0.12, "no snap");
  }
});

test("the erector is down during the roll-out, rises with the erect, and lowers again within the hold", () => {
  assert.equal(erectorRaise(0), 0);
  assert.equal(erectorRaise(R.rollSec), 0);
  let prev = 0;
  for (let t = R.rollSec; t <= PRE_SEC; t += 0.05) {
    const v = erectorRaise(t);
    assert.ok(v >= prev - 1e-9 && v <= 1, "rises steadily");
    prev = v;
  }
  assert.ok(Math.abs(erectorRaise(PRE_SEC) - 1) < 1e-9, "fully up when the rocket stands");
  assert.equal(
    erectorRaise(PRE_SEC + LOOK.traffic.holdSec),
    0,
    "down again by the end of the hold",
  );
  assert.ok(R.lowerSec + R.liftHoldSec <= LOOK.traffic.holdSec, "the hold is not lengthened");
  assert.equal(erectorRaise(PRE_SEC + 30), 0);
});
