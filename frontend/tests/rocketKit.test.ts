// Tests for the rocket builder. Run: npm test.
import assert from "node:assert/strict";
import { test } from "node:test";
import * as THREE from "three";

import type { Kit } from "../src/belt/materials.ts";
import { LOOK } from "../src/belt/look.ts";
import {
  buildRocket,
  legDeploy,
  pulseRocket,
  setRocketPhase,
} from "../src/belt/traffic/rocketKit.ts";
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

/** Largest distance from the z axis, per slice along the length (share of length), legs out. */
function outline(g: THREE.Group, length: number, slices = 32): number[] {
  setRocketPhase(g, 1, 0);
  g.updateMatrixWorld(true);
  const out = new Array<number>(slices).fill(0);
  const v = new THREE.Vector3();
  g.traverse((o) => {
    // The halo is light, not hull: the clearance rules are about the solid rocket.
    if (!(o instanceof THREE.Mesh) || !o.visible || o.userData.halo) return;
    const pos = o.geometry.getAttribute("position");
    for (let i = 0; i < pos.count; i++) {
      v.fromBufferAttribute(pos, i).applyMatrix4(o.matrixWorld);
      const k = Math.min(slices - 1, Math.max(0, Math.floor((v.z / length + 0.5) * slices)));
      out[k] = Math.max(out[k]!, Math.hypot(v.x, v.y) / length);
    }
  });
  return out;
}

test("no two asteroid rockets share an outline (radius sampled along the length)", () => {
  const ids = Object.keys(ROCKET_STYLES) as (keyof typeof ROCKET_STYLES)[];
  const prof = ids.map((id) =>
    outline(buildRocket(ROCKET_STYLES[id], kit), ROCKET_STYLES[id].length),
  );
  for (let a = 0; a < ids.length; a++) {
    for (let b = a + 1; b < ids.length; b++) {
      let d = 0;
      for (let i = 0; i < prof[a]!.length; i++) d += Math.abs(prof[a]![i]! - prof[b]![i]!);
      d /= prof[a]!.length;
      assert.ok(d > 0.04, `${ids[a]} vs ${ids[b]}: ${d.toFixed(4)}`);
    }
  }
});

test("each clearance radius covers its built rocket, legs out, and is not far above it", () => {
  const reach = (st: (typeof all)[number]) => Math.max(...outline(buildRocket(st, kit), 1));
  const R = LOOK.traffic.paths.rocketRadius;
  const check = (name: string, got: number, widest: number) => {
    assert.ok(got >= widest - 1e-6, `${name}: ${got} < ${widest}`);
    assert.ok(got <= widest + 0.12, `${name}: ${got} >> ${widest}`);
  };
  for (const id of Object.keys(ROCKET_STYLES) as (keyof typeof ROCKET_STYLES)[])
    check(id, R[id], reach(ROCKET_STYLES[id]));
  // The ambient value is the widest of the ambient and data rockets.
  check("ambient", R.ambient, Math.max(...[...AMBIENT_STYLES, DATA_STYLE].map(reach)));
});

test("each rocket's reach profile (seven stations, tail to nose) covers its built outline and is not far above it", () => {
  // Per station, the largest distance from the axis over the slices that station stands for, legs out.
  const stations = (st: (typeof all)[number]) => {
    const o = outline(buildRocket(st, kit), st.length, 56).map((v) => v * st.length);
    return Array.from({ length: 7 }, (_, k) => {
      const lo = Math.max(0, Math.floor((k / 6 - 1 / 12) * 56));
      const hi = Math.min(55, Math.ceil((k / 6 + 1 / 12) * 56) - 1);
      return Math.max(...o.slice(lo, hi + 1));
    });
  };
  const P = LOOK.traffic.paths.rocketProfile;
  const check = (name: string, got: readonly number[], built: number[]) =>
    built.forEach((w, k) => {
      assert.ok(got[k]! >= w - 1e-6, `${name} station ${k}: ${got[k]} < ${w.toFixed(3)}`);
      assert.ok(got[k]! <= w + 0.08, `${name} station ${k}: ${got[k]} >> ${w.toFixed(3)}`);
    });
  for (const id of Object.keys(ROCKET_STYLES) as (keyof typeof ROCKET_STYLES)[])
    check(id, P[id], stations(ROCKET_STYLES[id]));
  const amb = [...AMBIENT_STYLES, DATA_STYLE].map(stations);
  check(
    "ambient",
    P.ambient,
    amb[0]!.map((_, k) => Math.max(...amb.map((a) => a[k]!))),
  );
  // The profile's widest station is the clearance radius.
  for (const id of Object.keys(ROCKET_STYLES) as (keyof typeof ROCKET_STYLES)[])
    assert.ok(Math.max(...P[id]) <= LOOK.traffic.paths.rocketRadius[id] + 1e-9, id);
});

test("landing struts are sturdy (radius about 0.018 of the length or more)", () => {
  for (const s of all) {
    const g = buildRocket(s, kit);
    const leg = g.children.find((c) => c.name === "leg") as THREE.Mesh;
    const pos = leg.geometry.getAttribute("position");
    leg.geometry.computeBoundingBox();
    const len = leg.geometry.boundingBox!.max.z;
    // Cross-section at the leg root (strut and fairing).
    let lo = 1e9;
    let hi = -1e9;
    for (let i = 0; i < pos.count; i++) {
      const z = pos.getZ(i);
      if (z < len * 0.1) {
        lo = Math.min(lo, pos.getX(i));
        hi = Math.max(hi, pos.getX(i));
      }
    }
    const radius = (hi - lo) / 2;
    assert.ok(radius >= Math.max(s.length * 0.018 * 0.95, 0.025), `${s.body} strut ${radius}`);
  }
});

test("strobes of two rockets of one style do not blink together", () => {
  const a = buildRocket(ROCKET_STYLES.jobs, kit);
  const b = buildRocket(ROCKET_STYLES.jobs, kit);
  let differ = 0;
  for (let t = 0; t < 6; t += 0.05) {
    setRocketPhase(a, 0, t);
    setRocketPhase(b, 0, t);
    if (
      (a.userData.rocket as { strobe: THREE.Mesh }).strobe.visible !==
      (b.userData.rocket as { strobe: THREE.Mesh }).strobe.visible
    )
      differ++;
  }
  assert.ok(differ > 3);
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

test("the data rocket has a halo and pulses softly; the others have neither", () => {
  const data = buildRocket(DATA_STYLE, kit);
  const refs = data.userData.rocket as { glow?: { halo: THREE.Mesh } };
  assert.ok(refs.glow, "a halo");
  assert.equal(refs.glow!.halo.userData.halo, true);
  const hits: unknown[] = [];
  refs.glow!.halo.raycast({} as never, hits as never);
  assert.equal(hits.length, 0, "the halo takes no click");
  const seen = new Set<number>();
  const period = 1 / LOOK.traffic.dataPulseHz;
  for (let k = 0; k < 8; k++) {
    pulseRocket(data, (k / 8) * period);
    seen.add(Math.round((refs.glow!.halo.material as THREE.MeshBasicMaterial).opacity * 1000));
  }
  assert.ok(seen.size > 3, "the halo's light moves");
  const lo = Math.min(...seen) / 1000;
  const hi = Math.max(...seen) / 1000;
  const peak = Math.max(...Object.values(LOOK.traffic.dataHaloOpacity as Record<string, number>));
  assert.ok(hi <= peak * (1 + LOOK.traffic.dataPulseDepth) + 1e-3);
  assert.ok(lo > 0, "never goes dark");
  for (const s of [...Object.values(ROCKET_STYLES), ...AMBIENT_STYLES]) {
    assert.equal((buildRocket(s, kit).userData.rocket as { glow?: unknown }).glow, undefined);
  }
});

test("the glow's peak is dataGlow itself, and the halo is fainter by day than by night", () => {
  const data = buildRocket(DATA_STYLE, kit);
  const g = (
    data.userData.rocket as { glow: { tint: THREE.MeshStandardMaterial; halo: THREE.Mesh } }
  ).glow;
  let top = 0;
  const period = 1 / LOOK.traffic.dataPulseHz;
  for (let k = 0; k < 64; k++) {
    pulseRocket(data, (k / 64) * period);
    top = Math.max(top, g.tint.emissiveIntensity);
  }
  assert.ok(Math.abs(top - LOOK.traffic.dataGlow) < 0.02 * LOOK.traffic.dataGlow, `peak ${top}`);
  const at = (night: boolean) => {
    pulseRocket(data, 0, night);
    return (g.halo.material as THREE.ShaderMaterial).opacity;
  };
  assert.ok(at(false) < at(true));
});
