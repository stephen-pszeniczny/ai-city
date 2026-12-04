// Ambient rockets (the Post Office's and the station's) only launch when their path crosses the belt's
// start view; visits go between asteroids (owner revision, 2026-12-03: the sky is often empty, so the old
// "80% of samples have a rocket in view" rule is gone). Run: npm test.
import assert from "node:assert/strict";
import { test } from "node:test";
import * as THREE from "three";

import { BELT_HOME } from "../src/belt/beltHome.ts";
import { LOOK } from "../src/belt/look.ts";
import { ORBIT_SPEED } from "../src/belt/space/orbit.ts";
import { ease } from "../src/belt/traffic/flightEase.ts";
import { pointAt, type PathContext } from "../src/belt/traffic/trafficPaths.ts";
import { createSchedule } from "../src/belt/traffic/trafficSchedule.ts";

const cam = new THREE.PerspectiveCamera(38, 1440 / 900, 0.5, 20000);
cam.position.set(...BELT_HOME.position);
cam.lookAt(...BELT_HOME.target);
cam.updateMatrixWorld(true);
const frustum = new THREE.Frustum().setFromProjectionMatrix(
  new THREE.Matrix4().multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse),
);
const inView = (p: THREE.Vector3) => frustum.containsPoint(p);

test("every ambient rocket launched crosses the belt view, and the sky is empty a good share of the time", () => {
  const ctx: PathContext = { speed: ORBIT_SPEED, growthOf: () => 1, cameras: [] };
  const p = new THREE.Vector3();
  let ambient = 0;
  let empty = 0;
  let total = 0;
  for (const seed of [11, 12, 13, 14]) {
    const sched = createSchedule({ quality: LOOK.quality.level, seed, ctx });
    for (let i = 0; i <= 60 * 1500; i++) {
      const t = i / 30;
      const r = sched.tick(t, false, inView);
      for (const f of r.launched) {
        if (f.rocket || f.path.kind === "data") continue;
        ambient++;
        let seen = 0;
        for (const u of [0.2, 0.35, 0.5, 0.65, 0.8])
          if (inView(pointAt(f.path, ease(u), p))) seen++;
        assert.ok(
          seen >= LOOK.traffic.crossMinSeen,
          `seed ${seed}: an ambient rocket crosses nothing`,
        );
      }
      if (i % 60 === 0 && t > 120) {
        total++;
        if (sched.inAir().length === 0) empty++;
      }
    }
  }
  assert.ok(ambient > 0, "no ambient rocket flew");
  assert.ok(
    empty / total >= 0.25,
    `sky empty only ${((100 * empty) / total).toFixed(0)}% of samples`,
  );
});
