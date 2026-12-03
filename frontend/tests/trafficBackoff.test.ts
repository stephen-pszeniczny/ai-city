// A rejected optional (ambient) path is not redrawn for 2 s: the back-off was lost when the
// wait was taken as the smaller of the old time and now + 2. Run: npm test.
import assert from "node:assert/strict";
import { test } from "node:test";
import * as THREE from "three";

import { type TrafficPath } from "../src/belt/traffic/trafficPaths.ts";
import { createSchedule } from "../src/belt/traffic/trafficSchedule.ts";

test("a rejected ambient path is drawn again no sooner than 2 s later", () => {
  let now = 0;
  const looked: number[] = [];
  const mk = (seed: number, t0: number): TrafficPath => {
    const a = new THREE.Vector3(seed, 0, 0);
    let seen = false;
    return {
      kind: "outbound",
      // the schedule looks at a path's points when it decides whether it crosses the view
      from: () => (seen || (seen = true), looked.push(now), a),
      to: () => a,
      c1: new THREE.Vector3(),
      c2: new THREE.Vector3(),
      seconds: 400,
      t0,
      homePad: 0,
      redraw: () => {},
    };
  };
  const sched = createSchedule({
    quality: "high",
    seed: 5,
    ctx: { speed: 7, growthOf: () => 0, cameras: [] },
    paths: { ambient: mk, ret: (_id, seed, t0) => mk(seed, t0) },
  });
  // nothing is ever in view, so every ambient path is turned down unless the sky is empty
  for (let i = 0; i < 60 * 300; i++) {
    now = i / 60;
    sched.tick(now, false, () => false);
  }
  const checks = looked.filter((t) => t > 40);
  assert.ok(checks.length > 3, `only ${checks.length} checks`);
  // each look is several from() calls in one tick: keep the first of each tick
  const ticks = [...new Set(checks.map((t) => t.toFixed(4)))].map(Number);
  for (let i = 1; i < ticks.length; i++) {
    assert.ok(ticks[i]! - ticks[i - 1]! >= 1.9, `looks at ${ticks[i - 1]} and ${ticks[i]}`);
  }
});
