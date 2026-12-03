// The owner's ask: from the belt's start view, one rocket is usually seen crossing the scene.
// Sampled every 2 s for 60 s over several seeds, at least 80% of samples have a rocket inside
// the camera's view. Run: npm test.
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

test("at least 80% of 2-second samples of the belt view have a rocket crossing it", () => {
  const ctx: PathContext = { speed: ORBIT_SPEED, growthOf: () => 1, cameras: [] };
  const p = new THREE.Vector3();
  let seen = 0;
  let total = 0;
  const per: string[] = [];
  for (const seed of [11, 12, 13, 14]) {
    const sched = createSchedule({ quality: LOOK.quality.level, seed, ctx });
    let hit = 0;
    let n = 0;
    for (let i = 0; i <= 60 * 30; i++) {
      const t = i / 30;
      sched.tick(t, false, inView);
      if (i % 60 !== 0) continue;
      n++;
      const found = sched.inAir().some((f) => {
        const u = Math.min(1, Math.max(0, (t - f.startedAt) / f.path.seconds));
        return inView(pointAt(f.path, ease(u), p));
      });
      if (found) hit++;
    }
    per.push(`${seed}:${hit}/${n}`);
    seen += hit;
    total += n;
  }
  const pct = (100 * seen) / total;
  console.log(`belt-view samples with a rocket: ${seen}/${total} = ${pct.toFixed(1)}% (${per})`);
  assert.ok(pct >= 80, `${pct.toFixed(1)}% of samples had a rocket in view (${per})`);
});
