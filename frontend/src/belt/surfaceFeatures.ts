// The 3D surface features and landing pads on each asteroid: an observatory, a rocket
// terminal, hoops, a dig site, cabins, a runway, crystal spires, plus a rover and a pad each.
// Where they stand comes from surfaceLayout.ts; this builds the models and sets them on the
// real rock with `rockGround`. Each spot is one small group of merged meshes (a few draw
// calls), with the few moving parts (dishes, lamps, pulses) animated without allocating.
// Everything goes through the kit, which frees it, and every model is checked against its
// spot's footprint and height cap (see `fit`).
import * as THREE from "three";

import type { BuildingId } from "../api";
import { type Builder, builder, palette, type Palette } from "./growth/parts.ts";
import type { Ground } from "./growth/ground.ts";
import { LOOK } from "./look.ts";
import type { Kit } from "./materials.ts";
import { qualityPreset } from "./quality.ts";
import { ASTEROIDS } from "./space/orbit.ts";
import { featureLayout, SIDE_Y, type FeatureSpot } from "./surfaceLayout.ts";

type At = [number, number, number];
type Anim = (t: number) => void;

/** What a model builder works with: its parts list, palette, lamps and the animations it adds. */
type Ctx = {
  kit: Kit;
  P: Palette;
  b: Builder;
  root: THREE.Group;
  /** Balanced: fewer small parts. */
  lite: boolean;
  /** A model hanging on the flank: its footing digs deeper into the rock (0.32 against 0.2). */
  side: boolean;
  anim: Anim[];
  /** Lamp size multiplier (LOOK.asteroids.features.lampSize). */
  lampSize: number;
  /** A glow in any colour, scaled by LOOK.asteroids.features.lights. */
  lit(hex: THREE.ColorRepresentation, k: number): THREE.Material;
  /** Which of several models of one kind this is (the n-th cabin). */
  variant: number;
  shared: Shared;
};

type Shared = {
  ball: THREE.BufferGeometry;
  ore: THREE.BufferGeometry;
  dish: THREE.MeshStandardMaterial;
  flag: THREE.MeshStandardMaterial;
  leaf: THREE.MeshStandardMaterial;
};
// Geometry and plain materials are made once per kit; the tinted ones once per kit and tint
// (one kit serves every asteroid, so a cache keyed by the kit alone would give all of them
// the first asteroid's colour).
const sharedByKit = new WeakMap<object, Map<string, Shared>>();
function sharedFor(kit: Kit, tint: string): Shared {
  let byTint = sharedByKit.get(kit);
  if (!byTint) sharedByKit.set(kit, (byTint = new Map()));
  let s = byTint.get(tint);
  if (!s) {
    const first = byTint.values().next().value as Shared | undefined;
    const c = new THREE.Color(tint);
    s = {
      ball: first?.ball ?? kit.keep(new THREE.SphereGeometry(1, 8, 6)),
      ore: first?.ore ?? kit.keep(new THREE.OctahedronGeometry(1, 0)),
      dish:
        first?.dish ??
        kit.keep(
          new THREE.MeshStandardMaterial({
            color: 0xdfe6ee,
            roughness: 0.35,
            metalness: 0.5,
            side: THREE.DoubleSide,
          }),
        ),
      leaf:
        first?.leaf ??
        kit.keep(
          new THREE.MeshStandardMaterial({
            color: 0x4fbf6a,
            emissive: 0x1a5a2a,
            emissiveIntensity: 0.6,
            roughness: 0.8,
            flatShading: true,
          }),
        ),
      flag: kit.keep(
        new THREE.MeshStandardMaterial({
          color: c,
          emissive: c,
          emissiveIntensity: 0.5,
          roughness: 0.6,
          side: THREE.DoubleSide,
        }),
      ),
    };
    byTint.set(tint, s);
  }
  return s;
}

const WARM = 0xffc77a;
const WHITE = 0xfff2d8;
const UP = new THREE.Vector3(0, 1, 0);
const TAU = Math.PI * 2;
/** Added to a side spot's bearing before reading the rock's reach (keeps it off a bin edge). */
export const BIN_NUDGE = rad(0.5);
function rad(d: number) {
  return (d * Math.PI) / 180;
}

// ---------------------------------------------------------------- small helpers

/** A footing that hides small gaps between a model and the uneven rock: sunk into it. */
function foot(c: Ctx, r: number) {
  const depth = c.side ? 0.32 : 0.2;
  c.b.cylinder(r, r * 1.02, depth, c.P.dark, [0, 0.02 - depth / 2, 0], { sides: 20 });
}

/** A bowl (dish) opening upward: a shallow cap of a sphere, flipped. Origin at its lowest point. */
function bowl(rim: number, theta = 0.8): THREE.BufferGeometry {
  const rs = rim / Math.sin(theta);
  const g = new THREE.SphereGeometry(rs, 18, 5, 0, TAU, 0, theta);
  g.rotateX(Math.PI);
  g.translate(0, rs, 0);
  return g;
}

/** A group that turns or sways; its own parts merge into one mesh per material. */
function moving(c: Ctx, at: At): { g: THREE.Group; b: Builder; done(): void } {
  const g = new THREE.Group();
  g.position.set(...at);
  c.root.add(g);
  const b = builder(c.kit);
  return { g, b, done: () => b.into(g) };
}

/** A lamp that flashes: lit for part of every `period` seconds. */
function blinker(
  c: Ctx,
  at: At,
  r: number,
  period: number,
  offset = 0,
  mat: THREE.Material = c.lit(c.P.tint, 3),
) {
  r *= c.lampSize;
  const m = new THREE.Mesh(c.shared.ball, mat);
  m.scale.setScalar(r);
  m.position.set(...at);
  c.root.add(m);
  c.anim.push((t) => m.scale.setScalar(((t + offset) % period) / period < 0.5 ? r : r * 0.4));
}

/** Small lamps in a ring, lit in turns (alternate ones swell). One instanced mesh. */
function lampRing(c: Ctx, n: number, radius: number, y: number, r: number, period = 1.2) {
  const spots: At[] = [];
  for (let i = 0; i < n; i++) {
    const a = (i / n) * TAU;
    spots.push([Math.cos(a) * radius, y, Math.sin(a) * radius]);
  }
  chase(c, spots, r, c.lit(c.P.tint, 3), period, 2);
}

/** Instanced lamps that chase: every `phases`-th lamp swells in turn. */
function chase(
  c: Ctx,
  spots: At[],
  r: number,
  mat: THREE.Material,
  period: number,
  phases: number,
) {
  r *= c.lampSize;
  const mesh = new THREE.InstancedMesh(c.shared.ball, mat, spots.length);
  mesh.frustumCulled = false;
  const o = new THREE.Object3D();
  const set = (on: number) => {
    spots.forEach((p, i) => {
      o.position.set(...p);
      o.scale.setScalar(i % phases === on ? r : r * 0.45);
      o.updateMatrix();
      mesh.setMatrixAt(i, o.matrix);
    });
    mesh.instanceMatrix.needsUpdate = true;
  };
  let last = -1;
  set(0);
  c.root.add(mesh);
  c.anim.push((t) => {
    const on = Math.floor((t / period) * phases) % phases;
    if (on !== last) {
      last = on;
      set(on);
    }
  });
}

/** A dish on a pedestal that turns (a `scan` angle) as it listens. */
function dishOnPost(c: Ctx, rim: number, post: number, speed: number, sweep: number) {
  const { b, P } = c;
  foot(c, rim * 1.1);
  b.cylinder(rim * 0.2, rim * 0.28, post, P.steel, [0, post / 2, 0], { sides: 8 });
  const h = moving(c, [0, post, 0]);
  const tilt = 0.9;
  const q = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), tilt);
  h.b.add(bowl(rim), c.shared.dish, [0, 0, 0], { turn: q });
  const n = new THREE.Vector3(0, 1, 0).applyQuaternion(q);
  h.b.rod(new THREE.Vector3(0, 0.02, 0), n.clone().multiplyScalar(rim * 0.9), 0.012, P.steel);
  h.b.ball(rim * 0.09, c.lit(P.tint, 3) as THREE.Material, n.clone().multiplyScalar(rim * 0.95));
  h.b.cylinder(rim * 0.12, rim * 0.16, rim * 0.3, P.dark, [0, -rim * 0.05, 0], { sides: 8 });
  h.done();
  c.anim.push((t) => {
    h.g.rotation.y = sweep > 0 ? Math.sin(t * speed) * sweep : t * speed;
  });
}

/** A small six-wheeled rover; `kind` picks its gear (survey mast, pennant, hauled ore, crew dome, relay whip). Front is local +z. */
type RoverKind = "survey" | "pennant" | "haul" | "crew" | "relay";
function rover(c: Ctx, kind: RoverKind) {
  const { b, P } = c;
  foot(c, 0.17);
  b.box(0.22, 0.08, kind === "haul" ? 0.4 : 0.34, P.paint, [0, 0.1, 0]);
  b.box(0.17, 0.04, 0.3, P.dark, [0, 0.055, 0]);
  const zs = c.lite ? [-0.12, 0.12] : [-0.13, 0, 0.13];
  for (const z of zs) {
    for (const x of [-0.14, 0.14]) {
      b.cylinder(0.055, 0.055, 0.05, P.dark, [x, 0.055, z], {
        turn: [0, 0, Math.PI / 2],
        sides: 10,
      });
    }
  }
  b.ball(0.022, c.lit(WHITE, 3) as THREE.Material, [0, 0.11, 0.19]);
  if (kind === "survey") {
    b.rod(new THREE.Vector3(0, 0.14, -0.05), new THREE.Vector3(0, 0.26, -0.05), 0.01, P.steel);
    b.box(0.08, 0.05, 0.05, P.dark, [0, 0.28, -0.05]);
    b.ball(0.016, c.lit(P.tint, 3) as THREE.Material, [0, 0.28, -0.02]);
    b.box(0.2, 0.012, 0.12, P.solar, [0, 0.16, -0.1], { turn: [0.25, 0, 0] });
  } else if (kind === "relay") {
    b.rod(new THREE.Vector3(0.06, 0.14, -0.1), new THREE.Vector3(0.06, 0.28, -0.1), 0.008, P.steel);
    b.ball(0.02, c.lit(P.tint, 3) as THREE.Material, [0.06, 0.29, -0.1]);
    b.box(0.2, 0.012, 0.12, P.solar, [0, 0.16, 0.0], { turn: [0.25, 0, 0] });
  } else if (kind === "crew") {
    b.add(new THREE.SphereGeometry(0.1, 12, 6, 0, TAU, 0, Math.PI / 2), P.glass, [0, 0.14, 0.04]);
    b.ball(0.02, c.lit(WARM, 2.2) as THREE.Material, [0, 0.17, 0.04]);
    b.rod(
      new THREE.Vector3(0.08, 0.14, -0.12),
      new THREE.Vector3(0.08, 0.24, -0.12),
      0.007,
      P.steel,
    );
  } else if (kind === "haul") {
    b.box(0.2, 0.05, 0.24, P.deep, [0, 0.19, -0.07], { turn: [-0.14, 0, 0] });
    const ore = c.lit(P.tint, 2);
    for (const [x, z, r] of [
      [-0.04, -0.1, 0.04],
      [0.05, -0.05, 0.035],
      [0, -0.16, 0.03],
    ] as const) {
      b.add(new THREE.OctahedronGeometry(r, 0), ore, [x, 0.24, z]);
    }
  } else {
    // pennant: a mast with a waving flag
    b.rod(new THREE.Vector3(0.0, 0.14, -0.1), new THREE.Vector3(0, 0.6, -0.1), 0.009, P.steel);
    b.ball(0.02, c.lit(WHITE, 3) as THREE.Material, [0, 0.62, -0.1]);
    const f = moving(c, [0, 0.58, -0.1]);
    const tri = new THREE.BufferGeometry();
    tri.setAttribute(
      "position",
      new THREE.Float32BufferAttribute([0, 0, 0, 0, -0.09, 0, 0, -0.045, -0.2], 3),
    );
    tri.setAttribute("normal", new THREE.Float32BufferAttribute([1, 0, 0, 1, 0, 0, 1, 0, 0], 3));
    tri.setAttribute("uv", new THREE.Float32BufferAttribute([0, 0, 0, 1, 1, 0.5], 2));
    f.b.add(tri, c.shared.flag);
    f.done();
    c.anim.push((t) => {
      f.g.rotation.y = 0.35 * Math.sin(t * 3.1);
    });
  }
}

// ---------------------------------------------------------------- models by kind

const MODELS: Record<string, (c: Ctx) => void> = {
  // jobs
  observatoryDome(c) {
    const { b, P } = c;
    foot(c, 0.55);
    b.cylinder(0.5, 0.52, 0.16, P.paint, [0, 0.08, 0], { sides: 24 });
    b.add(new THREE.SphereGeometry(0.44, 22, 8, 0, TAU, 0, Math.PI / 2), P.glass, [0, 0.16, 0]);
    b.hoop(0.46, 0.02, c.lit(P.tint, 1.6), [0, 0.18, 0]);
    b.rod(new THREE.Vector3(0, 0.2, 0), new THREE.Vector3(0, 0.48, 0.2), 0.04, P.steel);
    b.ball(0.06, c.lit(P.tint, 3) as THREE.Material, [0, 0.26, 0]);
    b.box(0.14, 0.2, 0.12, P.dark, [0, 0.1, 0.5]);
    b.box(0.08, 0.12, 0.02, c.lit(WARM, 2), [0, 0.1, 0.565]);
    b.rod(new THREE.Vector3(0.3, 0, -0.2), new THREE.Vector3(0.3, 0.85, -0.2), 0.015, P.steel);
    blinker(c, [0.3, 0.88, -0.2], 0.035, 1.8);
  },
  scanDish(c) {
    dishOnPost(c, 0.17, 0.22, 0.8, 1.1);
  },
  rover: (c) => rover(c, "survey"),
  crewRover: (c) => rover(c, "crew"),
  relayRover: (c) => rover(c, "relay"),

  // mail
  sortingHall(c) {
    const { b, P } = c;
    foot(c, 0.72);
    b.box(1.2, 0.4, 0.62, P.white, [0, 0.2, 0]);
    b.cylinder(0.33, 0.33, 1.2, P.paint, [0, 0.4, 0], {
      turn: [0, 0, Math.PI / 2],
      size: [0.55, 1, 1],
    });
    b.box(1.0, 0.06, 0.02, c.lit(P.tint, 1.6), [0, 0.3, 0.315]);
    b.box(0.3, 0.28, 0.02, c.lit(WARM, 1.6), [0, 0.17, 0.315]);
    if (!c.lite) {
      for (const x of [-0.45, 0.45]) b.box(0.1, 0.12, 0.02, c.lit(WARM, 1.3), [x, 0.17, 0.315]);
      b.box(1.0, 0.04, 0.04, P.dark, [0, 0.43, -0.32]);
    }
    b.rod(
      new THREE.Vector3(-0.45, 0.5, -0.2),
      new THREE.Vector3(-0.45, 1.15, -0.2),
      0.015,
      P.steel,
    );
    blinker(c, [-0.45, 1.2, -0.2], 0.04, 1.6, 0.4);
  },
  gantry(c) {
    const { b, P } = c;
    foot(c, 0.38);
    b.box(0.56, 0.05, 0.56, P.dark, [0, 0.025, 0]);
    b.lattice(new THREE.Vector3(0, 0.05, 0), 1.9, 0.5, 0.3, P.steel, c.lite ? 3 : 5);
    b.box(0.4, 0.05, 0.4, P.dark, [0, 1.97, 0]);
    b.box(0.05, 0.05, 0.4, P.steel, [0, 1.85, 0.2]);
    b.rod(
      new THREE.Vector3(0, 1.85, 0.38),
      new THREE.Vector3(0, 1.2, 0.38),
      0.012,
      c.lit(P.tint, 1.6),
    );
    b.rod(new THREE.Vector3(0, 1.97, 0), new THREE.Vector3(0, 2.07, 0), 0.015, P.steel);
    blinker(c, [0, 2.11, 0], 0.05, 1.4);
  },
  beacon(c) {
    foot(c, 0.1);
    c.b.cylinder(0.018, 0.03, 0.3, c.P.steel, [0, 0.15, 0], { sides: 6 });
    blinker(c, [0, 0.37, 0], 0.06, 2.2, c.variant * 0.9);
  },
  pad(c) {
    const { b, P } = c;
    foot(c, 0.55);
    b.box(0.8, 0.05, 0.8, P.dark, [0, 0.025, 0]);
    b.box(0.5, 0.012, 0.05, c.lit(P.tint, 1.5), [0, 0.056, -0.1]);
    b.box(0.5, 0.012, 0.05, c.lit(P.tint, 1.5), [0, 0.056, 0.1]);
    if (!c.lite) b.box(0.04, 0.012, 0.3, c.lit(WHITE, 1.2), [0, 0.056, 0]);
    chase(
      c,
      [
        [-0.36, 0.07, -0.36],
        [0.36, 0.07, -0.36],
        [0.36, 0.07, 0.36],
        [-0.36, 0.07, 0.36],
      ],
      0.03,
      c.lit(P.tint, 3),
      1.2,
      2,
    );
  },

  roundPad(c) {
    const { b, P } = c;
    foot(c, 0.48);
    b.cylinder(0.48, 0.5, 0.06, P.dark, [0, 0.03, 0], { sides: 24 });
    b.hoop(0.36, 0.018, c.lit(P.tint, 1.6), [0, 0.065, 0]);
    b.cylinder(0.2, 0.2, 0.012, P.white, [0, 0.066, 0], { sides: 20 });
    lampRing(c, c.lite ? 4 : 6, 0.43, 0.075, 0.028);
  },

  // gym
  hoopTrack(c) {
    const { b, P } = c;
    foot(c, 0.78);
    b.box(1.5, 0.03, 0.5, P.dark, [0, 0.015, 0]);
    for (const z of [-0.22, 0.22]) b.box(1.5, 0.02, 0.03, c.lit(P.tint, 1.4), [0, 0.04, z]);
    const hoops = [
      [-0.6, 0.42],
      [-0.2, 0.52],
      [0.2, 0.42],
      [0.6, 0.6],
    ] as const;
    for (const [x, y] of hoops) {
      b.add(
        new THREE.TorusGeometry(0.3, 0.028, 6, c.lite ? 16 : 28),
        c.lit(P.tint, 1.8),
        [x, y, 0],
        {
          turn: [0, Math.PI / 2, 0],
        },
      );
      b.cylinder(0.03, 0.04, y - 0.28, P.steel, [x, (y - 0.28) / 2 + 0.02, 0], { sides: 6 });
    }
    b.rod(new THREE.Vector3(-0.72, 0.02, 0), new THREE.Vector3(-0.72, 1.15, 0), 0.014, P.steel);
    const flag = new THREE.BufferGeometry();
    flag.setAttribute(
      "position",
      new THREE.Float32BufferAttribute([-0.72, 1.14, 0, -0.72, 0.98, 0, -0.72, 1.06, 0.2], 3),
    );
    flag.setAttribute("normal", new THREE.Float32BufferAttribute([1, 0, 0, 1, 0, 0, 1, 0, 0], 3));
    flag.setAttribute("uv", new THREE.Float32BufferAttribute([0, 0, 0, 1, 1, 0.5], 2));
    b.add(flag, c.shared.flag);
    blinker(c, [-0.72, 1.18, 0], 0.035, 1.5);
    // A runner light goes through the hoops in turn.
    const run = new THREE.Mesh(c.shared.ball, c.lit(WHITE, 3));
    run.scale.setScalar(0.05 * c.lampSize);
    c.root.add(run);
    c.anim.push((t) => {
      const k = (t * 0.45) % 1;
      const f = k * (hoops.length - 1);
      const i = Math.min(hoops.length - 2, Math.floor(f));
      const [x0, y0] = hoops[i]!;
      const [x1, y1] = hoops[i + 1]!;
      const u = f - i;
      run.position.set(x0 + (x1 - x0) * u, y0 + (y1 - y0) * u + Math.sin(u * Math.PI) * 0.08, 0);
    });
  },
  pennantRover: (c) => rover(c, "pennant"),
  hexPad(c) {
    const { b, P } = c;
    foot(c, 0.5);
    b.cylinder(0.56, 0.56, 0.06, P.dark, [0, 0.03, 0], { sides: 6 });
    b.add(new THREE.TorusGeometry(0.46, 0.02, 4, 6), c.lit(P.tint, 1.6), [0, 0.065, 0], {
      turn: [Math.PI / 2, 0, 0],
    });
    b.cylinder(0.2, 0.2, 0.012, P.white, [0, 0.066, 0], { sides: 6 });
    const n = c.lite ? 3 : 6;
    chase(
      c,
      Array.from({ length: n }, (_, i): At => {
        const a = (i / n) * TAU;
        return [Math.cos(a) * 0.5, 0.075, Math.sin(a) * 0.5];
      }),
      0.03,
      c.lit(P.tint, 3),
      1.2,
      2,
    );
  },

  // projects
  drillPit(c) {
    const { b, P } = c;
    foot(c, 0.6);
    b.hoop(0.5, 0.1, P.rock, [0, 0.1, 0]);
    b.cylinder(0.5, 0.5, 0.02, P.dark, [0, 0.08, 0], { sides: 20 });
    b.cylinder(0.4, 0.4, 0.02, c.lit(P.tint, 1.3), [0, 0.095, 0], { sides: 20 });
    const ore = c.lit(P.tint, 2.4);
    const crystals: [number, number, number][] = [
      [0.1, 0.05, 0.12],
      [-0.15, 0.1, 0.09],
      [0.05, -0.17, 0.08],
      [-0.1, -0.1, 0.07],
      [0.2, -0.05, 0.06],
    ];
    for (const [x, z, r] of crystals.slice(0, c.lite ? 3 : 5)) {
      b.add(new THREE.OctahedronGeometry(r, 0), ore, [x, 0.12 + r * 1.2, z], { size: [1, 1.7, 1] });
    }
    const apex = new THREE.Vector3(0, 0.42, 0);
    for (let i = 0; i < 3; i++) {
      const a = (i / 3) * TAU + 0.5;
      b.rod(new THREE.Vector3(Math.cos(a) * 0.52, 0.08, Math.sin(a) * 0.52), apex, 0.014, P.steel);
    }
    b.rod(apex, new THREE.Vector3(0, 0.2, 0), 0.01, c.lit(P.tint, 1.4));
    blinker(c, [0, 0.45, 0], 0.03, 1.3);
    if (!c.lite) {
      for (const [a, r] of [
        [0.4, 0.7],
        [2.2, 0.68],
        [3.6, 0.7],
        [5.2, 0.66],
      ] as const) {
        b.add(new THREE.OctahedronGeometry(0.06, 0), P.rock, [
          Math.cos(a) * r,
          0.05,
          Math.sin(a) * r,
        ]);
      }
    }
  },
  crane(c) {
    const { b, P } = c;
    foot(c, 0.34);
    b.box(0.5, 0.08, 0.4, P.dark, [0, 0.04, 0]);
    b.lattice(new THREE.Vector3(0, 0.08, 0), 1.6, 0.22, 0.12, P.paint, c.lite ? 3 : 4);
    b.box(0.16, 0.14, 0.18, P.deep, [0, 0.3, 0.1]);
    b.rod(new THREE.Vector3(0, 1.68, 0), new THREE.Vector3(0, 1.9, 0), 0.02, P.steel);
    const j = moving(c, [0, 1.7, 0]);
    j.b.rod(new THREE.Vector3(0, 0, -0.15), new THREE.Vector3(0, 0, 0.42), 0.02, P.paint);
    j.b.box(0.1, 0.1, 0.12, P.deep, [0, 0, -0.2]);
    j.b.rod(new THREE.Vector3(0, 0, 0.4), new THREE.Vector3(0, -0.7, 0.4), 0.008, P.steel);
    j.b.box(0.05, 0.05, 0.05, c.lit(P.tint, 2), [0, -0.72, 0.4]);
    j.done();
    c.anim.push((t) => {
      j.g.rotation.y = Math.sin(t * 0.35) * 0.6;
    });
    blinker(c, [0, 1.94, 0], 0.045, 1.5, 0.3);
  },
  haulRover: (c) => rover(c, "haul"),
  crossPad(c) {
    const { b, P } = c;
    foot(c, 0.5);
    b.box(1.0, 0.05, 0.3, P.dark, [0, 0.025, 0]);
    b.box(0.3, 0.05, 1.0, P.dark, [0, 0.025, 0]);
    b.box(0.8, 0.012, 0.03, c.lit(P.tint, 1.5), [0, 0.056, 0]);
    b.box(0.03, 0.012, 0.8, c.lit(P.tint, 1.5), [0, 0.056, 0]);
    chase(
      c,
      [
        [0.44, 0.07, 0],
        [-0.44, 0.07, 0],
        [0, 0.07, 0.44],
        [0, 0.07, -0.44],
      ],
      0.035,
      c.lit(P.tint, 3),
      1.2,
      2,
    );
  },

  // relationships
  cabin(c) {
    const { b, P } = c;
    const v = c.variant % 3;
    foot(c, 0.32);
    b.cylinder(0.24, 0.25, 0.3, P.paint, [0, 0.15, 0], { sides: 14 });
    const warm = c.lit(WARM, 1.6);
    const wins = c.lite ? 3 : 5;
    for (let i = 0; i < wins; i++) {
      const a = Math.PI / 2 + ((i - (wins - 1) / 2) * TAU) / 8;
      b.box(0.07, 0.08, 0.02, warm, [Math.cos(a) * 0.245, 0.19, Math.sin(a) * 0.245], {
        turn: [0, Math.PI / 2 - a, 0],
      });
    }
    b.box(0.07, 0.15, 0.03, c.lit(WARM, 2.2), [0, 0.085, 0.245]);
    if (v === 0) b.cylinder(0, 0.31, 0.26, P.white, [0, 0.43, 0], { sides: 14 });
    else if (v === 1)
      b.add(new THREE.SphereGeometry(0.28, 14, 6, 0, TAU, 0, Math.PI / 2), P.white, [0, 0.3, 0]);
    else {
      b.cylinder(0.29, 0.29, 0.05, P.white, [0, 0.33, 0], { sides: 14 });
      b.box(0.06, 0.12, 0.06, P.dark, [0.12, 0.42, -0.08]);
    }
    b.ball(0.02, c.lit(WHITE, 2.5) as THREE.Material, [0.1, 0.27, 0.27]);
  },
  gardenBubble(c) {
    const { b, P } = c;
    foot(c, 0.52);
    b.cylinder(0.5, 0.52, 0.08, P.dark, [0, 0.04, 0], { sides: 24 });
    b.hoop(0.5, 0.02, P.steel, [0, 0.085, 0]);
    const plants: [number, number, number][] = [
      [0, 0, 0.3],
      [0.2, 0.12, 0.2],
      [-0.2, 0.1, 0.22],
      [0.08, -0.22, 0.18],
      [-0.18, -0.16, 0.14],
    ];
    for (const [x, z, h] of plants.slice(0, c.lite ? 3 : 5)) {
      b.cylinder(0.012, 0.016, h * 0.5, P.dark, [x, 0.08 + h * 0.25, z], { sides: 5 });
      b.cylinder(0, h * 0.4, h * 0.8, c.shared.leaf, [x, 0.08 + h * 0.5 + h * 0.2, z], {
        sides: 6,
      });
    }
    b.ball(0.04, c.lit(WARM, 2.6) as THREE.Material, [0.0, 0.34, 0.0]);
    // A lit mast with a bright cap, so the bubble reads from the belt.
    b.rod(new THREE.Vector3(0, 0.1, 0), new THREE.Vector3(0, 0.72, 0), 0.014, c.lit(P.tint, 1.8));
    blinker(c, [0, 0.76, 0], 0.04, 1.7, 0.2);
    b.add(new THREE.SphereGeometry(0.5, 22, 8, 0, TAU, 0, Math.PI / 2), P.glass, [0, 0.08, 0]);
  },
  ringPad(c) {
    const { b, P } = c;
    foot(c, 0.5);
    b.add(new THREE.TorusGeometry(0.42, 0.07, 8, 28), P.deep, [0, 0.06, 0], {
      turn: [Math.PI / 2, 0, 0],
      size: [1, 1, 0.5],
    });
    b.cylinder(0.36, 0.36, 0.03, P.white, [0, 0.015, 0], { sides: 24 });
    b.hoop(0.35, 0.015, c.lit(P.tint, 1.6), [0, 0.04, 0]);
    b.cylinder(0.1, 0.1, 0.012, c.lit(WARM, 1.4), [0, 0.036, 0], { sides: 14 });
    lampRing(c, c.lite ? 4 : 8, 0.42, 0.1, 0.025);
  },

  // career
  runway(c) {
    const { b, P } = c;
    foot(c, 0.7);
    b.box(1.6, 0.03, 0.3, P.deep, [0, 0.015, 0]);
    const step = c.lite ? 0.4 : 0.2;
    for (let x = -0.6; x <= 0.601; x += step) b.box(0.12, 0.012, 0.025, P.white, [x, 0.036, 0]);
    for (const x of [-0.75, 0.75]) b.box(0.03, 0.012, 0.22, c.lit(P.tint, 1.6), [x, 0.036, 0]);
    const edge: At[] = [];
    const gap = c.lite ? 0.24 : 0.12;
    for (let x = -0.72; x <= 0.7201; x += gap) {
      edge.push([x, 0.045, -0.14], [x, 0.045, 0.14]);
    }
    chase(c, edge, 0.022, c.lit(P.tint, 3), 0.9, 3);
  },
  windsock(c) {
    const { b, P } = c;
    foot(c, 0.1);
    b.cylinder(0.012, 0.014, 0.8, P.steel, [0, 0.4, 0], { sides: 6 });
    b.cylinder(0.08, 0.1, 0.04, P.dark, [0, 0.02, 0], { sides: 10 });
    blinker(c, [0, 0.86, 0], 0.03, 1.7);
    const s = moving(c, [0, 0.72, 0]);
    s.b.add(new THREE.TorusGeometry(0.04, 0.007, 4, 12), P.steel, [0, 0, 0.04]);
    const radii = [0.04, 0.032, 0.024, 0.016];
    radii.forEach((r0, i) => {
      s.b.cylinder(
        radii[i + 1] ?? 0.01,
        r0,
        0.035,
        i % 2 ? P.white : P.paint,
        [0, 0, 0.05 + i * 0.035],
        {
          turn: [Math.PI / 2, 0, 0],
          sides: 8,
        },
      );
    });
    s.done();
    c.anim.push((t) => {
      s.g.rotation.y = Math.sin(t * 0.9) * 0.5 + Math.sin(t * 2.3) * 0.12;
    });
  },
  rocketPad(c) {
    const { b, P } = c;
    foot(c, 0.55);
    b.cylinder(0.55, 0.58, 0.05, P.dark, [0, 0.025, 0], { sides: 24 });
    b.hoop(0.45, 0.015, c.lit(P.tint, 1.6), [0, 0.055, 0]);
    b.cylinder(0.115, 0.12, 0.5, P.white, [0, 0.38, 0], { sides: 12 });
    b.cylinder(0, 0.115, 0.24, P.paint, [0, 0.75, 0], { sides: 12 });
    b.cylinder(0.122, 0.122, 0.06, P.paint, [0, 0.5, 0], { sides: 12 });
    b.ball(0.035, c.lit(WARM, 2.2) as THREE.Material, [0, 0.58, 0.105]);
    b.cylinder(0.05, 0.08, 0.06, P.dark, [0, 0.1, 0], { sides: 8 });
    for (let i = 0; i < 3; i++) {
      const a = (i / 3) * TAU + 0.5;
      const [ca, sa] = [Math.cos(a), Math.sin(a)];
      b.rod(
        new THREE.Vector3(ca * 0.1, 0.18, sa * 0.1),
        new THREE.Vector3(ca * 0.27, 0.05, sa * 0.27),
        0.012,
        P.steel,
      );
      b.box(0.02, 0.16, 0.1, P.paint, [ca * 0.14, 0.24, sa * 0.14], {
        turn: [0, -a + Math.PI / 2, 0],
      });
    }
    b.rod(new THREE.Vector3(0.4, 0.05, 0), new THREE.Vector3(0.4, 0.78, 0), 0.015, P.steel);
    b.rod(new THREE.Vector3(0.4, 0.62, 0), new THREE.Vector3(0.13, 0.62, 0), 0.01, P.steel);
    blinker(c, [0.4, 0.82, 0], 0.035, 1.6);
    blinker(c, [0, 0.9, 0], 0.03, 1.6, 0.8);
  },

  // library
  crystalSpires(c) {
    const { b, P } = c;
    foot(c, 0.62);
    b.cylinder(0.6, 0.64, 0.1, P.dark, [0, 0.05, 0], { sides: 8 });
    b.hoop(0.54, 0.015, c.lit(P.tint, 1.5), [0, 0.105, 0]);
    // x, z, total height above the plinth, radius
    const spires: [number, number, number, number][] = [
      [0, 0, 2.25, 0.13],
      [0.3, 0.1, 1.5, 0.1],
      [-0.28, 0.15, 1.7, 0.1],
      [0.1, -0.32, 1.2, 0.09],
      [-0.2, -0.25, 0.9, 0.08],
      [0.38, -0.2, 0.7, 0.07],
    ];
    const list = spires.slice(0, c.lite ? 4 : 6);
    for (const [x, z, h, r] of list) {
      b.cylinder(r * 0.4, r, h * 0.8, P.glass, [x, 0.1 + h * 0.4, z], { sides: 6 });
      b.cylinder(0, r * 0.4, h * 0.2, P.glass, [x, 0.1 + h * 0.9, z], { sides: 6 });
      b.cylinder(r * 0.12, r * 0.2, h * 0.8, c.lit(P.tint, 1.8), [x, 0.1 + h * 0.4, z], {
        sides: 5,
      });
    }
    // Light pulses climb each spire's core.
    const per = c.lite ? 1 : 2;
    const mesh = new THREE.InstancedMesh(c.shared.ball, c.lit(WHITE, 3.2), list.length * per);
    mesh.frustumCulled = false;
    const o = new THREE.Object3D();
    o.scale.setScalar(0.035 * c.lampSize);
    c.root.add(mesh);
    c.anim.push((t) => {
      let k = 0;
      for (let i = 0; i < list.length; i++) {
        const [x, z, h] = list[i]!;
        for (let p = 0; p < per; p++) {
          const u = (t * (0.22 + i * 0.03) + p / per + i * 0.37) % 1;
          o.position.set(x, 0.14 + u * (h * 0.85), z);
          o.updateMatrix();
          mesh.setMatrixAt(k++, o.matrix);
        }
      }
      mesh.instanceMatrix.needsUpdate = true;
    });
    blinker(c, [0, 0.1 + 2.25 + 0.03, 0], 0.03, 1.9);
  },
  dish(c) {
    dishOnPost(c, 0.3, 0.45, 0.15, 0);
  },
  dishPad(c) {
    const { b, P } = c;
    foot(c, 0.46);
    b.cylinder(0.48, 0.5, 0.06, P.dark, [0, 0.03, 0], { sides: 24 });
    const theta = 0.4;
    const rs = 0.6;
    const cap = new THREE.SphereGeometry(rs, 20, 4, 0, TAU, 0, theta);
    cap.rotateX(Math.PI);
    cap.translate(0, rs + 0.06, 0);
    b.add(cap, c.shared.dish);
    b.ball(0.025, c.lit(P.tint, 3) as THREE.Material, [0, 0.075, 0]);
    lampRing(c, c.lite ? 4 : 6, 0.43, 0.075, 0.028);
  },
};

// ---------------------------------------------------------------- placement

/**
 * Seat a model on the flank: the base plane lies on the rock under its footprint. The normal
 * comes from the rock's reach a footprint's width to each side and above and below the spot;
 * the plane is then moved along it to the average of eight samples round the rim, so the rim
 * meets the rock (the footing hides what's left).
 */
function seatOnFlank(
  ground: Ground,
  az: number,
  size: number,
  pos: THREE.Vector3,
  quat: THREE.Quaternion,
): void {
  const reachAt = (a: number, y: number) => ground.radius(a + BIN_NUDGE, y);
  const at = (a: number, y: number, out: THREE.Vector3) => {
    const r = reachAt(a, y);
    return out.set(Math.cos(a) * r, y, Math.sin(a) * r);
  };
  const r0 = reachAt(az, SIDE_Y);
  if (r0 <= 0) {
    pos.set(Math.cos(az) * 5, SIDE_Y, Math.sin(az) * 5);
    return;
  }
  const rho = size * 0.8;
  const da = rho / r0;
  const [c, s] = [Math.cos(az), Math.sin(az)];
  const along = at(az + da, SIDE_Y, new THREE.Vector3()).sub(
    at(az - da, SIDE_Y, new THREE.Vector3()),
  );
  const across = at(az, SIDE_Y + rho, new THREE.Vector3()).sub(
    at(az, SIDE_Y - rho, new THREE.Vector3()),
  );
  const n = along.cross(across);
  if (n.lengthSq() < 1e-9) n.set(c, 0, s);
  else if (n.x * c + n.z * s < 0) n.negate();
  n.normalize();
  // Refine: a least-squares plane h = a*x + b*y + d through samples over the footprint, in the
  // frame (u along the flank, v = n x u, n), so the plane follows the rock's average slope.
  const centre = at(az, SIDE_Y, new THREE.Vector3());
  const u = new THREE.Vector3(-s, 0, c);
  const v = new THREE.Vector3().crossVectors(n, u).normalize();
  u.crossVectors(v, n).normalize();
  const p = new THREE.Vector3();
  let [sxx, sxy, sx, syy, sy, sn, sxh, syh, sh] = [0, 0, 0, 0, 0, 0, 0, 0, 0];
  const add = (da2: number, dy2: number) => {
    at(az + da2 / r0, SIDE_Y + dy2, p).sub(centre);
    const [x, y, h] = [p.dot(u), p.dot(v), p.dot(n)];
    sxx += x * x;
    sxy += x * y;
    sx += x;
    syy += y * y;
    sy += y;
    sn += 1;
    sxh += x * h;
    syh += y * h;
    sh += h;
  };
  add(0, 0);
  for (let k = 0; k < 8; k++) {
    const phi = (k / 8) * Math.PI * 2;
    add(Math.cos(phi) * rho, Math.sin(phi) * rho);
    add(Math.cos(phi) * rho * 0.5, Math.sin(phi) * rho * 0.5);
  }
  // Solve [sxx sxy sx; sxy syy sy; sx sy sn] [a b d] = [sxh syh sh] (Cramer's rule).
  const det3 = (m: number[]) =>
    m[0]! * (m[4]! * m[8]! - m[5]! * m[7]!) -
    m[1]! * (m[3]! * m[8]! - m[5]! * m[6]!) +
    m[2]! * (m[3]! * m[7]! - m[4]! * m[6]!);
  const A = [sxx, sxy, sx, sxy, syy, sy, sx, sy, sn];
  const D = det3(A);
  let [fa, fb, fd] = [0, 0, 0];
  if (Math.abs(D) > 1e-9) {
    const col = (i: number) => {
      const m = A.slice();
      m[i] = sxh;
      m[i + 3] = syh;
      m[i + 6] = sh;
      return det3(m) / D;
    };
    [fa, fb, fd] = [col(0), col(1), col(2)];
  }
  const n2 = n.clone().addScaledVector(u, -fa).addScaledVector(v, -fb).normalize();
  pos.copy(centre).addScaledVector(n, fd - 0.02);
  n.copy(n2);
  quat.setFromUnitVectors(UP, n);
}

/**
 * Where a spot's model stands, in deck coordinates: its base centre in `pos`, its turn in
 * `quat`. Shared with the traffic paths, which fly rockets to and from the pads.
 */
export function placeSpot(
  ground: Ground,
  spot: FeatureSpot,
  pos: THREE.Vector3,
  quat: THREE.Quaternion,
): void {
  const az = rad(spot.angleDeg);
  if (spot.onSide) {
    seatOnFlank(ground, az, spot.size, pos, quat);
  } else {
    const x = Math.cos(az) * spot.radialOffset;
    const z = Math.sin(az) * spot.radialOffset;
    pos.set(x, ground.top(x, z) - 0.03, z);
    quat.setFromAxisAngle(UP, spot.yaw);
  }
}

/**
 * Size a finished model to its spot: down if it would pass the footprint or height cap, up
 * (to LOOK's `fill`) if there is headroom, so it fills its footprint. It samples 12 poses of
 * the animations, which is enough only because they are smooth and periodic (sine sweeps and
 * short looping runs), so a pose between samples cannot go meaningfully past the extremes.
 */
function fit(model: THREE.Group, anim: Anim[], spot: FeatureSpot): number {
  const p = new THREE.Vector3();
  const m = new THREE.Matrix4();
  let radius = 0;
  let top = 0;
  for (let step = 0; step < 12; step++) {
    for (const a of anim) a(step * 0.83);
    model.updateMatrixWorld(true);
    model.traverse((o) => {
      if (!(o instanceof THREE.Mesh)) return;
      const pos = o.geometry.attributes.position as THREE.BufferAttribute;
      const n = o instanceof THREE.InstancedMesh ? o.count : 1;
      for (let k = 0; k < n; k++) {
        if (o instanceof THREE.InstancedMesh) {
          o.getMatrixAt(k, m);
          m.premultiply(o.matrixWorld);
        } else m.copy(o.matrixWorld);
        for (let i = 0; i < pos.count; i++) {
          p.fromBufferAttribute(pos, i).applyMatrix4(m);
          radius = Math.max(radius, Math.hypot(p.x, p.z));
          top = Math.max(top, p.y);
        }
      }
    });
  }
  for (const a of anim) a(0);
  const room = Math.min(spot.size / (radius || 1), spot.height / (top || 1));
  const k = Math.min(LOOK.asteroids.features.fill, room) * (room < 1 ? 0.995 : 0.999);
  model.scale.setScalar(k);
  return k;
}

export type SurfaceFeatures = {
  /** In deck coordinates (y = 0 is the deck's top): one group per spot, features then the pad. */
  group: THREE.Group;
  update(t: number, motion?: number): void;
};

/** The features and pad for one asteroid. Mount it at the deck's top inside the rock's `grown` group. */
export function createSurfaceFeatures(id: BuildingId, kit: Kit, ground: Ground): SurfaceFeatures {
  const group = new THREE.Group();
  const cfg = LOOK.asteroids.features;
  if (!cfg.enabled) return { group, update() {} };
  const tint = ASTEROIDS.find((a) => a.id === id)?.tint ?? "#41c9d6";
  const layout = featureLayout(id);
  const P = palette(tint, kit);
  const shared = sharedFor(kit, tint);
  const lite = qualityPreset(LOOK.quality.level).particleScale < 1;
  const lights = cfg.lights * LOOK.growth.pieceGlow;
  const lit = (hex: THREE.ColorRepresentation, k: number) => kit.glow(hex, k * lights * cfg.glow);
  const anims: Anim[] = [];
  const seen = new Map<string, number>();

  for (const spot of [...layout.features, layout.pad]) {
    const make = MODELS[spot.kind];
    if (!make) throw new Error(`No model for surface feature "${spot.kind}".`);
    const variant = seen.get(spot.kind) ?? 0;
    seen.set(spot.kind, variant + 1);
    const model = new THREE.Group();
    const b = builder(kit);
    const anim: Anim[] = [];
    make({
      kit,
      P,
      b,
      root: model,
      lite,
      side: spot.onSide,
      anim,
      lit,
      variant,
      shared,
      lampSize: cfg.lampSize,
    });
    b.into(model);
    fit(model, anim, spot);

    const placed = new THREE.Group();
    placed.name = spot.kind;
    placeSpot(ground, spot, placed.position, placed.quaternion);
    placed.add(model);
    group.add(placed);
    anims.push(...anim);
  }
  return {
    group,
    update(t, motion = 1) {
      const tt = t * cfg.motion * motion;
      for (let i = 0; i < anims.length; i++) anims[i]!(tt);
    },
  };
}
