// Tests for where the distant planets and the second galaxy sit in the sky. Run: npm test.
import assert from "node:assert/strict";
import { test } from "node:test";

import * as THREE from "three";

import { skyBodies } from "../src/belt/space/skyLayout.ts";
import { EARTH_POS, SUN_DIR } from "../src/belt/space/skyDirections.ts";

const SEED = 184;
const deg = (a: THREE.Vector3, b: THREE.Vector3) => (a.angleTo(b) * 180) / Math.PI;

test("the layout is the same every time for one seed", () => {
  const a = skyBodies(SEED).map((b) => [b.kind, b.dir.toArray(), b.angularSize, b.tilt]);
  const b = skyBodies(SEED).map((b) => [b.kind, b.dir.toArray(), b.angularSize, b.tilt]);
  assert.deepEqual(a, b);
});

test("a desert world, a ringed gas giant, an ice moon and a galaxy all exist", () => {
  const kinds = new Set(skyBodies(SEED).map((b) => b.kind));
  for (const k of ["desert", "ringed-gas", "ice-moon", "galaxy"])
    assert.ok(kinds.has(k as never), k);
});

test("nothing sits near the sun, Earth or another body", () => {
  const bodies = skyBodies(SEED);
  const earth = EARTH_POS.clone().normalize();
  bodies.forEach((b, i) => {
    assert.ok(deg(b.dir, SUN_DIR) > 25, `${b.kind} too near the sun`);
    assert.ok(deg(b.dir, earth) > 20, `${b.kind} too near Earth`);
    bodies.forEach((o, j) => {
      if (j > i) assert.ok(deg(b.dir, o.dir) > 12, `${b.kind} too near ${o.kind}`);
    });
  });
});

test("sizes are small: planets 0.01 to 0.06 radians, the galaxy up to 0.25", () => {
  for (const b of skyBodies(SEED)) {
    if (b.kind === "galaxy") assert.ok(b.angularSize > 0.01 && b.angularSize <= 0.25);
    else assert.ok(b.angularSize >= 0.01 && b.angularSize <= 0.06, b.kind);
  }
});

test("at least three bodies are in view at the home camera", () => {
  const cam = new THREE.PerspectiveCamera(38, 1.6, 1, 20000);
  cam.position.set(0, 22, 78);
  cam.lookAt(0, 0, 0);
  cam.updateMatrixWorld();
  cam.updateProjectionMatrix();
  const inView = skyBodies(SEED).filter((b) => {
    const p = b.dir.clone().multiplyScalar(6500).project(cam);
    return p.z < 1 && Math.abs(p.x) < 1 && Math.abs(p.y) < 1;
  });
  assert.ok(inView.length >= 3, `only ${inView.length} in view`);
});

test("no NaN, unit directions, and other seeds also work", () => {
  for (const seed of [SEED, 1, 2, 3, 99]) {
    for (const b of skyBodies(seed)) {
      assert.ok(Number.isFinite(b.angularSize) && Number.isFinite(b.tilt));
      assert.ok(b.dir.toArray().every(Number.isFinite));
      assert.ok(Math.abs(b.dir.length() - 1) < 1e-6);
    }
  }
});

// Screen rows (1440 x 900) at the home view: the station and its wings reach down from
// about y 335, and the asteroids' labels sit about y 190 to 262. Bodies must stay above
// the station and off the label band, and the top-right switch box, while the sky turns.
test("bodies stay clear of the station, labels and switches while the sky turns", () => {
  const cam = new THREE.PerspectiveCamera(38, 1.6, 1, 20000);
  cam.position.set(0, 22, 78);
  cam.lookAt(0, 0, 0);
  cam.updateMatrixWorld();
  cam.updateProjectionMatrix();
  for (const b of skyBodies(SEED)) {
    if (b.kind === "galaxy") continue;
    for (const turn of [-20, -10, 0, 10, 20]) {
      const p = b.dir
        .clone()
        .applyAxisAngle(new THREE.Vector3(0, 1, 0), (turn * Math.PI) / 180)
        .multiplyScalar(6500)
        .project(cam);
      const x = (p.x + 1) * 720;
      const y = (1 - p.y) * 450;
      if (x < 0 || x > 1440) continue;
      assert.ok(y < 325, `${b.kind} at turn ${turn} is at y ${Math.round(y)}, over the station`);
      assert.ok(
        y < 185 || y > 266,
        `${b.kind} at turn ${turn} is in the label band, y ${Math.round(y)}`,
      );
      assert.ok(
        !(x > 990 && x < 1270 && y < 95),
        `${b.kind} at turn ${turn} is under the switches`,
      );
    }
  }
});
