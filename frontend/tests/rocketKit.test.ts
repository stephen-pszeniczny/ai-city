// Tests for the rocket builder. Run: npm test.
import assert from "node:assert/strict";
import { test } from "node:test";
import * as THREE from "three";

import type { Kit } from "../src/belt/materials.ts";
import { buildRocket } from "../src/belt/traffic/rocketKit.ts";
import { AMBIENT_STYLES, DATA_STYLE, ROCKET_STYLES } from "../src/belt/traffic/rocketStyles.ts";

const owned: { dispose(): void }[] = [];
const kit = {
  keep: <T extends { dispose(): void }>(x: T) => (owned.push(x), x),
  mats: { steel: new THREE.MeshStandardMaterial() },
  glow: () => new THREE.MeshBasicMaterial(),
} as unknown as Kit;
const all = [...Object.values(ROCKET_STYLES), ...AMBIENT_STYLES, DATA_STYLE];

test("each rocket is about its style's length along z, nose forward", () => {
  for (const s of all) {
    const box = new THREE.Box3().setFromObject(buildRocket(s, kit));
    const len = box.max.z - box.min.z;
    assert.ok(Math.abs(len - s.length) < s.length * 0.2, `${s.body} ${len} vs ${s.length}`);
    assert.ok(box.max.z > 0 && box.min.z < 0);
  }
});

test("rockets of one style share geometry and materials and take no clicks", () => {
  const a = buildRocket(DATA_STYLE, kit);
  const b = buildRocket(DATA_STYLE, kit);
  const ma = a.children[0] as THREE.Mesh;
  const mb = b.children[0] as THREE.Mesh;
  assert.equal(ma.geometry, mb.geometry);
  assert.equal(ma.material, mb.material);
  a.traverse((o) => {
    const hits: unknown[] = [];
    o.raycast({} as never, hits as never);
    assert.equal(hits.length, 0);
  });
});
