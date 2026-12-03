// The paths every rocket flies: cubic Béziers with seeded control points, drawn again (up
// to LOOK.traffic.paths.tries times, then the safest one is kept) when they pass too near
// the station's keep-out zones, an asteroid's rock or a camera. Pure (three.js maths only).
//
// A path's ends are live because the asteroids orbit: `from()` is the start point at the
// path's start time `t0` and `to()` the end point at `t0 + seconds` (a pad moves ~0.8 units a
// second), both written into a vector the path owns, so nothing allocates after the first
// call. The control points `c1` and `c2` are OFFSETS from `from()` and `to()`. Set the start
// time with `startAt(path, t0)`: it draws the path again for that moment, because the
// clearance depends on where everything is then.
import * as THREE from "three";

import { mulberry32 } from "../../interior/robotBrain.ts";
import { MODULE_X, RING_AXIS, ROOM_OFFSET, roomView } from "../../interior/stationLayout.ts";
import { DESK_SPOT } from "../../interior/workspace.ts";
import type { BuildingId } from "../../api";
import { BELT_HOME } from "../beltHome.ts";
import { LOOK } from "../look.ts";
import { ASTEROIDS, orbitPosition } from "../space/orbit.ts";
import { intrudes, STATION_KEEP_OUT, STATION_TOP_PAD } from "../stationKeepOut.ts";
import type { AsteroidId } from "../surfaceLayout.ts";
import { LONGEST_ROCKET } from "./rocketStyles.ts";
import { stationGap } from "./stationBody.ts";
import {
  deckWorldInto,
  padInto,
  padNormalInto,
  rockCentreWorld,
  rockRadius,
  type Vec3,
} from "./padPoints.ts";

export type PathKind = "outbound" | "inbound" | "return" | "data";

export type TrafficPath = {
  kind: PathKind;
  /** The start point at `t0` (a vector the path owns: copy it, do not keep it). */
  from: () => Vec3;
  /** The end point at `t0 + seconds` (likewise). */
  to: () => Vec3;
  /** Control points, as offsets from `from()` and `to()`. */
  c1: Vec3;
  c2: Vec3;
  seconds: number;
  /** When the path starts (scene seconds). Change it only through `startAt`. */
  t0: number;
  /** The asteroid whose pad this path starts or ends at, if any (its rock is passed near there). */
  home?: AsteroidId;
  /** Which of the home asteroid's pads (0 is its layout pad; the Post Office has a second). */
  homePad: number;
  /** @internal draws the path again for a new start time. */
  redraw: (t0: number) => void;
};

export type PathContext = {
  speed: number;
  growthOf(id: BuildingId): number;
  /** Fixed points to keep clear of, besides the moving ones from `trafficCameras`. */
  cameras: Vec3[];
};

const P = LOOK.traffic.paths;
/**
 * Half the longest rocket: a rocket counts as a box (and a sphere) this big round its centre
 * when it is checked against the station's keep-out zones and solid parts.
 */
export const BODY_HALF = LONGEST_ROCKET / 2;
const rad = (d: number) => (d * Math.PI) / 180;
const SPEED_OF = () => LOOK.traffic.speed;
/** The first and last share of a path: the lift-off and landing, where the keep-out and a home rock are allowed. */
export const ENDS = 0.08;
/** Inside the lift-off and landing windows the rules bend by this much (units): the pad itself is only 1.35 from the pylon. */
/** Paths are drawn to clear the rock and camera limits by this much, so a later check at a slightly different moment still passes. */
const MARGIN = 0.3;
export const HOME_SLACK = 0.1;
/** ...and by this much for a rocket nearing its own desk camera. */
export const CAMERA_SLACK = 1.0;

// ---------------------------------------------------------------- the curve

export function pointAt(path: TrafficPath, u: number, out: Vec3): Vec3 {
  const a = path.from();
  const b = path.to();
  const c1 = path.c1;
  const c2 = path.c2;
  const m = 1 - u;
  const w0 = m * m * m;
  const w1 = 3 * m * m * u;
  const w2 = 3 * m * u * u;
  const w3 = u * u * u;
  return out.set(
    w0 * a.x + w1 * (a.x + c1.x) + w2 * (b.x + c2.x) + w3 * b.x,
    w0 * a.y + w1 * (a.y + c1.y) + w2 * (b.y + c2.y) + w3 * b.y,
    w0 * a.z + w1 * (a.z + c1.z) + w2 * (b.z + c2.z) + w3 * b.z,
  );
}

/** The unit direction of travel at u. */
export function headingAt(path: TrafficPath, u: number, out: Vec3): Vec3 {
  const a = path.from();
  const b = path.to();
  const c1 = path.c1;
  const c2 = path.c2;
  const m = 1 - u;
  // Derivative of the cubic: 3 [m^2 (p1 - p0) + 2 m u (p2 - p1) + u^2 (p3 - p2)], where
  // p1 - p0 = c1, p2 - p1 = (b + c2) - (a + c1) and p3 - p2 = -c2.
  const k0 = m * m;
  const k1 = 2 * m * u;
  const k2 = u * u;
  out.set(
    k0 * c1.x + k1 * (b.x + c2.x - a.x - c1.x) - k2 * c2.x,
    k0 * c1.y + k1 * (b.y + c2.y - a.y - c1.y) - k2 * c2.y,
    k0 * c1.z + k1 * (b.z + c2.z - a.z - c1.z) - k2 * c2.z,
  );
  if (out.lengthSq() < 1e-12) out.set(b.x - a.x, b.y - a.y, b.z - a.z);
  return out.lengthSq() < 1e-12 ? out.set(0, 0, 1) : out.normalize();
}

/** The control points as world positions (for tests). */
export function controlPoints(path: TrafficPath): [Vec3, Vec3] {
  return [path.from().clone().add(path.c1), path.to().clone().add(path.c2)];
}

// ---------------------------------------------------------------- cameras

/**
 * Every place a camera can be, in the world at time t: each asteroid's desk views (they turn
 * with the rock), both rooms' views inside the station, and the belt's start view.
 */
export function trafficCameras(
  t: number,
  speed: number,
  _growthOf: (id: BuildingId) => number,
): Vec3[] {
  const list: Vec3[] = [];
  for (const a of ASTEROIDS) {
    for (const spot of [DESK_SPOT.camera, DESK_SPOT.screenCamera]) {
      list.push(deckWorldInto(a.id as AsteroidId, spot, t, speed, new THREE.Vector3()));
    }
  }
  for (const m of ["planner", "finance"] as const) {
    const v = roomView(m);
    for (const p of [v.camera, v.screenCamera]) {
      list.push(new THREE.Vector3(MODULE_X[m], 0, 0).add(ROOM_OFFSET).add(p));
    }
  }
  list.push(new THREE.Vector3(...BELT_HOME.position));
  return list;
}

// ---------------------------------------------------------------- ends

type End = { id: AsteroidId; pad: number } | { fixed: Vec3 };

function endPoint(e: End, t: number, ctx: PathContext, out: Vec3): Vec3 {
  if ("fixed" in e) return out.copy(e.fixed);
  return padInto(e.id, e.pad, t, ctx.speed, ctx.growthOf(e.id), out);
}
function endNormal(e: End, t: number, out: Vec3): Vec3 {
  if ("fixed" in e) return out.set(0, 1, 0);
  return padNormalInto(e.id, e.pad, t, out);
}

function newPath(
  kind: PathKind,
  a: End,
  b: End,
  ctx: PathContext,
  home?: AsteroidId,
  homePad = 0,
): TrafficPath {
  const start = new THREE.Vector3();
  const end = new THREE.Vector3();
  let [keyA, keyB] = [NaN, NaN];
  const path: TrafficPath = {
    kind,
    home,
    homePad,
    c1: new THREE.Vector3(),
    c2: new THREE.Vector3(),
    seconds: 1,
    t0: 0,
    from: () => {
      if (path.t0 !== keyA) {
        endPoint(a, path.t0, ctx, start);
        keyA = path.t0;
      }
      return start;
    },
    to: () => {
      const k = path.t0 + path.seconds;
      if (k !== keyB) {
        endPoint(b, k, ctx, end);
        keyB = k;
      }
      return end;
    },
    redraw: () => {},
  };
  // The cached ends depend on t0 and seconds, which `fill` changes.
  (path as { forget?: () => void }).forget = () => {
    keyA = keyB = NaN;
  };
  return path;
}

/** Set the path from control points given as world positions, at start time t0 and length `seconds`. */
function fill(path: TrafficPath, t0: number, seconds: number, c1: Vec3, c2: Vec3): void {
  path.t0 = t0;
  path.seconds = seconds;
  (path as unknown as { forget: () => void }).forget();
  path.c1.copy(c1).sub(path.from());
  path.c2.copy(c2).sub(path.to());
}

/** Put a path back as it was when `Saved` was taken. */
type Saved = { v: number; t0: number; seconds: number; c1: Vec3; c2: Vec3; far?: Vec3 };
const save = (path: TrafficPath, v: number, far?: Vec3): Saved => ({
  v,
  t0: path.t0,
  seconds: path.seconds,
  c1: path.c1.clone(),
  c2: path.c2.clone(),
  far: far?.clone(),
});
function restore(path: TrafficPath, s: Saved, farTo?: Vec3): void {
  path.t0 = s.t0;
  path.seconds = s.seconds;
  if (farTo && s.far) farTo.copy(s.far);
  (path as unknown as { forget: () => void }).forget();
  path.c1.copy(s.c1);
  path.c2.copy(s.c2);
}

const arcLength = (path: TrafficPath): number => {
  const p = new THREE.Vector3();
  const q = new THREE.Vector3();
  pointAt(path, 0, p);
  let len = 0;
  for (let i = 1; i <= 40; i++) {
    pointAt(path, i / 40, q);
    len += q.distanceTo(p);
    p.copy(q);
  }
  return len;
};

// ---------------------------------------------------------------- measuring

export type Measure = {
  /** Closest the rocket's path comes to a keep-out box outside the take-off and landing (euclid). */
  keepOut: number;
  /** Least gap to the station's solid parts (hub, ring, pylons, modules, wings), over the whole path. */
  station: number;
  /** Least gap to any rock's sphere (the home rock only outside the ends). */
  rock: number;
  /** Least distance to any camera. */
  camera: number;
  /** Least distance to the camera views of the home asteroid, inside the lift-off and landing windows. */
  homeCamera: number;
  /** Largest turn between two samples, in degrees. */
  heading: number;
  /** How far out from the home rock the path reaches, measured from its surface. */
  reach: number;
  /** Sum of every shortfall against the rules; 0 means the path is clear. */
  violation: number;
};

const probe = new THREE.Box3();

/** Sample a path and measure what it passes. Allocates; used when drawing a path, not per frame. */
export function measure(path: TrafficPath, ctx: PathContext): Measure {
  const n = P.samples;
  const p = new THREE.Vector3();
  const h = new THREE.Vector3();
  const h0 = new THREE.Vector3();
  const c = new THREE.Vector3();
  const half = BODY_HALF;
  const m: Measure = {
    keepOut: Infinity,
    station: Infinity,
    homeCamera: Infinity,
    rock: Infinity,
    camera: Infinity,
    heading: 0,
    reach: 0,
    violation: 0,
  };
  let intruded = 0;
  let homeShort = 0;
  let stationShort = 0;
  for (let i = 0; i <= n; i++) {
    const u = i / n;
    const t = path.t0 + u * path.seconds;
    pointAt(path, u, p);
    headingAt(path, u, h);
    if (i > 0) {
      const a = (Math.acos(THREE.MathUtils.clamp(h.dot(h0), -1, 1)) * 180) / Math.PI;
      m.heading = Math.max(m.heading, a);
    }
    h0.copy(h);
    const ends = u < ENDS || u > 1 - ENDS;
    const gap = stationGap(p);
    m.station = Math.min(m.station, gap);
    stationShort = Math.max(stationShort, BODY_HALF - (ends ? HOME_SLACK : 0) - gap);
    if (!ends) {
      probe.min.set(p.x - half, p.y - half, p.z - half);
      probe.max.set(p.x + half, p.y + half, p.z + half);
      if (intrudes(probe, STATION_KEEP_OUT)) intruded++;
      for (const z of STATION_KEEP_OUT) m.keepOut = Math.min(m.keepOut, z.box.distanceToPoint(p));
    }
    for (const a of ASTEROIDS) {
      const id = a.id as AsteroidId;
      const g = ctx.growthOf(id);
      rockCentreWorld(id, t, ctx.speed, g, c);
      const out = p.distanceTo(c) - rockRadius(id, g);
      if (id === path.home) {
        m.reach = Math.max(m.reach, out);
        // Near its own pad the rocket is on the rock; the rest of the way it keeps clear.
        if (u < 2 * ENDS || u > 1 - 2 * ENDS) continue;
      }
      m.rock = Math.min(m.rock, out);
    }
    const cams = trafficCameras(t, ctx.speed, ctx.growthOf);
    for (let k = 0; k < cams.length; k++) {
      // The desk views of the asteroid the rocket leaves or lands on are near its pad.
      // There it must come no nearer to the camera than the pad itself is.
      const owner = k < 2 * ASTEROIDS.length ? ASTEROIDS[k >> 1]!.id : null;
      const d = p.distanceTo(cams[k]!);
      if (owner === path.home && (u < 2 * ENDS || u > 1 - 2 * ENDS)) {
        const pad = padInto(owner, path.homePad, t, ctx.speed, ctx.growthOf(owner), c);
        m.homeCamera = Math.min(m.homeCamera, d);
        homeShort = Math.max(
          homeShort,
          Math.min(LOOK.traffic.cameraGap, pad.distanceTo(cams[k]!)) - 0.05 - d,
        );
        continue;
      }
      m.camera = Math.min(m.camera, d);
    }
    for (const cam of ctx.cameras) m.camera = Math.min(m.camera, p.distanceTo(cam));
  }
  m.violation =
    intruded * 2 +
    Math.max(0, LOOK.traffic.rockClear + MARGIN - m.rock) * 4 +
    Math.max(0, LOOK.traffic.cameraGap + MARGIN - m.camera) * 4 +
    Math.max(0, m.heading - 5.2) * 2 +
    Math.max(0, stationShort) * 4 +
    Math.max(0, homeShort) * 4;
  return m;
}

// ---------------------------------------------------------------- ambient traffic

const TOP: End = { fixed: STATION_TOP_PAD };
const OFFICE: End[] = [
  { id: "mail", pad: 0 },
  { id: "mail", pad: 1 },
];

const camScratch = new THREE.Vector3();
const padScratch = new THREE.Vector3();
/** The unit direction from the nearest desk camera of the asteroid to its pad (where a take-off should lean). */
function awayFromDesk(id: AsteroidId, pad: number, t: number, ctx: PathContext, out: Vec3): Vec3 {
  padInto(id, pad, t, ctx.speed, ctx.growthOf(id), padScratch);
  let best = Infinity;
  out.set(0, 0, 0);
  for (const spot of [DESK_SPOT.camera, DESK_SPOT.screenCamera]) {
    deckWorldInto(id, spot, t, ctx.speed, camScratch);
    const d = camScratch.distanceTo(padScratch);
    if (d < best) {
      best = d;
      out.copy(padScratch).sub(camScratch).normalize();
    }
  }
  // Only a pad that is within reach of the camera needs the take-off to lean away.
  return best < LOOK.traffic.cameraGap + 5 ? out : out.set(0, 0, 0);
}

/**
 * Turn the lift-off direction `n` (out of the surface) a little toward where the rocket is
 * going (`toward`, a unit vector), by `lead`, without ever pointing back into the surface.
 */
function leanToward(n: Vec3, toward: Vec3, lead: number): Vec3 {
  const into = n.dot(toward);
  if (into < 0) toward.addScaledVector(n, -into);
  return n.addScaledVector(toward, lead).normalize();
}

/** Add a random unit-ish jitter of size `s`. */
const jitter = (rng: () => number, s: number, out: Vec3): Vec3 =>
  out.set((rng() - 0.5) * 2 * s, (rng() - 0.5) * 2 * s, (rng() - 0.5) * 2 * s);

/**
 * One calm passage between the station's launch points (the Post Office's two flank pads and
 * the pad on top of the station) and a point far out, starting at `t`: outbound or inbound.
 * The far bearing steps round the compass by the golden angle with the seed, so consecutive
 * seeds never leave the same way.
 */
export function ambientPath(seed: number, t: number, ctx: PathContext): TrafficPath {
  const rng = mulberry32(seed * 7919 + 13);
  const station = [OFFICE[0]!, OFFICE[1]!, TOP][Math.floor(rng() * 3)]!;
  const outbound = rng() < 0.5;
  const bearing = rad(seed * 137.508 + (rng() - 0.5) * 16);
  const far: End = { fixed: new THREE.Vector3() };
  const [a, b] = outbound ? [station, far] : [far, station];
  const path = newPath(
    outbound ? "outbound" : "inbound",
    a,
    b,
    ctx,
    "id" in station ? station.id : undefined,
    "id" in station ? station.pad : 0,
  );
  const [c1, c2] = [new THREE.Vector3(), new THREE.Vector3()];
  const [from, to, n, tmp] = [0, 0, 0, 0].map(() => new THREE.Vector3()) as [
    Vec3,
    Vec3,
    Vec3,
    Vec3,
  ];
  // The random draws are fixed per seed; `redraw` (a new start time) reuses the same stream.
  const draw = (t0: number): void => {
    const r = mulberry32(seed * 104729 + 7);
    const farPoint = (far as { fixed: Vec3 }).fixed;
    let best: Saved | null = null;
    for (let k = 0; k < P.tries; k++) {
      const D = P.farRange[0] + r() * (P.farRange[1] - P.farRange[0]);
      // Traffic for the pad on top of the station comes and goes above the ring plane.
      const y = (r() < 0.5 && station !== TOP ? -1 : 1) * (8 + r() * 16);
      farPoint.set(Math.cos(bearing) * D, y, Math.sin(bearing) * D);
      const [q1, q2] = [0.26 + r() * 0.14, 0.26 + r() * 0.14];
      const lead = 0.5 + r() * 0.8;
      // Later tries climb higher, over whatever the first ones met on the ring.
      const climb = Math.sign(y) * (4 + k * 3.5 + r() * 6);
      const jv = jitter(r, r() * 6 + k * 1.5, new THREE.Vector3());
      // Where the rocket leaves (or lands on) the pad: the Post Office's, leaning away from the
      // desk camera beside it; the station's, along the ring's axis (the hole through the hoop),
      // toward the side the far end is on.
      const launch = (e: End, time: number, out: Vec3): void => {
        endNormal(e, time, out);
        if ("fixed" in e) {
          const side = (Math.sign(farPoint.dot(RING_AXIS)) || 1) * (k >= 4 && k % 2 ? -1 : 1);
          out
            .copy(RING_AXIS)
            .multiplyScalar(side)
            .add(tmp.set(0, 0.1 + 0.12 * k, 0))
            .normalize();
        } else {
          leanToward(out, awayFromDesk(e.id, e.pad, time, ctx, tmp), k * 0.5);
        }
      };
      let seconds = 12;
      for (let it = 0; it < 3; it++) {
        endPoint(a, t0, ctx, from);
        endPoint(b, t0 + seconds, ctx, to);
        const [k1, k2] = [q1 * from.distanceTo(to), q2 * from.distanceTo(to)];
        if (outbound) {
          launch(a, t0, n);
          if (!("fixed" in station)) leanToward(n, tmp.copy(to).sub(from).normalize(), lead);
          c1.copy(from).addScaledVector(n, k1);
          c2.copy(to).addScaledVector(tmp.copy(from).sub(to).normalize(), k2);
        } else {
          launch(b, t0 + seconds, n);
          if (!("fixed" in station)) leanToward(n, tmp.copy(from).sub(to).normalize(), lead);
          c1.copy(from).addScaledVector(tmp.copy(to).sub(from).normalize(), k1);
          c2.copy(to).addScaledVector(n, k2);
        }
        c1.add(jv);
        c1.y += climb;
        c2.y += climb * 0.7;
        fill(path, t0, seconds, c1, c2);
        seconds = arcLength(path) / SPEED_OF();
      }
      // The ends have settled: set the offsets once more against the final length.
      fill(path, t0, seconds, c1, c2);
      const v = measure(path, ctx).violation;
      if (!best || v < best.v) best = save(path, v, farPoint);
      if (v === 0) break;
    }
    restore(path, best!, farPoint);
  };
  path.redraw = draw;
  draw(t);
  return path;
}

// ---------------------------------------------------------------- the data rocket's return

/**
 * A loop out from the asteroid's own pad and back to it: out along the pad's normal 18 to 26
 * from the rock, across and home, in 12 to 22 seconds. Starts at t0 = 0; `startAt` draws it
 * again for the real start time.
 */
export function returnPath(id: AsteroidId, seed: number, ctx: PathContext): TrafficPath {
  const end: End = { id, pad: 0 };
  const path = newPath("return", end, end, ctx, id);
  const [c1, c2, from, to, nA, nB, side, tmp] = Array.from(
    { length: 8 },
    () => new THREE.Vector3(),
  ) as Vec3[] as [Vec3, Vec3, Vec3, Vec3, Vec3, Vec3, Vec3, Vec3];
  const draw = (t0: number): void => {
    const r = mulberry32(seed * 15485863 + 3);
    let best: Saved | null = null;
    for (let k = 0; k < P.tries; k++) {
      const reach = P.returnReach[0] + r() * (P.returnReach[1] - P.returnReach[0]);
      const lean = 0.35 + r() * 0.8;
      const L = (reach + 1) / 0.72;
      // Later tries tilt the loop up or down, away from whatever the first ones met.
      const swirl = (r() - 0.5) * 3;
      const tilt = (k % 2 ? -1 : 1) * (0.1 + 0.22 * k + r() * 0.25);
      let seconds = (P.returnSeconds[0] + P.returnSeconds[1]) / 2;
      for (let it = 0; it < 3; it++) {
        endPoint(end, t0, ctx, from);
        endPoint(end, t0 + seconds, ctx, to);
        endNormal(end, t0, nA);
        endNormal(end, t0 + seconds, nB);
        // Later tries lean further from the desk camera beside the pad.
        leanToward(nA, awayFromDesk(id, 0, t0, ctx, tmp), (k % 2) * k * 1.6);
        leanToward(nB, awayFromDesk(id, 0, t0 + seconds, ctx, tmp), (k % 2) * k * 1.6);
        // Turn the loop sideways round the pad's normal.
        nA.addScaledVector(tmp.set(-nA.z, 0, nA.x), swirl);
        nB.addScaledVector(tmp.set(-nB.z, 0, nB.x), swirl);
        nA.y += tilt;
        nB.y += tilt;
        nA.normalize();
        nB.normalize();
        // Spread the arms away from each other (the loop's start and end are a little
        // apart as the pad has moved on), so the top of the loop is a wide, gentle curve.
        side.copy(from).sub(to);
        tmp.copy(nA).add(nB).normalize();
        side.addScaledVector(tmp, -side.dot(tmp));
        if (side.length() < 1) side.set(-tmp.z, 0, tmp.x);
        side.normalize();
        c1.copy(from)
          .addScaledVector(nA, L)
          .addScaledVector(side, lean * L);
        c2.copy(to)
          .addScaledVector(nB, L)
          .addScaledVector(side, -lean * L);
        fill(path, t0, seconds, c1, c2);
        seconds = THREE.MathUtils.clamp(
          arcLength(path) / SPEED_OF(),
          P.returnSeconds[0],
          P.returnSeconds[1],
        );
      }
      fill(path, t0, seconds, c1, c2);
      const m = measure(path, ctx);
      const reachMiss = Math.max(0, P.returnReach[0] - 1 - m.reach, m.reach - P.returnReach[1] - 1);
      const v = m.violation + reachMiss * 2;
      if (!best || v < best.v) best = save(path, v);
      if (v === 0) break;
    }
    restore(path, best!);
  };
  path.redraw = draw;
  draw(0);
  return path;
}

/** Start the path at `t0`: it is drawn again for that moment. Allocates; call it once per flight. */
export function startAt(path: TrafficPath, t0: number): void {
  path.redraw(t0);
}

// Orbit helper re-exported for tests that place asteroids themselves.
export { orbitPosition };
