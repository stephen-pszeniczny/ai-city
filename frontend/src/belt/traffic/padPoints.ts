// Where each asteroid's landing pad is in the world, at a given moment and growth. Pure
// (three.js maths only). The transform is the one the scene applies in asteroids.ts:
//   world = group position (orbitPosition)
//         + turn about y by t * spinRate (the `spin` group)
//         + (0, DECK_Y, 0) + growth * deck-coordinates point (the `grown` group scales about
//           the deck's top; the surface features sit in it with the deck's y = 0 at its origin).
// The pad's deck coordinates come from `placeSpot` (surfaceFeatures.ts), the same call that
// places the model, on the same rock (`rockGeometry` + `rockGround`).
import * as THREE from "three";

import { DECK_Y, ROCK_SCALE, rockSeed, spinRate } from "../growth/deck.ts";
import { rockGround, type Ground } from "../growth/ground.ts";
import { ASTEROIDS, orbitPosition } from "../space/orbit.ts";
import { rockGeometry } from "../space/rock.ts";
import { placeSpot } from "../surfaceFeatures.ts";
import { type AsteroidId, featureLayout, type FeatureSpot } from "../surfaceLayout.ts";
import {
  hangarSeat,
  hangarSizeOf,
  type PadGeometry,
  padGeometry,
  withSupports,
} from "./launchPads.ts";

export type Vec3 = THREE.Vector3;

type Rock = {
  index: number;
  angleDeg: number;
  ground: Ground;
  /** Rock sphere in rock units times ROCK_SCALE: centre and radius at growth 1, in grown-group space. */
  centre: THREE.Vector3;
  radius: number;
  /** Deck coordinates of each pad (the layout's pad first; Post Office adds its two hangars). */
  pads: {
    /** Where the rocket rests: the platform deck top or the bay cradle. */
    pos: THREE.Vector3;
    normal: THREE.Vector3;
    quat: THREE.Quaternion;
    geom: PadGeometry;
    /** The spot's base plane origin. */
    base: THREE.Vector3;
  }[];
};

const rocks = new Map<AsteroidId, Rock>();

function padSpots(id: AsteroidId): FeatureSpot[] {
  const l = featureLayout(id);
  // The Post Office has a second flank pad among its features: a rocket terminal.
  const extra = id === "mail" ? l.features.filter((f) => f.kind === "pad" && f.onSide) : [];
  // Every other asteroid's visitor bay is its pad number 1.
  return [l.pad, ...extra, ...(l.bay ? [l.bay] : [])];
}

/** The pad number of an asteroid's visitor bay, or null (the Post Office has hangars, not a bay). */
export function bayPadOf(id: AsteroidId): number | null {
  return featureLayout(id).bay ? 1 : null;
}

function rockOf(id: AsteroidId): Rock {
  let r = rocks.get(id);
  if (r) return r;
  const index = ASTEROIDS.findIndex((a) => a.id === id);
  if (index < 0) throw new Error(`no asteroid ${id}`);
  const def = ASTEROIDS[index]!;
  const geo = rockGeometry(rockSeed(index), def.tint);
  const ground = rockGround(geo, ROCK_SCALE, DECK_Y);
  geo.computeBoundingSphere();
  const bs = geo.boundingSphere!;
  const pos = new THREE.Vector3();
  const quat = new THREE.Quaternion();
  const pads = padSpots(id).map((spot) => {
    let geom = padGeometry(spot);
    if (geom.kind === "hangar") {
      geom = withSupports(
        geom,
        hangarSeat(ground, (spot.angleDeg * Math.PI) / 180, pos, quat, hangarSizeOf(spot.kind))
          .supports,
      );
    } else placeSpot(ground, spot, pos, quat);
    // `pos` is the spot's base plane; the rocket rests where the geometry says (platform deck, cradle seat) and points along its axis.
    const normal = new THREE.Vector3(...geom.axis).applyQuaternion(quat);
    return {
      pos: pos.clone().add(new THREE.Vector3(...geom.rest).applyQuaternion(quat)),
      normal,
      quat: quat.clone(),
      geom,
      base: pos.clone(),
    };
  });
  r = {
    index,
    angleDeg: def.angleDeg,
    ground,
    // The rock mesh sits in `body`, which is -DECK_Y below the grown group's origin.
    centre: bs.center
      .clone()
      .multiplyScalar(ROCK_SCALE)
      .setY(bs.center.y * ROCK_SCALE - DECK_Y),
    radius: bs.radius * ROCK_SCALE,
    pads,
  };
  rocks.set(id, r);
  return r;
}

/** A point in grown-group space (deck coordinates for pads, y = 0 on the deck's top) in world space. */
function toWorld(
  r: Rock,
  x: number,
  y: number,
  z: number,
  t: number,
  speed: number,
  growth: number,
  out: Vec3,
): Vec3 {
  const [ox, oy, oz] = orbitPosition(r.angleDeg, t, speed);
  const a = t * spinRate(r.index);
  const [c, s] = [Math.cos(a), Math.sin(a)];
  const [lx, ly, lz] = [x * growth, DECK_Y + y * growth, z * growth];
  return out.set(ox + lx * c + lz * s, oy + ly, oz - lx * s + lz * c);
}

/** The rock's sphere radius in the world (a conservative bound: its farthest vertex). */
export function rockRadius(id: AsteroidId, growth: number): number {
  return rockOf(id).radius * growth;
}

/** The rock's sphere centre in the world. */
export function rockCentreWorld(
  id: AsteroidId,
  t: number,
  speed: number,
  growth: number,
  out: Vec3 = new THREE.Vector3(),
): Vec3 {
  const r = rockOf(id);
  return toWorld(r, r.centre.x, r.centre.y, r.centre.z, t, speed, growth, out);
}

/** The rock's own surface model and each pad's seat (deck coordinates), for tests. */
export function padRock(id: AsteroidId): { ground: Ground; pads: Rock["pads"] } {
  const r = rockOf(id);
  return { ground: r.ground, pads: r.pads };
}

/** A pad's deck coordinates, for tests. */
export function padDeck(id: AsteroidId, which = 0): Vec3 {
  return rockOf(id).pads[which]!.pos.clone();
}

/** Where the asteroid's landing pad is in the world (its layout pad, on the rock's surface). */
export function padWorld(id: AsteroidId, t: number, speed: number, growth: number): Vec3 {
  return padInto(id, 0, t, speed, growth, new THREE.Vector3());
}

/** `padWorld` for pad number `which` (Post Office: 0 and 1), written into `out`. */
export function padInto(
  id: AsteroidId,
  which: number,
  t: number,
  speed: number,
  growth: number,
  out: Vec3,
): Vec3 {
  const r = rockOf(id);
  const p = r.pads[which]!.pos;
  return toWorld(r, p.x, p.y, p.z, t, speed, growth, out);
}

/** The direction a rocket stands and leaves along: a platform's up, a hangar cradle's lean, in the world. */
export function padNormalInto(id: AsteroidId, which: number, t: number, out: Vec3): Vec3 {
  const r = rockOf(id);
  const n = r.pads[which]!.normal;
  const a = t * spinRate(r.index);
  const [c, s] = [Math.cos(a), Math.sin(a)];
  return out.set(n.x * c + n.z * s, n.y, -n.x * s + n.z * c);
}

/** The Post Office's two launch bays in its flank (pad numbers 1 and 2; 0 is its own platform), the rocket terminal's start points. */
export function postOfficePads(t: number, speed: number, growth: number): [Vec3, Vec3] {
  return [
    padInto("mail", 1, t, speed, growth, new THREE.Vector3()),
    padInto("mail", 2, t, speed, growth, new THREE.Vector3()),
  ];
}

/** The pad's solid shape (see launchPads.ts), in its own frame. */
export function padGeometryOf(id: AsteroidId, which: number): PadGeometry {
  return rockOf(id).pads[which]!.geom;
}

/**
 * A world point in the pad's own frame (origin at its base plane, +y along its up), in
 * deck units: the spin and the growth taken out. Written into `out`.
 */
export function padLocalInto(
  id: AsteroidId,
  which: number,
  p: { x: number; y: number; z: number },
  t: number,
  speed: number,
  growth: number,
  out: Vec3,
): Vec3 {
  const r = rockOf(id);
  const pad = r.pads[which]!;
  const base = toWorld(r, pad.base.x, pad.base.y, pad.base.z, t, speed, growth, out);
  out.set(p.x - base.x, p.y - base.y, p.z - base.z);
  const a = t * spinRate(r.index);
  const [c, s] = [Math.cos(a), Math.sin(a)];
  const [lx, lz] = [(out.x * c - out.z * s) / growth, (out.x * s + out.z * c) / growth];
  out.set(lx, out.y / growth, lz);
  return out.applyQuaternion(padQuatInv.copy(pad.quat).invert());
}
const padQuatInv = new THREE.Quaternion();

/** A point of the asteroid's desk scene (deck coordinates; it turns with the rock but does not grow). */
export function deckWorldInto(
  id: AsteroidId,
  local: { x: number; y: number; z: number },
  t: number,
  speed: number,
  out: Vec3,
): Vec3 {
  return toWorld(rockOf(id), local.x, local.y, local.z, t, speed, 1, out);
}

/**
 * How far a world point is from the asteroid's rock, from the rock's own surface model
 * (`rockGround`): positive outside, negative inside. A little over the true distance on a
 * diagonal (it is the larger of the gap across and the gap above), accurate to about 0.3.
 */
export function surfaceGap(
  id: AsteroidId,
  p: { x: number; y: number; z: number },
  t: number,
  speed: number,
  growth: number,
): number {
  const r = rockOf(id);
  const [ox, oy, oz] = orbitPosition(r.angleDeg, t, speed);
  const a = t * spinRate(r.index);
  const [c, s] = [Math.cos(a), Math.sin(a)];
  const [dx, dy, dz] = [p.x - ox, p.y - oy - DECK_Y, p.z - oz];
  const [lx, ly, lz] = [(dx * c - dz * s) / growth, dy / growth, (dx * s + dz * c) / growth];
  const across = Math.hypot(lx, lz) - r.ground.radius(Math.atan2(lz, lx), ly);
  const above = ly - r.ground.top(lx, lz);
  return Math.max(across, above) * growth;
}

/** The point on the asteroid's spin axis at the deck's top, in the world (the foot of whatever stands on the deck). */
export function deckTopInto(id: AsteroidId, t: number, speed: number, out: Vec3): Vec3 {
  return toWorld(rockOf(id), 0, 0, 0, t, speed, 1, out);
}

/** A world point in the asteroid's deck coordinates (the desk scene: it turns with the rock, never grows). Written into `out`. */
export function worldToDeckInto(
  id: AsteroidId,
  p: { x: number; y: number; z: number },
  t: number,
  speed: number,
  out: Vec3,
): Vec3 {
  const r = rockOf(id);
  const [ox, oy, oz] = orbitPosition(r.angleDeg, t, speed);
  const a = t * spinRate(r.index);
  const [c, s] = [Math.cos(a), Math.sin(a)];
  const [dx, dy, dz] = [p.x - ox, p.y - oy - DECK_Y, p.z - oz];
  return out.set(dx * c - dz * s, dy, dx * s + dz * c);
}

/** A world point in the asteroid's grown-group deck coordinates (growth taken out: pads and surface features live here). */
export function worldToGrownInto(
  id: AsteroidId,
  p: { x: number; y: number; z: number },
  t: number,
  speed: number,
  growth: number,
  out: Vec3,
): Vec3 {
  const r = rockOf(id);
  const [ox, oy, oz] = orbitPosition(r.angleDeg, t, speed);
  const a = t * spinRate(r.index);
  const [c, s] = [Math.cos(a), Math.sin(a)];
  const [dx, dy, dz] = [p.x - ox, p.y - oy - DECK_Y, p.z - oz];
  return out.set((dx * c - dz * s) / growth, dy / growth, (dx * s + dz * c) / growth);
}

/** An asteroid's standing surface features as upright cylinders in deck coordinates (footprint radius, lowest and highest y). */
export type FeatureColumn = { x: number; z: number; r: number; y0: number; y1: number };
const columns = new Map<AsteroidId, FeatureColumn[]>();
export function featureColumns(id: AsteroidId): FeatureColumn[] {
  let list = columns.get(id);
  if (list) return list;
  const ground = rockOf(id).ground;
  list = featureLayout(id)
    .features.filter((f) => !f.onSide)
    .map((f) => {
      const a = (f.angleDeg * Math.PI) / 180;
      const [x, z] = [Math.cos(a) * f.radialOffset, Math.sin(a) * f.radialOffset];
      const base = ground.top(x, z);
      return { x, z, r: f.size, y0: base - 0.3, y1: base + f.height };
    });
  columns.set(id, list);
  return list;
}
