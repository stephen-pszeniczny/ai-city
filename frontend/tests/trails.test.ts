// Tests for the rocket trails' slot logic and instanced mesh. Run: npm test.
import assert from "node:assert/strict";
import { test } from "node:test";

import type { Kit } from "../src/belt/materials.ts";
import { LOOK } from "../src/belt/look.ts";
import { createTrails, TrailPool } from "../src/belt/traffic/trails.ts";

const at = { x: 0, y: 0, z: 0 };
const back = { x: 0, y: 0, z: -1 };

test("never more than capacity particles are live", () => {
  const pool = new TrailPool(8);
  for (let i = 0; i < 100; i++) {
    pool.emit(at, back, 1);
    assert.ok(pool.live <= 8);
  }
  assert.equal(pool.live, 8);
});

test("a particle older than smokeLife frees its slot", () => {
  const pool = new TrailPool(8);
  pool.emit(at, back, 1);
  assert.ok(pool.live > 0);
  pool.update(LOOK.traffic.smokeLife + 0.01);
  assert.equal(pool.live, 0);
});

test("fire dies much sooner than smoke", () => {
  const pool = new TrailPool(8);
  pool.emit(at, back, 1);
  const both = pool.live;
  pool.update(LOOK.traffic.trailLife * 0.25);
  assert.ok(pool.live < both && pool.live > 0);
});

test("emit past capacity reuses the oldest slot", () => {
  const pool = new TrailPool(2);
  pool.spawn(1, 1, 0, 0, 0, 0, 0, 0, 3, 1, 1); // x=1
  pool.update(0.5);
  pool.spawn(1, 2, 0, 0, 0, 0, 0, 0, 3, 1, 1); // x=2, younger
  pool.spawn(1, 3, 0, 0, 0, 0, 0, 0, 3, 1, 1); // evicts x=1
  assert.equal(pool.live, 2);
  assert.deepEqual([...pool.px].sort(), [2, 3]);
});

test("the instanced mesh keeps its buffer size and takes no clicks", () => {
  const owned: { dispose(): void }[] = [];
  const kit = {
    keep: <T extends { dispose(): void }>(x: T) => (owned.push(x), x),
  } as unknown as Kit;
  const trails = createTrails(10, kit);
  const size = trails.mesh.instanceMatrix.array.length;
  for (let i = 0; i < 50; i++) trails.emit(at, back, 0.5);
  trails.update(0.016);
  assert.equal(trails.mesh.instanceMatrix.array.length, size);
  assert.ok(trails.mesh.instanceMatrix.count <= 10);
  const hits: unknown[] = [];
  trails.mesh.raycast({} as never, hits as never);
  assert.equal(hits.length, 0);
  trails.dispose();
  owned.forEach((o) => o.dispose());
});

test("trail settings come from LOOK.traffic", () => {
  const pool = new TrailPool(4);
  pool.emit(at, back, 1);
  const t = LOOK.traffic;
  assert.ok(Math.abs(pool.life[0]! - t.trailLife * t.fireShare) < 1e-6);
  assert.ok(Math.abs(pool.life[1]! - t.smokeLife) < 1e-6);
  assert.ok(Math.abs(pool.vz[0]! - -t.fireSpeed) < 1e-6);
  assert.ok(Math.abs(pool.size1[1]! - t.smokeSize) < 1e-6);
});
