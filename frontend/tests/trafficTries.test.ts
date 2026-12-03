// A path draw is spread over ticks: no tick makes more than one try (a draw of 8 to 40 tries
// in one frame was a visible stutter). Run: npm test.
import assert from "node:assert/strict";
import { test } from "node:test";

import * as THREE from "three";

import { LOOK } from "../src/belt/look.ts";
import { ORBIT_SPEED } from "../src/belt/space/orbit.ts";
import { drawStats, type PathContext } from "../src/belt/traffic/trafficPaths.ts";
import { createSchedule } from "../src/belt/traffic/trafficSchedule.ts";

test("no tick makes more than one path try, and paths still get drawn and flown", () => {
  // Cameras all round the belt, so most tries are turned down and a draw goes on to its last try.
  const cameras: THREE.Vector3[] = [];
  for (let a = 0; a < 72; a++)
    for (const r of [55, 70, 85, 100])
      for (const y of [-12, 0, 12])
        cameras.push(new THREE.Vector3(Math.cos(a / 11.46) * r, y, Math.sin(a / 11.46) * r));
  const ctx: PathContext = { speed: ORBIT_SPEED, growthOf: () => 1, cameras };
  const sched = createSchedule({ quality: LOOK.quality.level, seed: 7, ctx });
  let worst = 0;
  let launches = 0;
  const start = drawStats.tries;
  for (let i = 0; i < 60 * 100; i++) {
    const before = drawStats.tries;
    const res = sched.tick(i / 30, false, () => true);
    launches += res.launched.length;
    worst = Math.max(worst, drawStats.tries - before);
  }
  assert.ok(worst <= 1, `a tick made ${worst} tries`);
  assert.ok(drawStats.tries - start >= 2, "paths were drawn");
  assert.ok(
    launches >= 1,
    `only ${launches} launches in 100 s (the first plain launch is 45 to 90 s in)`,
  );
});
