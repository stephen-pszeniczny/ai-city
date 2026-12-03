// The launch pads built into the asteroids. A rim spot gets a raised platform (legs, a deck, a
// rim of lights and a gantry tower); a flank spot gets a recessed launch bay (a dark inset
// cavity with lit inner walls, a rim collar, a cradle, a hub and a gantry). Each asteroid's pad
// is styled after its rocket: its tint and its own detail. One kit and one palette per tint.
//
// `padGeometry` is the pad's solid shape as plain numbers (no meshes), in the spot's own frame:
// origin at its base plane, +y along the pad's up, +z outward. The traffic paths test a rocket
// (a cylinder of its reach radius) against it, and padPoints puts the rocket's resting point
// at `top`. The builders draw exactly that geometry at scale 1 (no fitting), so the numbers hold.
import * as THREE from "three";

import { builder, palette, type Builder, type Palette } from "../growth/parts.ts";
import { LOOK } from "../look.ts";
import type { Kit } from "../materials.ts";
import type { FeatureSpot } from "../surfaceLayout.ts";

type Anim = (t: number) => void;
type At = [number, number, number];

export type Tower = { x: number; z: number; r: number; h: number };
export type PadGeometry = {
  kind: "platform" | "bay";
  /** Where a standing rocket's tail rests, above the base plane along the pad's up. */
  top: number;
  /** Radius of the standing surface (deck or cradle). */
  radius: number;
  /** Gantry towers (vertical, from the base plane up). */
  towers: Tower[];
  /** Bay: inner wall radius and the wall's height above the base plane. A rocket inside the wall's height stays inside its radius. */
  wall: { r: number; top: number } | null;
};

type Style = {
  deck: number;
  top: number;
  /** Which rocket the pad is styled after (its reach sets the tower's distance). */
  rocket: keyof typeof LOOK.traffic.paths.rocketRadius;
  /** Bearing of the tower round the pad, radians from local +x toward +z (outward). */
  tower: number;
};

const TOWER_R = 0.05;
const TOWER_H = 1.5;
/** A rocket's reach plus this is how far a tower stands from the pad's axis. */
const TOWER_GAP = 0.12;

/** Platform pads, by the layout's spot kind. */
const PLATFORMS: Record<string, Style> = {
  roundPad: { deck: 0.85, top: 0.4, rocket: "jobs", tower: 1.1 },
  hexPad: { deck: 0.78, top: 0.42, rocket: "gym", tower: 2.0 },
  crossPad: { deck: 1.3, top: 0.38, rocket: "projects", tower: 1.4 },
  ringPad: { deck: 0.88, top: 0.4, rocket: "relationships", tower: 0.8 },
  rocketPad: { deck: 0.8, top: 0.44, rocket: "career", tower: 1.9 },
  dishPad: { deck: 0.92, top: 0.4, rocket: "library", tower: 1.2 },
  mailPad: { deck: 0.88, top: 0.4, rocket: "mail", tower: 1.7 },
};
/** The recessed bay of the Post Office's flank pads (rockets of any style use it). */
const BAY = { wall: 0.93, collar: 1.08, wallTop: 0.52, cradle: 0.12, floor: 0.06, tower: 1.02 };
const BAY_KIND = "pad";

export const isPadKind = (kind: string): boolean => kind === BAY_KIND || kind in PLATFORMS;

/** The pad's solid shape in the spot's frame. */
export function padGeometry(spot: FeatureSpot): PadGeometry {
  if (spot.onSide || spot.kind === BAY_KIND) {
    return {
      kind: "bay",
      top: BAY.cradle,
      radius: 0.6,
      // The gantry stands on the collar, on the side away from the hub.
      towers: [{ x: BAY.tower, z: 0, r: TOWER_R, h: 1.6 }],
      wall: { r: BAY.wall, top: BAY.wallTop },
    };
  }
  const s = PLATFORMS[spot.kind];
  if (!s) throw new Error(`"${spot.kind}" is not a pad.`);
  const d = LOOK.traffic.paths.rocketRadius[s.rocket] + TOWER_GAP;
  return {
    kind: "platform",
    top: s.top,
    radius: s.deck,
    towers: [{ x: Math.cos(s.tower) * d, z: Math.sin(s.tower) * d, r: TOWER_R, h: TOWER_H }],
    wall: null,
  };
}

/** Footprint radius a pad needs (deck or collar, and its tower), for the layout's `size`. */
export function padFootprint(kind: string, onSide = false): number {
  if (onSide || kind === BAY_KIND) return BAY.collar + 0.2;
  const s = PLATFORMS[kind]!;
  const d = LOOK.traffic.paths.rocketRadius[s.rocket] + TOWER_GAP;
  return Math.ceil(Math.max(s.deck + 0.12, d + TOWER_R * 2.4 + 0.01) * 20) / 20;
}

// ---------------------------------------------------------------- the rocket against the pad

const cos = Math.cos;
/**
 * True when a rocket of radius `reach` whose axis passes through `axis` (points in the spot's
 * frame, in the same units) hits the pad: sinks below the standing surface, passes through a
 * tower, or touches a bay's wall. `tol` lets the legs just touch the surface.
 */
export function rocketHitsPad(
  g: PadGeometry,
  axis: readonly { x: number; y: number; z: number }[],
  reach: number,
  tilt = 0,
  tol = 0.04,
): string | null {
  const lowest = Math.sin(Math.min(tilt, 1.2)) * reach;
  // The rocket is widest at its tail (fins, legs); the body above it is about half as wide.
  for (let k = 0; k < axis.length; k++) {
    const q = axis[k]!;
    const hit = hitAt(g, q, k < 2 ? reach : reach * BODY_SHARE, lowest, tol);
    if (hit) return hit;
  }
  return null;
}

/** The body's width above the tail, as a share of the reach. */
const BODY_SHARE = 0.55;

function hitAt(
  g: PadGeometry,
  q: { x: number; y: number; z: number },
  reach: number,
  lowest: number,
  tol: number,
): string | null {
  const lateral = Math.hypot(q.x, q.z);
  if (g.kind === "platform") {
    if (lateral < g.radius + 0.05 && q.y - lowest < g.top - tol) return "deck";
  } else if (g.wall) {
    // Below the wall's top the rocket is inside the cavity and must clear its wall.
    if (q.y - lowest < g.wall.top && lateral + reach > g.wall.r) return "wall";
    if (lateral < g.wall.r + 0.3 && q.y - lowest < g.top - tol) return "floor";
  }
  for (const t of g.towers) {
    const d = Math.hypot(q.x - t.x, q.z - t.z);
    if (d < t.r + reach && q.y - lowest < t.h) return "tower";
  }
  return null;
}

// ---------------------------------------------------------------- drawing

export type PadOptions = { tint?: string; anim?: Anim[]; lite?: boolean };

/** Reverse a geometry's faces, so an open cylinder shows its inside. */
function inside(g: THREE.BufferGeometry): THREE.BufferGeometry {
  const i = g.index!;
  for (let k = 0; k < i.count; k += 3) {
    const [a, c] = [i.getX(k + 1), i.getX(k + 2)];
    i.setX(k + 1, c);
    i.setX(k + 2, a);
  }
  const n = g.attributes.normal as THREE.BufferAttribute;
  for (let k = 0; k < n.count; k++) n.setXYZ(k, -n.getX(k), -n.getY(k), -n.getZ(k));
  return g;
}

type Ctx = {
  b: Builder;
  P: Palette;
  root: THREE.Group;
  anim: Anim[];
  lite: boolean;
  parts: string[];
};
const part = (c: Ctx, name: string) => void c.parts.push(name);
const ring = (
  n: number,
  r: number,
  y: number,
  each: (x: number, y: number, z: number, a: number) => void,
) => {
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2;
    each(cos(a) * r, y, Math.sin(a) * r, a);
  }
};

/** A lamp that swells and shrinks (the tower's beacon). */
function beacon(c: Ctx, kit: Kit, at: At, r: number, period: number) {
  const m = new THREE.Mesh(kit.keep(new THREE.SphereGeometry(1, 8, 6)), c.P.white_lamp);
  m.scale.setScalar(r);
  m.position.set(...at);
  c.root.add(m);
  c.anim.push((t) => m.scale.setScalar((t % period) / period < 0.5 ? r : r * 0.4));
}

/** A gantry tower with a swing arm folded back (it never reaches the rocket). */
function gantry(c: Ctx, kit: Kit, t: Tower, base = 0) {
  const { b, P } = c;
  b.cylinder(t.r * 2, t.r * 2.2, 0.16, P.dark, [t.x, base + 0.02, t.z], { sides: 10 });
  b.lattice(new THREE.Vector3(t.x, base, t.z), t.h - base, t.r * 3.2, t.r * 2.2, P.steel, 4);
  const arm = new THREE.Vector3(t.x, base + t.h * 0.7, t.z);
  const inner = new THREE.Vector3(t.x * 0.72, arm.y, t.z * 0.72);
  b.rod(arm, inner, t.r * 0.45, P.steel);
  b.box(0.1, 0.1, 0.1, P.paint, inner);
  b.ball(t.r * 0.9, P.lamp, [t.x, base + t.h + 0.03, t.z]);
  beacon(c, kit, [t.x, base + t.h + 0.12, t.z], 0.05, 1.6);
  part(c, "gantry");
}

/** The legs of a platform: splayed struts from the deck's underside, a foot at each end. */
function legs(c: Ctx, deck: number, top: number, n: number) {
  const { b, P } = c;
  ring(n, deck * 0.62, top - 0.08, (x, y, z, a) => {
    const foot = new THREE.Vector3(Math.cos(a) * deck * 0.8, -0.34, Math.sin(a) * deck * 0.8);
    b.rod(new THREE.Vector3(x, y, z), foot, 0.055, P.steel, { sides: 8 });
    b.cylinder(0.11, 0.14, 0.1, P.dark, [foot.x, foot.y + 0.04, foot.z], { sides: 8 });
  });
  // A short central pylon under the deck.
  b.cylinder(deck * 0.28, deck * 0.4, top - 0.1 + 0.34, P.dark, [0, (top - 0.1 - 0.34) / 2, 0], {
    sides: 14,
  });
  part(c, "legs");
}

/** The deck slab of a platform and its lit rim; `sides` makes it a hexagon, say. */
function deckSlab(c: Ctx, style: Style, sides = 28) {
  const { b, P } = c;
  const [r, top] = [style.deck, style.top];
  b.cylinder(r, r * 1.03, 0.1, P.dark, [0, top - 0.05, 0], { sides });
  b.cylinder(r * 0.97, r * 0.97, 0.012, P.steel, [0, top + 0.004, 0], { sides });
  b.add(new THREE.TorusGeometry(r * 1.01, 0.03, 4, sides), P.lit, [0, top - 0.01, 0], {
    turn: [Math.PI / 2, 0, 0],
  });
  part(c, "deck");
}

/** A ring of lamps round the deck rim. */
function rimLamps(c: Ctx, r: number, top: number, n: number) {
  ring(n, r, top + 0.03, (x, y, z) => c.b.ball(0.035, c.P.lamp, [x, y, z]));
  part(c, "lights");
}

const STYLES: Record<string, (c: Ctx, kit: Kit, s: Style) => void> = {
  // Opportunity Office: concentric target rings and a white centre disc.
  roundPad(c, _kit, s) {
    const { b, P } = c;
    b.add(new THREE.TorusGeometry(s.deck * 0.7, 0.02, 4, 28), P.lit, [0, s.top + 0.02, 0], {
      turn: [Math.PI / 2, 0, 0],
    });
    b.add(new THREE.TorusGeometry(s.deck * 0.4, 0.02, 4, 24), P.lit, [0, s.top + 0.02, 0], {
      turn: [Math.PI / 2, 0, 0],
    });
    b.cylinder(s.deck * 0.16, s.deck * 0.16, 0.012, P.white, [0, s.top + 0.02, 0], { sides: 20 });
    // A scanner post on the deck's edge.
    b.rod(
      new THREE.Vector3(-s.deck * 0.82, s.top, 0),
      new THREE.Vector3(-s.deck * 0.82, s.top + 0.5, 0),
      0.025,
      P.steel,
    );
    b.ball(0.05, P.lamp, [-s.deck * 0.82, s.top + 0.54, 0]);
    part(c, "target-rings");
    part(c, "scanner");
  },
  // Training Bay: a hexagonal deck striped for sprints, a pennant mast.
  hexPad(c, _kit, s) {
    const { b, P } = c;
    for (const z of [-0.3, 0, 0.3]) b.box(s.deck * 1.1, 0.012, 0.05, P.lit, [0, s.top + 0.02, z]);
    b.cylinder(0.18, 0.18, 0.012, P.white, [0, s.top + 0.02, 0], { sides: 6 });
    b.rod(
      new THREE.Vector3(-s.deck * 0.7, s.top, -s.deck * 0.4),
      new THREE.Vector3(-s.deck * 0.7, s.top + 0.9, -s.deck * 0.4),
      0.02,
      P.steel,
    );
    b.box(0.34, 0.16, 0.012, P.paint, [-s.deck * 0.7 + 0.18, s.top + 0.82, -s.deck * 0.4]);
    part(c, "sprint-stripes");
    part(c, "pennant");
  },
  // Shipyard: a cross of lit arms with hazard corners and a wide lifting frame.
  crossPad(c, _kit, s) {
    const { b, P } = c;
    b.box(s.deck * 1.7, 0.014, 0.2, P.lit, [0, s.top + 0.02, 0]);
    b.box(0.2, 0.014, s.deck * 1.7, P.lit, [0, s.top + 0.02, 0]);
    ring(4, s.deck * 0.78, s.top + 0.04, (x, y, z, a) => {
      b.box(0.3, 0.05, 0.3, P.paint, [x, y, z], { turn: [0, -a + Math.PI / 4, 0] });
    });
    b.cylinder(0.3, 0.34, 0.05, P.steel, [0, s.top + 0.03, 0], { sides: 8 });
    part(c, "cross-arms");
    part(c, "hazard-corners");
  },
  // Crew Quarters: a double ring, a ring of lamps and a small beacon dome.
  ringPad(c, _kit, s) {
    const { b, P } = c;
    for (const f of [0.74, 0.5]) {
      b.add(new THREE.TorusGeometry(s.deck * f, 0.022, 4, 30), P.lit, [0, s.top + 0.02, 0], {
        turn: [Math.PI / 2, 0, 0],
      });
    }
    ring(8, s.deck * 0.62, s.top + 0.03, (x, y, z) => b.ball(0.03, P.white_lamp, [x, y, z]));
    b.add(new THREE.SphereGeometry(0.16, 12, 6, 0, Math.PI * 2, 0, Math.PI / 2), P.glass, [
      -s.deck * 0.78,
      s.top,
      0.2,
    ]);
    part(c, "double-ring");
    part(c, "dome");
  },
  // Flight School: striped runway deck, a radar mast that turns and a windsock.
  rocketPad(c, _kit, s) {
    const { b, P } = c;
    for (const z of [-0.5, -0.25, 0, 0.25, 0.5])
      b.box(0.04, 0.012, 0.14, P.white, [z * 1.1, s.top + 0.02, 0]);
    b.hoop(s.deck * 0.72, 0.016, P.lit, [0, s.top + 0.025, 0]);
    b.rod(
      new THREE.Vector3(s.deck * 0.7, s.top, -0.55),
      new THREE.Vector3(s.deck * 0.7, s.top + 0.7, -0.55),
      0.025,
      P.steel,
    );
    part(c, "runway-stripes");
    part(c, "windsock");
  },
  // Data Core: a dish on the deck, ring lamps.
  dishPad(c, kit, s) {
    const { b, P } = c;
    const theta = 0.5;
    const rs = 0.34 / Math.sin(theta);
    const cap = new THREE.SphereGeometry(rs, 18, 4, 0, Math.PI * 2, 0, theta);
    cap.rotateX(Math.PI);
    cap.translate(0, rs, 0);
    b.add(cap, P.white, [-s.deck * 0.5, s.top + 0.28, -0.2], { turn: [-0.5, 0.4, 0] });
    b.cylinder(0.05, 0.08, 0.3, P.steel, [-s.deck * 0.5, s.top + 0.14, -0.2], { sides: 8 });
    b.hoop(s.deck * 0.6, 0.016, P.lit, [0, s.top + 0.025, 0]);
    void kit;
    part(c, "dish");
  },
  // Post Office: sorting bins and a short conveyor on the deck.
  mailPad(c, _kit, s) {
    const { b, P } = c;
    for (const [x, z] of [
      [-0.68, -0.15],
      [-0.68, 0.15],
    ] as const)
      b.box(0.22, 0.2, 0.24, P.paint, [x, s.top + 0.1, z]);
    b.box(0.5, 0.04, 0.12, P.steel, [-0.55, s.top + 0.03, 0.45]);
    b.hoop(s.deck * 0.64, 0.016, P.lit, [0, s.top + 0.025, 0]);
    part(c, "bins");
    part(c, "conveyor");
  },
};

function platform(c: Ctx, kit: Kit, spot: FeatureSpot) {
  const s = PLATFORMS[spot.kind]!;
  const g = padGeometry(spot);
  legs(c, s.deck, s.top, c.lite ? 3 : 5);
  deckSlab(c, s, spot.kind === "hexPad" ? 6 : 28);
  rimLamps(c, s.deck * 0.94, s.top, c.lite ? 6 : 12);
  STYLES[spot.kind]!(c, kit, s);
  gantry(c, kit, g.towers[0]!);
}

/** The Post Office's flank bay: a cavity in the rock with a lit collar, cradle, hub and gantry. */
function bay(c: Ctx, kit: Kit, spot: FeatureSpot) {
  const { b, P } = c;
  const g = padGeometry(spot);
  // Floor: a thick dark plate sunk into the rock, so no bump shows through it.
  b.cylinder(BAY.wall + 0.05, BAY.wall + 0.15, 0.4, P.dark, [0, BAY.floor - 0.2, 0], { sides: 28 });
  part(c, "cavity");
  // Inner walls, lit in panels, and the outer collar housing.
  b.add(inside(new THREE.CylinderGeometry(BAY.wall, BAY.wall, BAY.wallTop, 28, 1, true)), P.deep, [
    0,
    BAY.wallTop / 2,
    0,
  ]);
  ring(c.lite ? 8 : 14, BAY.wall - 0.02, BAY.wallTop * 0.5, (x, y, z) => {
    b.box(0.06, BAY.wallTop * 0.7, 0.03, P.lit, [x, y, z], {
      turn: [0, -Math.atan2(z, x) + Math.PI / 2, 0],
    });
  });
  part(c, "lit-walls");
  b.cylinder(BAY.collar, BAY.collar + 0.06, BAY.wallTop, P.steel, [0, BAY.wallTop / 2 - 0.02, 0], {
    sides: 28,
  });
  b.add(
    new THREE.TorusGeometry((BAY.wall + BAY.collar) / 2, 0.07, 5, 32),
    P.lit,
    [0, BAY.wallTop + 0.02, 0],
    { turn: [Math.PI / 2, 0, 0] },
  );
  // The inside of the collar's top: a flat lip joining wall and rim.
  b.add(new THREE.RingGeometry(BAY.wall, BAY.collar, 28), P.dark, [0, BAY.wallTop - 0.01, 0], {
    turn: [-Math.PI / 2, 0, 0],
  });
  part(c, "collar");
  // Cradle: a round seat with four clamps.
  b.cylinder(0.6, 0.66, BAY.cradle - BAY.floor, P.steel, [0, (BAY.cradle + BAY.floor) / 2, 0], {
    sides: 18,
  });
  b.hoop(0.5, 0.02, P.lit, [0, BAY.cradle + 0.01, 0]);
  ring(4, 0.56, BAY.cradle + 0.12, (x, y, z, a) => {
    b.box(0.08, 0.24, 0.1, P.paint, [x, y, z], { turn: [0, -a, 0] });
  });
  part(c, "cradle");
  // Mouth lamps.
  ring(c.lite ? 8 : 16, BAY.collar - 0.1, BAY.wallTop + 0.1, (x, y, z) =>
    b.ball(0.035, P.lamp, [x, y, z]),
  );
  part(c, "lights");
  // Hub: a control block against the collar, on the far side from the gantry.
  const hubX = -(BAY.collar - 0.02);
  b.box(0.4, 0.85, 0.5, P.steel, [hubX, 0.42, 0]);
  b.box(0.42, 0.18, 0.36, P.lit, [hubX, 0.55, 0]);
  b.cylinder(0.12, 0.12, 0.1, P.dark, [hubX, 0.9, 0], { sides: 8 });
  b.rod(new THREE.Vector3(hubX, 0.9, 0), new THREE.Vector3(hubX, 1.35, 0), 0.015, P.steel);
  b.ball(0.04, P.lamp, [hubX, 1.38, 0]);
  part(c, "hub");
  gantry(c, kit, g.towers[0]!);
}

/**
 * The pad for a spot: a raised platform on the rim, a recessed bay on the flank. Built at
 * scale 1 in the spot's frame (base plane at y = 0, pad's up along +y, outward along +z).
 */
export function buildLaunchPad(spot: FeatureSpot, kit: Kit, opts: PadOptions = {}): THREE.Group {
  const root = new THREE.Group();
  root.name = spot.onSide ? "bay" : "platform";
  const c: Ctx = {
    b: builder(kit),
    P: palette(opts.tint ?? "#41c9d6", kit),
    root,
    anim: opts.anim ?? [],
    lite: opts.lite ?? false,
    parts: [],
  };
  if (spot.onSide || spot.kind === BAY_KIND) bay(c, kit, spot);
  else platform(c, kit, spot);
  c.b.into(root);
  root.userData.parts = c.parts;
  return root;
}
