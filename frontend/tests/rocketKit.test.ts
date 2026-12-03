// Tests for the rocket builder. Run: npm test.
import assert from "node:assert/strict";
import { test } from "node:test";
import * as THREE from "three";

import type { Kit } from "../src/belt/materials.ts";
import { buildRocket, legDeploy, setRocketPhase } from "../src/belt/traffic/rocketKit.ts";
import {
  AMBIENT_STYLES,
  DATA_STYLE,
  ROCKET_STYLES,
  silhouetteKey,
} from "../src/belt/traffic/rocketStyles.ts";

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
    assert.ok(Math.abs(len - s.length) < s.length * 0.05, `${s.body} ${len} vs ${s.length}`);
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

type Info = { kinds: string[]; parts: number };
const info = (g: THREE.Group) => g.userData.rocket as Info;
const meshesOf = (g: THREE.Group) => {
  const out: THREE.Mesh[] = [];
  g.traverse((o) => o instanceof THREE.Mesh && out.push(o));
  return out;
};

test("every rocket has at least 12 distinct kinds of part and the real ones", () => {
  for (const s of all) {
    const k = new Set(info(buildRocket(s, kit)).kinds);
    assert.ok(k.size >= 12, `${s.body} ${[...k].join(",")}`);
    for (const need of [
      "window",
      "bell",
      "bell-glow",
      "rcs",
      "nav-port",
      "nav-starboard",
      "strobe",
      "leg",
      "panel",
      "livery",
    ])
      assert.ok(k.has(need), `${s.body} lacks ${need}`);
  }
});

test("each rocket stays under 25 draw calls (one mesh per material, plus legs)", () => {
  for (const s of all) {
    const n = meshesOf(buildRocket(s, kit)).length;
    assert.ok(n <= 20, `${s.body} ${n}`);
  }
});

test("no two asteroid rockets share a hull shape", () => {
  const sig = Object.values(ROCKET_STYLES).map((s) => {
    const g = buildRocket(s, kit);
    let v = 0;
    for (const m of meshesOf(g)) v += m.geometry.getAttribute("position").count;
    const b = new THREE.Box3().setFromObject(g);
    return `${silhouetteKey(s)}|${v}|${(b.max.x - b.min.x).toFixed(2)}`;
  });
  assert.equal(new Set(sig).size, sig.length);
});

test("landing legs fold flat in flight and splay out when deployed, with no allocation", () => {
  const g = buildRocket(ROCKET_STYLES.jobs, kit);
  const legs = meshesOf(g).filter((m) => m.name === "leg");
  assert.ok(legs.length >= 3);
  const box = (d: number) => {
    setRocketPhase(g, d, 0);
    return new THREE.Box3().setFromObject(g);
  };
  const folded = box(0);
  const out = box(1);
  assert.ok(out.max.x - out.min.x > folded.max.x - folded.min.x + 0.15);
  // Feet reach the nozzle plane, so a rocket standing on a pad stands on its legs.
  assert.ok(out.min.z <= -ROCKET_STYLES.jobs.length / 2 + 0.03);
  assert.ok(folded.min.z >= -ROCKET_STYLES.jobs.length / 2 - 0.001);
});

test("legDeploy: in at lift-off, folds, out before touchdown, out on the pad", () => {
  assert.equal(legDeploy(0, 30, true, true), 1);
  assert.equal(legDeploy(10, 20, true, true), 0);
  assert.equal(legDeploy(30, 0.2, true, true), 1);
  assert.equal(legDeploy(30, -1, true, true), 1);
  assert.equal(legDeploy(10, 20, false, false), 0);
  assert.equal(legDeploy(0, 20, false, true), 0);
  const mid = legDeploy(30, 3.4 - 0.6, true, true);
  assert.ok(mid > 0 && mid < 1);
});
