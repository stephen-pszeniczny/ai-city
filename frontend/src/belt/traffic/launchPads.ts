// The launch pads built into the asteroids. A rim spot gets a raised platform (legs, a deck, a
// rim of lights and a gantry tower); a flank spot gets a launch hangar: a level half-circle deck
// jutting from the rock with a rectangle running back into a lit hangar cut into it, held by
// angled struts below and chains above, its cradle leaning the rocket outward. Each platform is
// styled after its asteroid's rocket: its tint and its own detail.
//
// `padGeometry` is the pad's solid shape as plain numbers (no meshes), in the spot's own frame:
// origin at its base plane (a platform: the rock under it; a hangar: the middle of the deck's
// straight edge at the mouth, y = 0 on the deck top, +z outward, the frame turned about the
// vertical only so the deck is level), +y along the pad's up. The traffic paths test a rocket
// (its real outline) against it, and padPoints puts the rocket's resting point and heading
// (the cradle's axis) there. The builders draw exactly that geometry at scale 1 (no fitting).
import * as THREE from "three";

import { builder, palette, type Builder, type Palette } from "../growth/parts.ts";
import type { Ground } from "../growth/ground.ts";
import { LOOK } from "../look.ts";
import { erectorOf } from "./erectorState.ts";
import type { Kit } from "../materials.ts";
import type { AsteroidId, FeatureSpot } from "../surfaceLayout.ts";

type Anim = (t: number) => void;
type At = [number, number, number];

export type Tower = { x: number; z: number; r: number; h: number };
/** A strut or chain: from `a` on the deck to `b` in the rock, radius `r` (all in the pad's frame). */
export type Support = { kind: "strut" | "chain"; a: At; b: At; r: number };
export type PadGeometry = {
  kind: "platform" | "hangar";
  /** Where a standing rocket's tail rests (platform: above the base plane; hangar: the cradle seat), in the pad's frame. */
  rest: At;
  /** The unit direction a standing rocket points and takes off along (platform: straight up; hangar: the cradle's lean). */
  axis: At;
  /** Height of `rest` above the base plane. */
  top: number;
  /** Radius of the standing surface (deck or cradle). */
  radius: number;
  /** Gantry towers (vertical, from the base plane up). */
  towers: Tower[];
  /** Hangar: the struts and chains that hold the deck (they need the rock, see `hangarSeat`). */
  supports: Support[];
  /** Hangar: the deck's half circle radius, how far the rectangle runs back, the opening's height. */
  hangar: { deckR: number; depth: number; mouthH: number } | null;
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
  roundPad: { deck: 0.85, top: 0.3, rocket: "jobs", tower: 1.1 },
  hexPad: { deck: 0.78, top: 0.42, rocket: "gym", tower: 2.0 },
  crossPad: { deck: 1.05, top: 0.12, rocket: "projects", tower: 1.4 },
  ringPad: { deck: 0.88, top: 0.4, rocket: "relationships", tower: 0.8 },
  rocketPad: { deck: 0.8, top: 0.44, rocket: "career", tower: 1.9 },
  dishPad: { deck: 0.92, top: 0.4, rocket: "library", tower: 1.2 },
  mailPad: { deck: 0.88, top: 0.4, rocket: "mail", tower: 1.7 },
};
const H = LOOK.traffic.hangar;
/** A hangar's solid dimensions (deck units): the Post Office's own, or the smaller visitor bay's. */
export type HangarSize = {
  deckR: number;
  deckThick: number;
  depth: number;
  mouthH: number;
  frame: number;
  cradleZ: number;
  cradleH: number;
  cradleR: number;
  lean: number;
  anchorSink: number;
  strutDrop: number;
  chainRise: number;
  chainOut: number;
  roomMin: number;
  /** The second strut under each side of the deck: how far back along it stands and how far in from the rim (default 0.55 each). */
  strutZ2?: number;
  strutIn2?: number;
};
export const BAY_SIZE: HangarSize = LOOK.traffic.visitorBay.size;
const BAY_KIND = "pad";
/** Every visitor bay's erector arm (styled per asteroid, see `erector`): a post beside the launch spot with a boom hinged at the spot's depth. Deck units; the boom swings up to ERECTOR_MAX radians. */
const ERECTOR_X = 0.62;
const ERECTOR_Y = 0.45;
const ERECTOR_LEN = 0.95;
const ERECTOR_MAX = 1.31;
const BAY_HINGE_Z = BAY_SIZE.cradleZ;
/** The layout's kind for a visitor bay (an asteroid's own, on its flank, empty until a visitor lands). */
const BAY_SPOT = "visitorBay";
/** The size a hangar spot is built to. */
export const hangarSizeOf = (kind: string): HangarSize => (kind === BAY_SPOT ? BAY_SIZE : H);
/** Is this spot's kind a hangar built into the flank (the Post Office's, or a visitor bay)? */
export const isHangarKind = (kind: string): boolean => kind === BAY_KIND || kind === BAY_SPOT;
/** The hangar's gantry tower: beside the deck's rim, clear of the rocket and the chains. */
const HANGAR_TOWER: Tower = { x: -(H.deckR - 0.22), z: 0.7, r: TOWER_R, h: 1.6 };

export const isPadKind = (kind: string): boolean => isHangarKind(kind) || kind in PLATFORMS;

const lean = (S: HangarSize): At => [0, Math.cos(S.lean), Math.sin(S.lean)];

/** The pad's solid shape in the spot's frame. A hangar's supports are added by `withSupports`. */
export function padGeometry(spot: FeatureSpot): PadGeometry {
  if (spot.onSide || isHangarKind(spot.kind)) {
    const S = hangarSizeOf(spot.kind);
    const axis = lean(S);
    return {
      kind: "hangar",
      rest: [0, S.cradleH + 0.03 * axis[1], S.cradleZ + 0.03 * axis[2]],
      axis,
      top: S.cradleH,
      radius: S.cradleR,
      // A visitor bay has no tower: its parts stay clear of the rocket's corridor.
      towers: spot.kind === BAY_SPOT ? [] : [HANGAR_TOWER],
      supports: [],
      hangar: { deckR: S.deckR, depth: S.depth, mouthH: S.mouthH },
    };
  }
  const s = PLATFORMS[spot.kind];
  if (!s) throw new Error(`"${spot.kind}" is not a pad.`);
  const d = LOOK.traffic.paths.rocketRadius[s.rocket] + TOWER_GAP;
  return {
    kind: "platform",
    rest: [0, s.top, 0],
    axis: [0, 1, 0],
    top: s.top,
    radius: s.deck,
    towers: [{ x: Math.cos(s.tower) * d, z: Math.sin(s.tower) * d, r: TOWER_R, h: TOWER_H }],
    supports: [],
    hangar: null,
  };
}

/** The same geometry with the hangar's supports (from `hangarSeat`) filled in. */
export function withSupports(g: PadGeometry, supports: Support[]): PadGeometry {
  return { ...g, supports };
}

/** Footprint radius a pad needs (deck or hangar, and its tower), for the layout's `size`. */
export function padFootprint(kind: string, onSide = false): number {
  if (kind === BAY_SPOT) return 2.3;
  if (onSide || kind === BAY_KIND) return 2.6;
  const s = PLATFORMS[kind]!;
  const d = LOOK.traffic.paths.rocketRadius[s.rocket] + TOWER_GAP;
  return Math.ceil(Math.max(s.deck + 0.12, d + TOWER_R * 2.4 + 0.01) * 20) / 20;
}

// ---------------------------------------------------------------- seating a hangar on the flank

/** rockGround reads reach in 5 degree bins; seatOnFlank (surfaceFeatures.ts) nudges by this much, so do we. */
const NUDGE = (0.5 * Math.PI) / 180;

/** What the rock decides about a hangar: how deep the portal frame runs back, and its supports. */
export type HangarSeat = {
  /** How deep the dark portal runs: the room's lit walls start beyond it, where the rock is deep enough. */
  back: number;
  /** How far the deck and room run back: beyond the portal, and at least `LOOK.traffic.hangar.depth`. */
  depth: number;
  supports: Support[];
};

/**
 * Distance along the bearing `az` from the deck's axis to the rock's surface, at lateral offset
 * `x` (along the tangent) and height `y`: the surface point is solved by a few fixed steps, since
 * rockGround gives the reach by azimuth.
 */
function reachAlong(ground: Ground, az: number, x: number, y: number): number {
  const [c, s] = [Math.cos(az), Math.sin(az)];
  let z = ground.radius(az + NUDGE, y);
  for (let k = 0; k < 6; k++) {
    const [px, pz] = [c * z - s * x, s * z + c * x];
    z += ground.radius(Math.atan2(pz, px) + NUDGE, y) - Math.hypot(px, pz);
  }
  return z;
}

/**
 * Where a hangar at bearing `az` stands: the deck's level (the stretch of flank, about as tall
 * as the opening, where the rock is least ragged), the mouth plane (the rock's outermost reach
 * over the opening, so nothing of the rock stands in front of it), and the frame's turn (about the
 * vertical only: the deck is level, +z points out along the bearing). Writes `pos` and `quat`,
 * and returns the portal's depth and the supports, which end in the rock.
 */
export function hangarSeat(
  ground: Ground,
  az: number,
  pos: THREE.Vector3,
  quat: THREE.Quaternion,
  S: HangarSize = H,
): HangarSeat {
  const [c, s] = [Math.cos(az), Math.sin(az)];
  const xs = [-1, -0.5, 0, 0.5, 1].map((k) => k * S.deckR);
  const reachSpread = (y0: number) => {
    let [lo, hi] = [Infinity, -Infinity];
    for (const x of xs)
      for (const dy of [0, S.mouthH / 2, S.mouthH]) {
        const z = reachAlong(ground, az, x, y0 + dy);
        lo = Math.min(lo, z);
        hi = Math.max(hi, z);
      }
    return { lo, hi };
  };
  let best = { y0: -2.3, spread: Infinity };
  for (let y0 = -1.3; y0 >= -3.0; y0 -= 0.1) {
    const { lo, hi } = reachSpread(y0);
    if (hi - lo < best.spread - 0.02) best = { y0, spread: hi - lo };
  }
  const { lo, hi } = reachSpread(best.y0);
  pos.set(c * hi, best.y0, s * hi);
  quat.setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.PI / 2 - az);
  const back = Math.max(0.7, hi - lo + 0.4);
  // Frame x is minus the tangent (the turn maps +x to (sin az, 0, -cos az)).
  const edge = (fx: number, y: number): number => reachAlong(ground, az, -fx, pos.y + y) - hi;
  const supports: Support[] = [];
  for (const sx of [-1, 1]) {
    // Two struts under each side of the deck, slanting back and down into the rock.
    for (const [z, x, drop] of [
      [0.15, S.deckR - 0.2, S.strutDrop],
      [S.strutZ2 ?? 0.55, S.deckR - (S.strutIn2 ?? 0.55), S.strutDrop + 0.3],
    ] as const) {
      const bx = sx * (x - 0.1);
      supports.push({
        kind: "strut",
        a: [sx * x, -0.05, z],
        b: [bx, -drop, edge(bx, -drop) - S.anchorSink],
        r: 0.05,
      });
    }
    // A chain from the deck's side edge, up and out to the rock beside the opening.
    const ax = sx * (S.deckR - 0.1);
    const bx = sx * (S.deckR + S.chainOut);
    supports.push({
      kind: "chain",
      a: [ax, 0.04, 0.3],
      b: [bx, S.chainRise, edge(bx, S.chainRise) - S.anchorSink],
      r: 0.04,
    });
  }
  return { back, depth: Math.max(S.depth, back + S.roomMin), supports };
}

// ---------------------------------------------------------------- the rocket against the pad

const cos = Math.cos;
const dir = new THREE.Vector3();
const rel = new THREE.Vector3();
const segA = new THREE.Vector3();
const segB = new THREE.Vector3();
const segP = new THREE.Vector3();
const segLine = new THREE.Line3();

/**
 * Which part of the pad a rocket hits, or null. `axis` are points along the rocket from tail to
 * nose in the pad's frame, `profile` its real reach from the axis at each of those points (the
 * same count or any other: it is read by position). The rocket's body is a stack of discs
 * of those radii square to its axis; `tol` lets the legs just touch a surface.
 */
export function rocketHitsPad(
  g: PadGeometry,
  axis: readonly { x: number; y: number; z: number }[],
  profile: readonly number[],
  tol = 0.04,
): string | null {
  const n = axis.length;
  const [first, last] = [axis[0]!, axis[n - 1]!];
  dir.set(last.x - first.x, last.y - first.y, last.z - first.z).normalize();
  // How far a disc square to the axis reaches below its centre, per unit radius (0 when the rocket stands upright).
  const downward = Math.sqrt(Math.max(0, 1 - dir.y * dir.y));
  for (let k = 0; k < n; k++) {
    const r = profile[Math.round((k / Math.max(1, n - 1)) * (profile.length - 1))]!;
    const hit = hitAt(g, axis[k]!, r, r * downward, tol);
    if (hit) return hit;
  }
  return null;
}

function hitAt(
  g: PadGeometry,
  q: { x: number; y: number; z: number },
  r: number,
  lowest: number,
  tol: number,
): string | null {
  const lateral = Math.hypot(q.x, q.z);
  if (g.kind === "platform") {
    // (The fins and legs reach `r` past the axis, so a rocket whose axis is over the edge still touches the deck.)
    if (lateral < g.radius + r + 0.05 && q.y - lowest < g.top - tol) return "deck";
  } else if (g.hangar) {
    const h = g.hangar;
    // The cradle's plate: the rocket stands on it, square to the cradle's axis.
    rel.set(q.x - g.rest[0], q.y - g.rest[1], q.z - g.rest[2]);
    const along = rel.x * g.axis[0] + rel.y * g.axis[1] + rel.z * g.axis[2];
    const across = Math.sqrt(Math.max(0, rel.lengthSq() - along * along));
    const cosTilt = dir.x * g.axis[0] + dir.y * g.axis[1] + dir.z * g.axis[2];
    const sinTilt = Math.sqrt(Math.max(0, 1 - cosTilt * cosTilt));
    if (across < g.radius + r + 0.05 && along - r * sinTilt < -tol) return "cradle";
    // The deck: the half circle and the rectangle behind it.
    const onDeck =
      q.z >= 0
        ? lateral < h.deckR + r + 0.05
        : Math.abs(q.x) < h.deckR + r + 0.05 && q.z > -h.depth - 0.05;
    if (onDeck && q.y - lowest < -tol) return "deck";
    // The mouth and the rock round it: nothing of the rocket goes back through the mouth plane low down.
    if (q.z - r < -0.04 && q.y < h.mouthH + 0.4 && Math.abs(q.x) < h.deckR + r) return "mouth";
    for (const sup of g.supports) {
      segA.set(sup.a[0], sup.a[1], sup.a[2]);
      segB.set(sup.b[0], sup.b[1], sup.b[2]);
      segLine.set(segA, segB).closestPointToPoint(segP.set(q.x, q.y, q.z), true, segP);
      if (segP.distanceTo(rel.set(q.x, q.y, q.z)) < sup.r + r) return sup.kind;
    }
  }
  for (const t of g.towers) {
    const d = Math.hypot(q.x - t.x, q.z - t.z);
    if (d < t.r + r && q.y - lowest < t.h) return "tower";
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
  tint: string;
  /** A visitor bay is styled after this asteroid. */
  style?: AsteroidId;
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

// ---------------------------------------------------------------- the hangar

/** The glow spilling out of the mouth: a half disc on the deck, bright at the mouth and fading to nothing. */
const glowMaterials = new WeakMap<Kit, THREE.MeshBasicMaterial>();
function glowFan(kit: Kit, reach: number, width: number, tint: string): THREE.Mesh {
  let mat = glowMaterials.get(kit);
  if (!mat) {
    mat = kit.keep(
      new THREE.MeshBasicMaterial({
        vertexColors: true,
        transparent: true,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      }),
    );
    glowMaterials.set(kit, mat);
  }
  const steps = 14;
  const pos: number[] = [];
  const col: number[] = [];
  const idx: number[] = [];
  const hot = new THREE.Color(tint).lerp(new THREE.Color("#ffd9a0"), 0.55).multiplyScalar(H.glow);
  const vertex = (x: number, z: number, k: number) => {
    pos.push(x, 0.012, z);
    col.push(hot.r * k, hot.g * k, hot.b * k);
  };
  // Mouth edge first (bright), then the curved far edge (black).
  for (let i = 0; i <= steps; i++) {
    const a = (i / steps) * Math.PI;
    vertex(Math.cos(a) * width, 0.02, 1);
    vertex(Math.cos(a) * width * 0.9, Math.sin(a) * reach, 0);
  }
  for (let i = 0; i < steps; i++) {
    const [a, b, c, d] = [i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 3];
    idx.push(a, c, b, b, c, d);
  }
  const geo = kit.keep(new THREE.BufferGeometry());
  geo.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute("color", new THREE.Float32BufferAttribute(col, 3));
  geo.setIndex(idx);
  const m = new THREE.Mesh(geo, mat);
  m.name = "glow";
  return m;
}

/** A Mesh of a kept box, with its materials from the palette: the hangar's moving parts. */
function box(
  kit: Kit,
  parent: THREE.Object3D,
  w: number,
  h: number,
  d: number,
  mat: THREE.Material,
  at: At = [0, 0, 0],
): THREE.Mesh {
  const m = new THREE.Mesh(kit.keep(new THREE.BoxGeometry(w, h, d)), mat);
  m.position.set(...at);
  parent.add(m);
  return m;
}

const TAU = Math.PI * 2;
/** Everything that draws before the rock skin: see `hangar`. */
const INSIDE_ORDER = -3;

/**
 * The Post Office's launch hangar. Level half-circle deck, a rectangle running back into the
 * rock under a lit, dark-walled hangar, held by struts and chains, the cradle on angled braces,
 * with a crane, a cargo cart, a worker, crates, work lights and a beacon at work inside.
 *
 * The rock's skin passes through the hangar's box, so the inside is drawn first and an invisible
 * mask at the mouth (writing depth only) keeps the skin from being drawn over the opening.
 */
function hangar(c: Ctx, kit: Kit, spot: FeatureSpot, seat: HangarSeat) {
  const { b, P, root } = c;
  const g = padGeometry(spot);
  const bay = spot.kind === BAY_SPOT;
  const h = bay ? BAY_SIZE : H;
  const wi = h.deckR - h.frame;
  const inner = new THREE.Group();
  inner.name = "hangar-inside";
  root.add(inner);
  const bi = builder(kit);

  // The room runs from the portal's end (where the rock is deep enough to hide its walls) to D.
  const D = seat.depth;
  const front = seat.back;
  // Deck: a half circle and a rectangle, level, its top at y = 0.
  const outline = new THREE.Shape();
  outline.moveTo(h.deckR, -D);
  outline.lineTo(h.deckR, 0);
  outline.absarc(0, 0, h.deckR, 0, Math.PI, false);
  outline.lineTo(-h.deckR, -D);
  outline.lineTo(h.deckR, -D);
  const slab = new THREE.ExtrudeGeometry(outline, { depth: h.deckThick, bevelEnabled: false });
  slab.rotateX(Math.PI / 2);
  const deck = new THREE.Mesh(kit.keep(slab), P.steel);
  deck.name = "deck";
  deck.renderOrder = INSIDE_ORDER;
  root.add(deck);
  part(c, "deck");
  // A lit edge round the half circle, and guide lines on the deck.
  b.add(new THREE.TorusGeometry(h.deckR, 0.03, 4, 36, Math.PI), P.lit, [0, -0.01, 0], {
    turn: [Math.PI / 2, 0, 0],
  });
  b.add(new THREE.TorusGeometry(h.cradleR + 0.22, 0.016, 4, 28), P.lit, [0, 0.02, h.cradleZ], {
    turn: [Math.PI / 2, 0, 0],
  });
  for (const x of [-0.3, 0.3])
    b.box(0.03, 0.012, h.deckR - 0.15, P.lit, [x, 0.015, (h.deckR - 0.15) / 2 - 0.1]);
  ring(c.lite ? 6 : 10, h.deckR - 0.06, 0.03, (x, y, z, a) => {
    if (a < Math.PI + 0.001 && z >= 0) b.ball(0.035, P.lamp, [x, y, z]);
  });
  part(c, "lights");

  // Portal: a dark frame round the opening, running back into the rock to hide the skin's ragged edge.
  const run = seat.back + 0.15;
  const zMid = (0.15 - seat.back) / 2;
  for (const sx of [-1, 1])
    b.box(h.frame, h.mouthH + h.frame, run, P.dark, [
      sx * (wi + h.frame / 2),
      (h.mouthH + h.frame) / 2,
      zMid,
    ]);
  b.box(2 * (wi + h.frame), h.frame, run, P.dark, [0, h.mouthH + h.frame / 2, zMid]);
  for (const sx of [-1, 1])
    b.box(0.03, h.mouthH, 0.03, P.lit, [sx * (wi - 0.02), h.mouthH / 2, 0.14]);
  b.box(2 * wi, 0.03, 0.03, P.lit, [0, h.mouthH - 0.02, 0.14]);
  part(c, "portal");

  // Inside: dark walls (the box turned inside out, open at the mouth), lit panels, back wall.
  const roomZ = (0.05 - front - D) / 2;
  bi.add(inside(new THREE.BoxGeometry(2 * wi, h.mouthH, D - front + 0.05)), P.deep, [
    0,
    h.mouthH / 2 - 0.01,
    roomZ,
  ]);
  const strips = c.lite ? 3 : 5;
  for (let i = 0; i < strips; i++) {
    const z = -front - ((i + 0.5) / strips) * (D - front - 0.1);
    for (const sx of [-1, 1])
      bi.box(0.03, h.mouthH * 0.7, 0.07, P.lit, [sx * (wi - 0.02), h.mouthH * 0.5, z]);
    bi.box(0.5, 0.025, 0.07, P.lit, [0, h.mouthH - 0.03, z]);
  }
  // The back wall: a big lit door outline and a row of status lights.
  bi.box(1.4, 0.04, 0.03, P.lit, [0, h.mouthH * 0.82, -D + 0.04]);
  bi.box(0.04, h.mouthH * 0.7, 0.03, P.lit, [-0.7, h.mouthH * 0.45, -D + 0.04]);
  bi.box(0.04, h.mouthH * 0.7, 0.03, P.lit, [0.7, h.mouthH * 0.45, -D + 0.04]);
  for (let i = 0; i < 5; i++)
    bi.ball(0.025, P.white_lamp, [-0.4 + i * 0.2, h.mouthH * 0.3, -D + 0.06]);
  // Floor rails for the cart, ceiling rails for the crane (the Post Office's only: a bay is quiet).
  if (!bay) {
    for (const x of [-0.62, -0.38]) bi.box(0.025, 0.012, D - front - 0.2, P.lit, [x, 0.015, roomZ]);
    for (const sx of [-1, 1])
      bi.box(0.07, 0.07, D - front - 0.1, P.steel, [sx * (wi - 0.05), h.mouthH - 0.12, roomZ]);
  }
  // Crates and drums in the far corners.
  for (const [x, z, s, y] of bay
    ? ([] as const)
    : ([
        [0.95, 0.3, 0.34, 0],
        [0.95, 0.3, 0.26, 0.34],
        [0.62, 0.22, 0.28, 0],
        [-1.0, 0.25, 0.32, 0],
      ] as const)) {
    bi.box(s, s, s, P.paint, [x, y + s / 2, z - D]);
    bi.box(s + 0.01, 0.03, s + 0.01, P.dark, [x, y + s * 0.5, z]);
  }
  for (const [x, z] of bay
    ? ([] as const)
    : ([
        [-0.72, 0.2],
        [-0.52, 0.18],
      ] as const))
    bi.cylinder(0.09, 0.09, 0.26, P.white, [x, 0.13, z - D], { sides: 10 });
  if (!bay) part(c, "crates");
  bi.into(inner);
  part(c, "hangar");
  part(c, "lit-walls");
  inner.children.forEach((m) => (m.renderOrder = INSIDE_ORDER));

  if (!bay) {
    // The overhead crane: a bridge that runs along the rails, a trolley across it, a crate on a line.
    const crane = new THREE.Group();
    crane.name = "crane";
    const bridge = box(kit, crane, 2 * wi - 0.1, 0.08, 0.12, P.paint, [0, h.mouthH - 0.2, 0]);
    const trolley = box(kit, bridge, 0.26, 0.1, 0.24, P.steel, [0, -0.08, 0]);
    const line = box(kit, trolley, 0.015, 0.4, 0.015, P.steel, [0, -0.25, 0]);
    const load = box(kit, trolley, 0.2, 0.2, 0.2, P.paint, [0, -0.55, 0]);
    void line;
    inner.add(crane);
    const [bridgeLo, bridgeHi] = [-D + 0.35, -front - 0.3];
    c.anim.push((t) => {
      const u = (t % H.craneSec) / H.craneSec;
      bridge.position.z =
        (bridgeLo + bridgeHi) / 2 + Math.sin(u * TAU) * (bridgeHi - bridgeLo) * 0.5;
      trolley.position.x = Math.sin(u * TAU * 2 + 1) * (wi - 0.4);
      load.position.y = -0.5 - (Math.sin(u * TAU * 3) * 0.5 + 0.5) * 0.12;
    });
    part(c, "crane");

    // A cargo cart on a short loop along the floor rails, with a crate on it.
    const cart = new THREE.Group();
    cart.name = "cart";
    box(kit, cart, 0.32, 0.07, 0.34, P.steel, [0, 0.07, 0]);
    box(kit, cart, 0.2, 0.2, 0.2, P.paint, [0, 0.21, 0]);
    const lamp = box(kit, cart, 0.04, 0.04, 0.04, P.white_lamp, [0.12, 0.14, 0.18]);
    cart.position.set(-0.5, 0, roomZ);
    inner.add(cart);
    c.anim.push((t) => {
      const u = (t % H.cartSec) / H.cartSec;
      cart.position.z = roomZ + Math.sin(u * TAU) * ((D - front) / 2 - 0.45);
      lamp.scale.setScalar(u < 0.5 ? 1 : H.cartLampLow);
    });
    part(c, "cart");

    // A small worker robot walking to and fro, turning at each end.
    const worker = new THREE.Group();
    worker.name = "worker";
    box(kit, worker, 0.13, 0.17, 0.1, P.white, [0, 0.19, 0]);
    box(kit, worker, 0.05, 0.12, 0.05, P.steel, [-0.045, 0.06, 0]);
    box(kit, worker, 0.05, 0.12, 0.05, P.steel, [0.045, 0.06, 0]);
    const head = new THREE.Mesh(kit.keep(new THREE.SphereGeometry(0.06, 8, 6)), P.paint);
    head.position.set(0, 0.34, 0);
    worker.add(head);
    box(kit, worker, 0.07, 0.025, 0.02, P.white_lamp, [0, 0.35, 0.05]);
    worker.position.set(0.25, 0, -D + 0.55);
    inner.add(worker);
    c.anim.push((t) => {
      const a = (t % H.workerSec) / H.workerSec;
      const x = Math.sin(a * TAU);
      worker.position.x = 0.25 + x * H.workerStride;
      worker.rotation.y = Math.cos(a * TAU) > 0 ? Math.PI / 2 : -Math.PI / 2;
      worker.position.y = Math.abs(Math.sin(t * H.workerBobSpeed)) * H.workerBobHeight;
    });
    part(c, "worker");
    inner.traverse((o) => (o.renderOrder = INSIDE_ORDER));
  }

  // Work lights that blink in turn, and a turning beacon over the mouth.
  const blinkSec = bay ? LOOK.traffic.visitorBay.blinkSec : H.blinkSec;
  const blinks: THREE.Mesh[] = [];
  for (let i = 0; i < 4; i++) {
    const m = new THREE.Mesh(kit.keep(new THREE.SphereGeometry(0.04, 8, 6)), P.lamp);
    m.position.set(i % 2 ? 0.45 : -0.45, h.mouthH - 0.06, -front - 0.2 - i * 0.2);
    m.renderOrder = INSIDE_ORDER;
    inner.add(m);
    blinks.push(m);
  }
  c.anim.push((t) => {
    for (let i = 0; i < blinks.length; i++)
      blinks[i]!.scale.setScalar(
        (t / blinkSec + i * 0.25) % 1 < H.blinkDuty ? H.blinkOn : H.blinkOff,
      );
  });
  const beacon = new THREE.Group();
  beacon.position.set(0, h.mouthH + h.frame, 0.06);
  b.cylinder(0.07, 0.09, 0.06, P.dark, [0, h.mouthH + h.frame + 0.03, 0.06], { sides: 10 });
  box(kit, beacon, 0.03, 0.03, 0.34, P.white_lamp, [0, 0.1, 0]);
  root.add(beacon);
  c.anim.push((t) => (beacon.rotation.y = ((t % H.beaconSec) / H.beaconSec) * TAU));
  part(c, "beacon");

  // The mask: invisible, writes depth over the opening so the rock's skin is not drawn across it.
  const mask = new THREE.Mesh(
    kit.keep(new THREE.PlaneGeometry(2 * wi, h.mouthH)),
    kit.keep(new THREE.MeshBasicMaterial({ colorWrite: false })),
  );
  mask.position.set(0, h.mouthH / 2, 0.04);
  mask.renderOrder = INSIDE_ORDER + 1;
  mask.name = "mouth-mask";
  root.add(mask);
  root.add(glowFan(kit, H.glowReach, h.deckR * 0.9, c.tint));
  part(c, "glow");

  // The cradle: a plate square to the leaning axis on a tall rear post and two angled braces.
  const axis = new THREE.Vector3(...g.axis);
  const seatPoint = new THREE.Vector3(0, h.cradleH, h.cradleZ);
  const turn = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), axis);
  b.cylinder(
    h.cradleR,
    h.cradleR + 0.05,
    0.08,
    P.steel,
    seatPoint.clone().addScaledVector(axis, -0.04),
    {
      turn,
      sides: 18,
    },
  );
  b.add(
    new THREE.TorusGeometry(h.cradleR - 0.06, 0.016, 4, 24),
    P.lit,
    seatPoint.clone().addScaledVector(axis, 0.01),
    {
      turn,
    },
  );
  // Three clamp arms standing round the tail on the plate.
  for (let i = 0; i < 3; i++) {
    const a = (i / 3) * TAU + 0.5;
    const out = new THREE.Vector3(Math.cos(a), 0, Math.sin(a)).applyQuaternion(turn);
    const at = seatPoint
      .clone()
      .addScaledVector(out, h.cradleR - 0.08)
      .addScaledVector(axis, 0.1);
    b.box(0.07, 0.2, 0.09, P.paint, at, { turn });
  }
  // Rear post (under the plate's high side), two braces to the deck.
  const under = (x: number, z: number) =>
    seatPoint
      .clone()
      .addScaledVector(new THREE.Vector3(x, 0, z).applyQuaternion(turn), 0.85)
      .addScaledVector(axis, -0.08);
  const rear = under(0, -h.cradleR);
  b.rod(new THREE.Vector3(0, 0, rear.z - 0.05), rear, 0.06, P.steel, { sides: 8 });
  for (const sx of [-1, 1]) {
    const foot = new THREE.Vector3(sx * 0.62, 0, h.cradleZ + 0.2);
    b.rod(foot, under(sx * 0.6, 0.15), 0.045, P.steel, { sides: 8 });
    b.box(0.14, 0.04, 0.14, P.dark, [foot.x, 0.02, foot.z]);
  }
  b.rod(new THREE.Vector3(0, 0, h.cradleZ + 0.5), under(0, 0.45), 0.04, P.steel, { sides: 8 });
  part(c, "cradle");

  // Struts and chains: the deck's anchors in the rock.
  for (const sup of g.supports.length ? g.supports : seat.supports) {
    const [a, e] = [new THREE.Vector3(...sup.a), new THREE.Vector3(...sup.b)];
    if (sup.kind === "strut") {
      b.rod(a, e, sup.r, P.steel, { sides: 8 });
      b.box(0.22, 0.22, 0.08, P.dark, e);
    } else {
      const links = Math.max(4, Math.round(a.distanceTo(e) / 0.1));
      const along = e.clone().sub(a).normalize();
      const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 0, 1), along);
      for (let k = 1; k < links; k++) {
        const at = a.clone().lerp(e, k / links);
        at.y -= Math.sin((k / links) * Math.PI) * 0.06;
        const roll = new THREE.Quaternion().setFromAxisAngle(along, k % 2 ? Math.PI / 2 : 0);
        b.box(0.05, 0.022, 0.09, P.steel, at, { turn: roll.multiply(q) });
      }
      // A turnbuckle half way up, and a plate where the chain meets the rock.
      const mid = a.clone().lerp(e, 0.5);
      b.cylinder(0.025, 0.025, 0.2, P.paint, mid, {
        turn: q
          .clone()
          .multiply(
            new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), Math.PI / 2),
          ),
        sides: 8,
      });
      b.box(0.24, 0.24, 0.08, P.dark, e);
    }
  }
  part(c, "supports");

  if (g.towers[0]) gantry(c, kit, g.towers[0]);
  if (bay) bayParts(c, kit, spot);
}

// ---------------------------------------------------------------- a visitor bay's own parts

/**
 * What makes each asteroid's visitor bay its own, on top of the shared kit (deck, portal, lit room, glow,
 * cradle, supports): one distinctive part, standing at the mouth's sides or on its lintel, clear of the
 * corridor a rocket takes (the tests check the footprint and height; the solid geometry stays the kit's).
 */
function bayParts(c: Ctx, kit: Kit, spot: FeatureSpot) {
  const { b, P, root } = c;
  const B = BAY_SIZE;
  const V = LOOK.traffic.visitorBay;
  const wi = B.deckR - B.frame;
  const lintel = B.mouthH + B.frame;
  const lamps = c.lite ? 4 : 7;
  const mesh = (geo: THREE.BufferGeometry, mat: THREE.Material, at: At) => {
    const m = new THREE.Mesh(kit.keep(geo), mat);
    m.position.set(...at);
    root.add(m);
    return m;
  };
  switch (c.style ?? "jobs") {
    case "jobs": {
      // A scanning arch over the mouth with a lamp that sweeps along it, like the observatory's dish.
      const arch = b.add(new THREE.TorusGeometry(wi * 0.92, 0.03, 5, 28, Math.PI), P.lit, [
        0,
        lintel,
        0.3,
      ]);
      void arch;
      const lamp = mesh(new THREE.SphereGeometry(0.055, 8, 6), P.white_lamp, [
        0,
        lintel + wi * 0.92,
        0.3,
      ]);
      c.anim.push((t) => {
        const a = Math.PI * 0.5 + Math.sin((t / V.partSec) * Math.PI * 2) * Math.PI * 0.45;
        lamp.position.set(Math.cos(a) * wi * 0.92, lintel + Math.sin(a) * wi * 0.92, 0.3);
      });
      part(c, "bay-scan-arch");
      break;
    }
    case "gym": {
      // A lit ring over the lintel and chevrons down both sides: the hoop track's gate.
      b.add(new THREE.TorusGeometry(0.3, 0.025, 5, 24), P.lit, [0, lintel + 0.42, 0.18], {});
      for (const sx of [-1, 1])
        for (let i = 0; i < (c.lite ? 2 : 3); i++)
          b.box(0.22, 0.014, 0.05, P.lamp, [sx * 1.08, 0.02, 0.1 + i * 0.16], {
            turn: [0, sx * 0.6, 0],
          });
      part(c, "bay-hoop-ring");
      break;
    }
    case "projects": {
      // A hoist: a mast beside the portal, a jib over the lintel and a hook that bobs on its line.
      b.rod(
        new THREE.Vector3(-1.12, -0.1, 0.0),
        new THREE.Vector3(-1.12, lintel + 0.5, 0.0),
        0.05,
        P.steel,
        { sides: 8 },
      );
      b.rod(
        new THREE.Vector3(-1.12, lintel + 0.5, 0.0),
        new THREE.Vector3(0.5, lintel + 0.5, 0.0),
        0.035,
        P.paint,
        { sides: 6 },
      );
      const hook = mesh(new THREE.BoxGeometry(0.07, 0.1, 0.07), P.lamp, [0.2, lintel + 0.2, 0.0]);
      c.anim.push(
        (t) => (hook.position.y = lintel + 0.22 + Math.sin((t / V.partSec) * Math.PI * 2) * 0.1),
      );
      part(c, "bay-hoist");
      break;
    }
    case "relationships": {
      // Two planters at the mouth's sides and a garland of warm lamps along the lintel.
      for (const sx of [-1, 1]) {
        b.box(0.3, 0.14, 0.2, P.paint, [sx * 1.08, 0.07, 0.2]);
        b.ball(0.12, P.lamp, [sx * 1.08, 0.22, 0.2]);
      }
      for (let i = 0; i < lamps; i++)
        b.ball(0.035, P.white_lamp, [-wi + ((i + 0.5) / lamps) * 2 * wi, lintel + 0.05, 0.08]);
      part(c, "bay-planters");
      break;
    }
    case "career": {
      // Runway lights climbing both portal posts, and a windsock arm turning on the lintel.
      for (const sx of [-1, 1])
        for (let i = 0; i < (c.lite ? 3 : 5); i++)
          b.box(0.05, 0.05, 0.05, i % 2 ? P.white_lamp : P.lamp, [
            sx * (wi + B.frame + 0.03),
            0.12 + i * 0.22,
            0.12,
          ]);
      const sock = new THREE.Group();
      sock.position.set(0.7, lintel + 0.04, 0.06);
      const arm = new THREE.Mesh(kit.keep(new THREE.CylinderGeometry(0.02, 0.02, 0.5, 6)), P.steel);
      arm.rotation.z = Math.PI / 2;
      arm.position.x = 0.25;
      sock.add(arm);
      const cone = new THREE.Mesh(kit.keep(new THREE.ConeGeometry(0.07, 0.2, 8)), P.lamp);
      cone.rotation.z = -Math.PI / 2;
      cone.position.x = 0.55;
      sock.add(cone);
      root.add(sock);
      c.anim.push((t) => (sock.rotation.y = Math.sin((t / V.partSec) * Math.PI * 2) * 0.6));
      part(c, "bay-runway-lights");
      break;
    }
    case "library": {
      // A pair of crystal spires on the frame's top corners, and a row of server lamps that blink.
      for (const sx of [-1, 1]) {
        b.add(new THREE.ConeGeometry(0.1, 0.5, 6), P.lit, [sx * (wi + 0.1), lintel + 0.25, 0.05], {
          turn: [0, 0, -sx * 0.18],
        });
        b.add(
          new THREE.ConeGeometry(0.06, 0.32, 6),
          P.lit,
          [sx * (wi - 0.1), lintel + 0.16, 0.05],
          { turn: [0, 0, sx * 0.22] },
        );
      }
      const row: THREE.Mesh[] = [];
      for (let i = 0; i < 5; i++)
        row.push(
          mesh(new THREE.SphereGeometry(0.03, 6, 5), P.white_lamp, [
            -0.4 + i * 0.2,
            lintel + 0.05,
            0.08,
          ]),
        );
      c.anim.push((t) => {
        for (let i = 0; i < row.length; i++)
          row[i]!.scale.setScalar((t / V.blinkSec + i * 0.2) % 1 < 0.5 ? 1 : 0.4);
      });
      part(c, "bay-crystals");
      break;
    }
    default:
      part(c, `bay-${spot.kind}`);
  }
  if (c.style) erector(c, kit, c.style);
}

/**
 * The erector arm beside the bay's launch spot, in each asteroid's own style (LOOK.traffic.visitorBay.erector): a post, and
 * a boom (twin rails with a rung for some) hinged at the spot's depth that lies back along the deck and swings up while
 * a data rocket is raised upright onto the spot (Traffic writes how far, per asteroid; it lowers again after).
 */
function erector(c: Ctx, kit: Kit, id: string) {
  const { P, root } = c;
  const E = LOOK.traffic.visitorBay.erector[id];
  if (!E) return;
  const palette: Record<string, THREE.Material> = {
    steel: P.steel,
    paint: P.paint,
    lit: P.lit,
    dark: P.dark,
    lamp: P.lamp,
    white_lamp: P.white_lamp,
  };
  const hinge = new THREE.Group();
  hinge.name = "bay-erector-hinge";
  hinge.position.set(ERECTOR_X, ERECTOR_Y, BAY_HINGE_Z);
  const post = new THREE.Mesh(
    kit.keep(new THREE.CylinderGeometry(0.045, 0.06, ERECTOR_Y, 8)),
    P.steel,
  );
  post.position.set(ERECTOR_X, ERECTOR_Y / 2, BAY_HINGE_Z);
  root.add(post);
  const rails = E.twin ? [-0.05, 0.05] : [0];
  const railGeo = kit.keep(new THREE.BoxGeometry(E.thick, E.thick, ERECTOR_LEN));
  for (const x of rails) {
    const boom = new THREE.Mesh(railGeo, palette[E.boom]!);
    boom.position.set(x, 0, -ERECTOR_LEN / 2);
    hinge.add(boom);
  }
  if (E.twin) {
    // A lit rung half way between the rails.
    const rung = new THREE.Mesh(
      kit.keep(new THREE.BoxGeometry(0.1 + E.thick, E.thick * 0.6, 0.04)),
      P.lamp,
    );
    rung.position.z = -ERECTOR_LEN * 0.55;
    hinge.add(rung);
  }
  const tip = new THREE.Mesh(kit.keep(new THREE.SphereGeometry(0.06, 8, 6)), palette[E.tip]!);
  tip.position.z = -ERECTOR_LEN;
  hinge.add(tip);
  root.add(hinge);
  c.anim.push(() => (hinge.rotation.x = erectorOf(id) * ERECTOR_MAX));
  part(c, `bay-erector-${id}`);
}

/**
 * The pad for a spot: a raised platform on the rim, a launch hangar on the flank. Built at scale
 * 1 in the spot's frame. A hangar needs its seat (`hangarSeat`) for the portal and its supports.
 */
export function buildLaunchPad(
  spot: FeatureSpot,
  kit: Kit,
  opts: PadOptions & { seat?: HangarSeat; style?: AsteroidId } = {},
): THREE.Group {
  const root = new THREE.Group();
  const isBay = spot.onSide || isHangarKind(spot.kind);
  root.name = spot.kind === BAY_SPOT ? "visitor-bay" : isBay ? "hangar" : "platform";
  const tint = opts.tint ?? "#41c9d6";
  const c: Ctx = {
    b: builder(kit),
    P: palette(tint, kit),
    root,
    anim: opts.anim ?? [],
    lite: opts.lite ?? false,
    parts: [],
    tint,
    style: opts.style,
  };
  if (isBay) hangar(c, kit, spot, opts.seat ?? { back: 0.8, depth: 1.7, supports: [] });
  else platform(c, kit, spot);
  c.b.into(root);
  root.userData.parts = c.parts;
  return root;
}
