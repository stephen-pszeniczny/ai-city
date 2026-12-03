// Tests for the 3D surface features and landing pads: they fit their spot's footprint and
// height cap, stand on the real rock, are cleaned up by the kit, and scale with quality.
// Run: npm test.
import assert from "node:assert/strict";
import { test } from "node:test";
import * as THREE from "three";

import { DECK_Y, ROCK_SCALE } from "../src/belt/growth/deck.ts";
import { rockGround } from "../src/belt/growth/ground.ts";
import { LOOK } from "../src/belt/look.ts";
import { ASTEROIDS } from "../src/belt/space/orbit.ts";
import { rockGeometry } from "../src/belt/space/rock.ts";
import { BIN_NUDGE, createSurfaceFeatures } from "../src/belt/surfaceFeatures.ts";
import { featureLayout, SIDE_Y, type FeatureSpot } from "../src/belt/surfaceLayout.ts";
import { stubKit } from "./growthStub.ts";

type Id = (typeof ASTEROIDS)[number]["id"];
const TOL = 0.02;
const rad = (d: number) => (d * Math.PI) / 180;

const grounds = new Map<Id, ReturnType<typeof rockGround>>();
function groundOf(id: Id) {
  let g = grounds.get(id);
  if (!g) {
    const i = ASTEROIDS.findIndex((a) => a.id === id);
    g = rockGround(rockGeometry(i * 3.7 + 1.3, ASTEROIDS[i]!.tint), ROCK_SCALE, DECK_Y);
    grounds.set(id, g);
  }
  return g;
}

const build = (id: Id) => {
  const { kit, kept } = stubKit();
  const fx = createSurfaceFeatures(id, kit, groundOf(id));
  return { ...fx, kit, kept };
};
const spotsOf = (id: Id): FeatureSpot[] => {
  const l = featureLayout(id);
  return [...l.features, l.pad, ...(l.bay ? [l.bay] : [])];
};

/** Every vertex of every mesh under `root` (instances included), in world space. */
function worldPoints(root: THREE.Object3D, each: (p: THREE.Vector3) => void) {
  root.updateMatrixWorld(true);
  const p = new THREE.Vector3();
  const m = new THREE.Matrix4();
  root.traverse((o) => {
    if (!(o instanceof THREE.Mesh) || !o.visible) return;
    const pos = o.geometry.attributes.position as THREE.BufferAttribute;
    const n = o instanceof THREE.InstancedMesh ? o.count : 1;
    for (let k = 0; k < n; k++) {
      if (o instanceof THREE.InstancedMesh) {
        o.getMatrixAt(k, m);
        m.premultiply(o.matrixWorld);
      } else m.copy(o.matrixWorld);
      for (let i = 0; i < pos.count; i++) each(p.fromBufferAttribute(pos, i).applyMatrix4(m));
    }
  });
}

test("every model fits its spot's footprint and height cap, and stands on the rock", () => {
  for (const { id } of ASTEROIDS) {
    const fx = build(id);
    const spots = spotsOf(id);
    assert.equal(fx.group.children.length, spots.length, id);
    spots.forEach((s, i) => {
      const placed = fx.group.children[i]!;
      const label = `${id} ${s.kind}`;
      for (const t of [0, 0.9, 2.3, 4.1, 7.7]) {
        fx.update(t);
        // Work in the spot's own frame: origin at its base, +y along the surface normal.
        const inv = placed.quaternion.clone().invert();
        let radius = 0;
        let top = -Infinity;
        let bottom = Infinity;
        worldPoints(placed, (w) => {
          const q = w.clone().sub(placed.position).applyQuaternion(inv);
          assert.ok(Number.isFinite(q.x + q.y + q.z), `${label}: NaN`);
          radius = Math.max(radius, Math.hypot(q.x, q.z));
          top = Math.max(top, q.y);
          bottom = Math.min(bottom, q.y);
        });
        assert.ok(radius <= s.size + TOL, `${label} t=${t}: radius ${radius} > ${s.size}`);
        assert.ok(top <= s.height + TOL, `${label} t=${t}: height ${top} > ${s.height}`);
        // (A launch hangar's struts and anchors reach down into the rock under its deck.)
        assert.ok(
          bottom >= (s.kind === "pad" || s.kind === "visitorBay" ? -1.6 : -0.4),
          `${label}: sinks ${bottom}`,
        );
        assert.ok(top > 0.04, `${label}: has no height`);
      }
      // The base sits on the rock.
      const ground = groundOf(id);
      const { x, z } = placed.position;
      if (s.onSide) {
        // Seating on the flank is checked by its own test (rim against the rock).
        if (s.kind === "pad" || s.kind === "visitorBay") {
          // A launch hangar picks its own level on the flank (the least ragged stretch).
          assert.ok(
            placed.position.y <= -1.2 && placed.position.y >= -3.1,
            `${label}: wrong height`,
          );
        } else assert.ok(Math.abs(placed.position.y - SIDE_Y) <= 0.6, `${label}: wrong height`);
      } else {
        assert.ok(Math.abs(placed.position.y - ground.top(x, z)) <= 0.1, `${label}: off the top`);
        assert.ok(
          Math.abs(Math.atan2(z, x) - rad(s.angleDeg)) < 1e-6 ||
            Math.abs(Math.hypot(x, z) - s.radialOffset) < 1e-6,
          `${label}: moved`,
        );
      }
      // Not secretly squeezed: the safety fit leaves a design nearly as built.
      assert.ok(placed.children[0]!.scale.x >= 0.8, `${label}: fit ${placed.children[0]!.scale.x}`);
    });
  }
});

test("features are off when disabled", () => {
  LOOK.asteroids.features.enabled = false;
  try {
    const { kit } = stubKit();
    const fx = createSurfaceFeatures("jobs", kit, groundOf("jobs"));
    assert.equal(fx.group.children.length, 0);
    fx.update(1);
  } finally {
    LOOK.asteroids.features.enabled = true;
  }
});

test("Balanced builds no more meshes and no more vertices than High", () => {
  const count = (id: Id) => {
    const fx = build(id);
    let meshes = 0;
    let verts = 0;
    fx.group.traverse((o) => {
      if (o instanceof THREE.Mesh) {
        meshes++;
        verts += (o.geometry.attributes.position as THREE.BufferAttribute).count;
      }
    });
    return { meshes, verts };
  };
  let strictlyLess = 0;
  for (const { id } of ASTEROIDS) {
    LOOK.quality.level = "high";
    const high = count(id);
    LOOK.quality.level = "balanced";
    try {
      const lite = count(id);
      assert.ok(lite.meshes <= high.meshes, `${id}: ${lite.meshes} > ${high.meshes}`);
      assert.ok(lite.verts <= high.verts, `${id}: verts`);
      if (lite.verts < high.verts) strictlyLess++;
    } finally {
      LOOK.quality.level = "high";
    }
  }
  assert.ok(strictlyLess >= 4, `Balanced drops small parts on ${strictlyLess} asteroids only`);
});

test("every geometry and material is handed to the kit", () => {
  for (const { id } of ASTEROIDS) {
    const fx = build(id);
    let meshes = 0;
    fx.group.traverse((o) => {
      if (!(o instanceof THREE.Mesh)) return;
      meshes++;
      assert.ok(fx.kept.has(o.geometry), `${id}: a geometry is not kept`);
      for (const m of [o.material].flat())
        assert.ok(fx.kept.has(m), `${id}: a material is not kept`);
    });
    assert.ok(meshes > 0, id);
  }
});

test("update moves things, makes no objects, and reduced motion calms it", () => {
  const { kit } = stubKit();
  const fx = createSurfaceFeatures("library", kit, groundOf("library"));
  const snap = (t: number, motion?: number) => {
    fx.update(t, motion);
    const out: number[] = [];
    fx.group.traverse((o) => out.push(o.rotation.y, o.position.y, o.scale.x));
    return out;
  };
  const before = fx.group.children.length;
  const a = snap(1);
  const b = snap(3.3);
  assert.notDeepEqual(a, b, "something moves");
  assert.deepEqual(snap(3.3), b, "same time, same pose");
  const calm = snap(3.3, 0.3);
  assert.equal(fx.group.children.length, before);
  assert.ok(calm.every(Number.isFinite));
  LOOK.asteroids.features.motion = 0;
  try {
    assert.deepEqual(snap(1), snap(9), "motion 0 holds still");
  } finally {
    LOOK.asteroids.features.motion = 1;
  }
});

test("different asteroids build different models", () => {
  const sig = (id: Id) => {
    const fx = build(id);
    let v = 0;
    fx.group.traverse((o) => {
      if (o instanceof THREE.Mesh)
        v += (o.geometry.attributes.position as THREE.BufferAttribute).count;
    });
    return v;
  };
  const sigs = ASTEROIDS.map((a) => sig(a.id));
  assert.equal(new Set(sigs).size, 7, sigs.join());
});

test("each asteroid's flags carry its own tint, even on one shared kit", () => {
  const { kit } = stubKit();
  const flagTints = (id: Id) => {
    const tint = ASTEROIDS.find((a) => a.id === id)!.tint;
    const fx = createSurfaceFeatures(id, kit, groundOf(id));
    const found = new Set<number>();
    fx.group.traverse((o) => {
      const m = o instanceof THREE.Mesh ? o.material : null;
      if (
        m instanceof THREE.MeshStandardMaterial &&
        m.side === THREE.DoubleSide &&
        m.emissive.getHex() !== 0
      ) {
        found.add(m.emissive.getHex());
      }
    });
    return { want: new THREE.Color(tint).getHex(), found };
  };
  // Build jobs first, so a cache keyed by kit alone would hand its teal to gym.
  for (const id of ["jobs", "gym"] as const) {
    const { want, found } = flagTints(id);
    if (id === "jobs") continue; // jobs has no flag
    assert.ok(found.has(want), `${id}: flag is not its own tint (${[...found].join()})`);
    assert.equal(found.size, 1, `${id}: other tints present`);
  }
});

test("side models sit flat on the flank: the footprint rim meets the rock (mean 0.1, worst 0.3)", () => {
  for (const { id } of ASTEROIDS) {
    const fx = build(id);
    const ground = groundOf(id);
    spotsOf(id).forEach((s, i) => {
      // (Launch hangars are seated level, and tested in launchPads.test.ts.)
      if (!s.onSide || s.kind === "pad" || s.kind === "visitorBay") return;
      const placed = fx.group.children[i]!;
      placed.updateMatrixWorld(true);
      const u = new THREE.Vector3(1, 0, 0).applyQuaternion(placed.quaternion);
      const v = new THREE.Vector3(0, 0, 1).applyQuaternion(placed.quaternion);
      const n = new THREE.Vector3(0, 1, 0).applyQuaternion(placed.quaternion);
      let worst = 0;
      let total = 0;
      for (let k = 0; k < 12; k++) {
        const a = (k / 12) * Math.PI * 2 + 0.26;
        const p = placed.position
          .clone()
          .addScaledVector(u, Math.cos(a) * s.size * 0.8)
          .addScaledVector(v, Math.sin(a) * s.size * 0.8);
        const reach = ground.radius(Math.atan2(p.z, p.x) + BIN_NUDGE, p.y);
        const radial = new THREE.Vector3(p.x, 0, p.z).normalize();
        // Gap along the surface normal between the base plane and the rock.
        const d = Math.abs((Math.hypot(p.x, p.z) - reach) * radial.dot(n));
        total += d / 12;
        worst = Math.max(worst, d);
      }
      // rockGround reads reach in 5 degree by 0.25 bins, which jump by 0.3 or more, so the
      // average gap is held to 0.1 and the worst single sample to 0.3.
      const [meanMax, worstMax] = [0.1, 0.3];
      assert.ok(total <= meanMax, `${id} ${s.kind}: mean rim gap ${total.toFixed(2)}`);
      assert.ok(worst <= worstMax, `${id} ${s.kind}: rim ${worst.toFixed(2)} off the rock`);
    });
  }
});

test("reduced motion swings less than full motion at a small time", () => {
  const { kit } = stubKit();
  const fx = createSurfaceFeatures("jobs", kit, groundOf("jobs")); // scan dish sweeps by sine
  const rotations = () => {
    const r: number[] = [];
    fx.group.traverse((o) => r.push(o.rotation.y));
    return r;
  };
  fx.update(0, 1);
  const rest = rotations();
  const swing = (motion: number) => {
    fx.update(0.9, motion);
    return Math.max(...rotations().map((v, i) => Math.abs(v - rest[i]!)));
  };
  const full = swing(1);
  const calm = swing(0.3);
  assert.ok(full > 0.1, `full swing ${full}`);
  assert.ok(calm < full * 0.6, `calm ${calm} vs full ${full}`);
});
