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
import {
  intrudes,
  STATION_KEEP_OUT,
  STATION_TOP_PAD,
  VAULT_DOCK,
  VAULT_PORT,
} from "../stationKeepOut.ts";
import type { AsteroidId } from "../surfaceLayout.ts";
import { AMBIENT_STYLES, LONGEST_ROCKET, ROCKET_STYLES } from "./rocketStyles.ts";
import { stationGap } from "./stationBody.ts";
import { DESK_SIGHTS, hidesDesk } from "./deskView.ts";
import {
  poseTmp,
  flightPose,
  padEndsOf,
  startLagSec,
  type PoseEnv,
  type PoseOut,
  type PoseState,
} from "./rocketPose.ts";
import { rocketHitsPad } from "./launchPads.ts";
import {
  deckTopInto,
  padGeometryOf,
  padLocalInto,
  deckWorldInto,
  featureColumns,
  worldToGrownInto,
  padInto,
  padNormalInto,
  rockCentreWorld,
  rockRadius,
  surfaceGap,
  type Vec3,
} from "./padPoints.ts";

/** "visit": an asteroid's own pad to another asteroid's visitor bay; "leave": a bay back to the rocket's own pad. */
export type PathKind = "outbound" | "inbound" | "return" | "data" | "visit" | "leave";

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
  /** When the path starts (scene seconds). Change it only through `startAt` or `shiftStart`. */
  t0: number;
  /** The asteroid whose pad this path starts or ends at, if any (its rock is passed near there). */
  home?: AsteroidId;
  /** Which of the home asteroid's pads (0 is its layout pad; the Post Office has two hangars, 1 and 2; every other asteroid's visitor bay is 1). */
  homePad: number;
  /** A visit or homecoming ends at another asteroid's pad or bay: that asteroid and its pad (otherwise the end is at `home`). */
  dest?: AsteroidId;
  destPad?: number;
  /** A data rocket's flight that ends at the Vault's dock port (a point on the hull) rather than on a pad: no pad at the end, and it arrives along the port's axis. */
  docks?: boolean;
  /** @internal draws the path again for a new start time. */
  redraw: (t0: number) => void;
};

export type PathContext = {
  speed: number;
  growthOf(id: BuildingId): number;
  /** Fixed points to keep clear of, besides the moving ones from `trafficCameras`. */
  cameras: Vec3[];
};

/** A draw in progress: each `step()` makes one try; it returns the path on the step that ends the draw. */
export type Drawing = { step(): TrafficPath | null };
type Steps = { path: TrafficPath; steps: Generator<void, number, void> };
const finish = (g: Generator<void, number, void>): void => {
  while (!g.next().done);
};
/** Run a drawing to its end (for callers that can afford it: tests, `startAt`). */
export function finishDrawing(d: Drawing): TrafficPath {
  for (;;) {
    const p = d.step();
    if (p) return p;
  }
}

/** Counts every try a path draw makes (for tests: a tick may make at most one). */
export const drawStats = { tries: 0 };

const P = LOOK.traffic.paths;
/**
 * Half the longest rocket: a rocket counts as a box (and a sphere) this big round its centre
 * when it is checked against the station's keep-out zones and solid parts.
 */
export const BODY_HALF = LONGEST_ROCKET / 2;
const rad = (d: number) => (d * Math.PI) / 180;
const SPEED_OF = () => LOOK.traffic.speed;
/** The first and last share of a path: the lift-off and landing, where the keep-out and a home rock are allowed. */
export const ENDS = P.ends;
/** The home deck's own post (banner, hologram, landmark) is passed up to this many ENDS windows from the pad: a pad on the rim stands within the post's radius, so its rocket is too, until it has climbed clear (two windows were measured enough for the pads' places now). */
export const STANDING_WINDOW = 2;
/** Inside those windows the station clearance may be this much less (see LOOK). */
export const HOME_SLACK = P.homeSlack;
const MARGIN = P.margin;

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

type End = { id: AsteroidId; pad: number } | { fixed: Vec3; normal?: Vec3 };

function endPoint(e: End, t: number, ctx: PathContext, out: Vec3): Vec3 {
  if ("fixed" in e) return out.copy(e.fixed);
  return padInto(e.id, e.pad, t, ctx.speed, ctx.growthOf(e.id), out);
}
function endNormal(e: End, t: number, out: Vec3): Vec3 {
  if ("fixed" in e) return e.normal ? out.copy(e.normal) : out.set(0, 1, 0);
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
  /** Least gap between the rocket's centre line and the home rock's real surface, off and on (rocketRadius is wanted). */
  surface: number;
  /** Least gap to the post a banner, hologram or landmark stands in, over every asteroid. */
  standing: number;
  /** Least gap to any rock's sphere (the home rock only outside the ends). */
  rock: number;
  /** Least distance to any camera. */
  camera: number;
  /** Least distance to the home asteroid's desk camera inside the lift-off and landing windows, among points within viewHalfAngle of its view axis. */
  homeCamera: number;
  /** Samples of the take-off and landing where the rocket (a cylinder of its reach) touches its pad's platform, tower or bay wall. */
  padHits: number;
  /** Samples where the rocket stands between the home desk camera and the robot, desk or screen. */
  hides: number;
  /** Largest turn between two samples, in degrees. */
  heading: number;
  /** How far out from the home rock the path reaches, measured from its surface. */
  reach: number;
  /** Sum of every shortfall against the rules; 0 means the path is clear. */
  violation: number;
};

const probe = new THREE.Box3();
const axisScratch = new THREE.Vector3();
/** The way a desk camera looks (which = 0: the third-person view, 1: the screen view): toward the screen, as a unit vector. */
export function deskAxisInto(
  id: AsteroidId,
  which: number,
  t: number,
  speed: number,
  out: Vec3,
): Vec3 {
  deckWorldInto(id, DESK_SPOT.screen, t, speed, out);
  deckWorldInto(id, which ? DESK_SPOT.screenCamera : DESK_SPOT.camera, t, speed, axisScratch);
  return out.sub(axisScratch).normalize();
}

const sights: Vec3[] = DESK_SIGHTS.map(() => new THREE.Vector3());
/** The robot, desk and screen's sight points in the world (they turn with the rock). */
export function deskSightsInto(id: AsteroidId, t: number, speed: number, out: Vec3[]): Vec3[] {
  for (let i = 0; i < DESK_SIGHTS.length; i++)
    deckWorldInto(id, DESK_SIGHTS[i]!, t, speed, out[i]!);
  return out;
}

/** The longest ambient rocket: the Post Office's hangars are checked for it. */
const AMBIENT_LENGTH = Math.max(...AMBIENT_STYLES.map((s) => s.length));
/** Seconds after lift-off and before touchdown that the pad's geometry is checked (at least), and its step. */
const PAD_CHECK = { span: 4.5, step: 0.25 };

/** How many seconds after lift-off, and before touchdown, `padHits` checks: at least up to where `measure` checks the rock instead (2 * ENDS of the path). */
export const padCheckSpan = (path: TrafficPath): number =>
  Math.max(PAD_CHECK.span, 2 * ENDS * path.seconds + PAD_CHECK.step);

/** The rocket a path flies from or to its home pad: its length and its real outline (reach at seven stations, tail to nose). */
function homeRocket(path: TrafficPath): { length: number; profile: readonly number[] } {
  const own = rocketIdOf(path);
  return {
    length: own ? ROCKET_STYLES[own].length : AMBIENT_LENGTH,
    profile: P.rocketProfile[own ?? "ambient"],
  };
}

/** The asteroid whose own rocket flies the path (a return, a visit out, or the way home), if any. */
export function rocketIdOf(path: TrafficPath): AsteroidId | undefined {
  if (path.kind === "return" || path.kind === "visit") return path.home;
  if (path.kind === "leave") return path.dest;
  return undefined;
}
/** Where the path ends: its destination asteroid and pad, or the home pad it started from. */
export const endPadOf = (path: TrafficPath): { id: AsteroidId; pad: number } => ({
  id: (path.dest ?? path.home)!,
  pad: path.dest ? (path.destPad ?? 0) : path.homePad,
});

/**
 * The pose of the rocket on its home path `elapsed` seconds in, exactly as it is drawn
 * (rocketPose.flightPose in the real world, with the same ends flagged for the whole flight as
 * Traffic.tsx does), for the checks that look at the take-off and landing.
 */
export function homePoseRunner(path: TrafficPath, ctx: PathContext, length: number) {
  const { start: hasStart, end: hasEnd } = padEndsOf(path);
  const stop = endPadOf(path);
  const env: PoseEnv = {
    padLive: (e, t, out) =>
      e === "start"
        ? padInto(path.home!, path.homePad, t, ctx.speed, ctx.growthOf(path.home!), out)
        : padInto(stop.id, stop.pad, t, ctx.speed, ctx.growthOf(stop.id), out),
    padUp: (e, t, out) =>
      e === "start"
        ? padNormalInto(path.home!, path.homePad, t, out)
        : padNormalInto(stop.id, stop.pad, t, out),
  };
  const st: PoseState = { flipSet: false, flipAxis: new THREE.Vector3() };
  const tmp = poseTmp();
  const out: PoseOut = { p: new THREE.Vector3(), h: new THREE.Vector3(), heat: 0, phase: "flight" };
  return (elapsed: number): PoseOut => {
    st.flipSet = false;
    return flightPose(
      path,
      elapsed,
      path.t0 + elapsed,
      length,
      hasStart,
      hasEnd,
      env,
      st,
      tmp,
      out,
    );
  };
}

/**
 * How many samples of the take-off and landing have the rocket (a stack of discs of its real
 * outline along its length, standing along the pose `rocketPose` gives) touching its home pad:
 * the platform deck or a gantry tower, or a hangar's cradle, deck, mouth, struts or chains. The
 * pad's own frame comes from padPoints (spin and growth taken out). The window runs from the
 * pad to at least the point where `measure` starts to check the rock instead (2 * ENDS), so no
 * part of the flight is left unchecked. `length` and `profile` default to the rocket the path flies.
 */
export function padHits(
  path: TrafficPath,
  ctx: PathContext,
  profile: readonly number[] = homeRocket(path).profile,
  length = homeRocket(path).length,
): number {
  if (!path.home) return 0;
  const { start: hasStart, end: hasEnd } = padEndsOf(path);
  const pose = homePoseRunner(path, ctx, length);
  const q = new THREE.Vector3();
  const axis: Vec3[] = Array.from({ length: 7 }, () => new THREE.Vector3());
  const local = new THREE.Vector3();
  const along = new THREE.Vector3();
  const span = padCheckSpan(path);
  const stop = endPadOf(path);
  // Each end with a pad is checked against that pad's own geometry (a visit lands on another asteroid's bay).
  const sides = [
    ...(hasStart ? [{ id: path.home, pad: path.homePad, end: false }] : []),
    ...(hasEnd ? [{ id: stop.id, pad: stop.pad, end: true }] : []),
  ];
  let hits = 0;
  for (const side of sides) {
    const geom = padGeometryOf(side.id, side.pad);
    const g = ctx.growthOf(side.id);
    // Local lengths are in deck units (growth taken out); so is the reach.
    const scaled = profile.map((r) => r / g);
    for (let e = 0; e <= span; e += PAD_CHECK.step) {
      const elapsed = side.end ? path.seconds - e : e;
      const o = pose(elapsed);
      const t = path.t0 + elapsed;
      // The rocket's axis, tail to nose, in the pad's own frame.
      for (let k = 0; k < axis.length; k++) {
        along.copy(o.h).multiplyScalar((k / (axis.length - 1) - 0.5) * length);
        q.copy(o.p).add(along);
        axis[k]!.copy(padLocalInto(side.id, side.pad, q, t, ctx.speed, g, local));
      }
      if (rocketHitsPad(geom, axis, scaled) !== null) hits++;
    }
  }
  return hits;
}

/**
 * How many samples of the whole flight have the rocket (as drawn, along its length) standing
 * between the home desk camera and the robot, the desk or the screen.
 */
function hidesCount(
  path: TrafficPath,
  ctx: PathContext,
  n: number,
  id: AsteroidId = path.home!,
  from = 0,
  to = n,
): number {
  const { length, profile } = homeRocket(path);
  const pose = homePoseRunner(path, ctx, length);
  const view = new THREE.Vector3();
  const q = new THREE.Vector3();
  let hides = 0;
  for (let i = from; i <= to; i++) {
    const elapsed = (i / n) * path.seconds;
    const t = path.t0 + elapsed;
    const o = pose(elapsed);
    deskSightsInto(id, t, ctx.speed, sights);
    deckWorldInto(id, DESK_SPOT.camera, t, ctx.speed, view);
    for (let k = 0; k < profile.length; k++) {
      q.copy(o.h)
        .multiplyScalar((k / (profile.length - 1) - 0.5) * length)
        .add(o.p);
      if (hidesDesk(view, sights, q, profile[k]!)) {
        hides++;
        break;
      }
    }
  }
  return hides;
}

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
    surface: Infinity,
    padHits: 0,
    hides: 0,
    standing: Infinity,
    rock: Infinity,
    camera: Infinity,
    heading: 0,
    reach: 0,
    violation: 0,
  };
  let intruded = 0;
  let homeShort = 0;
  const rocketId = rocketIdOf(path);
  const reachOf = rocketId ? P.rocketRadius[rocketId] : P.rocketRadius.ambient;
  // A visit or homecoming has a home rock at each end: each is exempt (sphere test, post, own camera) near its own end only.
  const stop = endPadOf(path);
  const twoEnds = path.dest !== undefined;
  const homeEnd = (id: string, u: number, w: number): boolean =>
    twoEnds
      ? (id === path.home && u < w) || (id === stop.id && u > 1 - w)
      : id === path.home && (u < w || u > 1 - w);
  let stationShort = 0;
  let featureShort = 0;
  const grown = new THREE.Vector3();
  let surfaceShort = 0;
  const foot = new THREE.Vector3();
  const axis = new THREE.Vector3();
  const view = new THREE.Vector3();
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
    // Near a visitor bay (behind the robot, among the surface features) the rocket keeps clear of them.
    // (A flight that docks at the Vault has only its start bay to keep clear of.)
    if ((twoEnds || path.docks) && (u < 4 * ENDS || (twoEnds && u > 1 - 4 * ENDS))) {
      const e = u < 0.5 ? { id: path.home!, pad: path.homePad } : stop;
      if (e.pad >= 1 && e.id !== "mail") {
        const g = ctx.growthOf(e.id);
        worldToGrownInto(e.id, p, t, ctx.speed, g, grown);
        const reach = reachOf / g;
        for (const f of featureColumns(e.id)) {
          if (grown.y < f.y0 - reach || grown.y > f.y1 + reach) continue;
          const room = Math.hypot(grown.x - f.x, grown.z - f.z) - f.r - reach - 0.1;
          featureShort = Math.max(featureShort, -room * g);
        }
      }
    }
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
      // The tallest thing standing on the deck (banner, hologram, landmark), a vertical post.
      deckTopInto(id, t, ctx.speed, foot);
      const post = Math.hypot(
        p.x - foot.x,
        p.z - foot.z,
        p.y - THREE.MathUtils.clamp(p.y, foot.y, foot.y + P.standingHeight),
      );
      // (Beside its own pad the rocket is within a deck's width of its post, as the pad is.)
      if (!homeEnd(id, u, STANDING_WINDOW * ENDS)) {
        m.standing = Math.min(m.standing, post - P.standingRadius);
      }
      if (id === path.home || id === path.dest) {
        m.reach = Math.max(m.reach, out);
        // The home rock is not a sphere, so its own surface model decides, not the bounding
        // sphere. Off and on, the rocket's centre line stays outside the surface by the
        // rocket's own radius; clear of the pad it keeps the full rockClear.
        if (i > 0 && i < n) {
          const gap = surfaceGap(id, p, t, ctx.speed, g);
          m.surface = Math.min(m.surface, gap);
          // Clear of the pad the rocket's reach stays off the rock; near the pad it is the pad's own
          // geometry that is checked (below), against the rocket as it really stands and rises.
          if (u >= 2 * ENDS && u <= 1 - 2 * ENDS) {
            surfaceShort = Math.max(surfaceShort, reachOf - gap);
            m.rock = Math.min(m.rock, gap);
          }
        }
        continue;
      }
      m.rock = Math.min(m.rock, out);
    }
    const cams = trafficCameras(t, ctx.speed, ctx.growthOf);
    for (let k = 0; k < cams.length; k++) {
      const owner = k < 2 * ASTEROIDS.length ? (ASTEROIDS[k >> 1]!.id as AsteroidId) : null;
      const d = p.distanceTo(cams[k]!);
      if (owner && homeEnd(owner, u, 2 * ENDS)) {
        // Beside its own pad the rocket may be nearer the desk camera than cameraGap, but only
        // behind or beside the camera: more than viewHalfAngle off its view axis.
        deskAxisInto(owner, k & 1, t, ctx.speed, axis);
        const off =
          (Math.acos(
            THREE.MathUtils.clamp(axis.dot(view.copy(p).sub(cams[k]!).normalize()), -1, 1),
          ) *
            180) /
          Math.PI;
        if (off <= P.viewHalfAngle) {
          m.homeCamera = Math.min(m.homeCamera, d);
          homeShort = Math.max(homeShort, LOOK.traffic.cameraGap - d);
        }
        continue;
      }
      m.camera = Math.min(m.camera, d);
    }
    for (const cam of ctx.cameras) m.camera = Math.min(m.camera, p.distanceTo(cam));
  }
  if (path.home) {
    m.padHits = padHits(path, ctx);
    // The rocket is never between the home desk's camera and the robot, desk or screen.
    if (twoEnds) {
      m.hides =
        hidesCount(path, ctx, n, path.home, 0, n >> 1) +
        hidesCount(path, ctx, n, stop.id, (n >> 1) + 1, n);
    } else m.hides = hidesCount(path, ctx, n);
  }
  m.violation =
    intruded * 2 +
    Math.max(0, LOOK.traffic.rockClear + MARGIN - m.rock) * 4 +
    Math.max(0, LOOK.traffic.cameraGap + MARGIN - m.camera) * 4 +
    Math.max(0, m.heading - (path.kind === "return" ? P.returnHeadingLimit : P.headingLimit)) * 2 +
    featureShort * 4 +
    Math.max(0, surfaceShort) * 6 +
    Math.max(0, LOOK.traffic.rockClear + MARGIN - m.standing) * 4 +
    Math.max(0, stationShort) * 4 +
    Math.max(0, homeShort) * 4 +
    m.padHits * 3 +
    m.hides * 3;
  return m;
}

// ---------------------------------------------------------------- ambient traffic

const TOP: End = { fixed: STATION_TOP_PAD };
// The Post Office's own pad (0) is a platform in front of its desk; the two launch bays in its
// flank (1 and 2) are the terminal.
const OFFICE: End[] = [
  { id: "mail", pad: 1 },
  { id: "mail", pad: 2 },
];

/** n fresh vectors, typed as defined. */
const vectors = (
  n: number,
): Vec3[] & [Vec3, Vec3, Vec3, Vec3, Vec3, Vec3, Vec3, Vec3, Vec3, Vec3, Vec3, Vec3, Vec3] =>
  Array.from({ length: n }, () => new THREE.Vector3()) as never;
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
  return best < LOOK.traffic.cameraGap + P.awayReach ? out : out.set(0, 0, 0);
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

/** Bring unit vector `dir` within `maxDeg` of unit vector `up` (a rocket leaves straight out of its pad). */
function coneLimit(dir: Vec3, up: Vec3, maxDeg: number, tmp: Vec3): Vec3 {
  dir.normalize();
  const cos = dir.dot(up);
  const max = rad(maxDeg);
  if (cos >= Math.cos(max)) return dir;
  tmp.copy(dir).addScaledVector(up, -cos);
  if (tmp.lengthSq() < 1e-9) tmp.set(-up.z, 0, up.x);
  tmp.normalize();
  return dir.copy(up).multiplyScalar(Math.cos(max)).addScaledVector(tmp, Math.sin(max));
}

/** Add a random unit-ish jitter of size `s`. */
const jitter = (rng: () => number, s: number, out: Vec3): Vec3 =>
  out.set((rng() - 0.5) * 2 * s, (rng() - 0.5) * 2 * s, (rng() - 0.5) * 2 * s);

/**
 * One calm passage between the station's launch points (the Post Office's two flank pads and
 * the pad on top of the station) and a point far out, starting at `t`: outbound or inbound.
 * The far bearing steps round the compass by the golden angle with the seed, so consecutive
 * seeds never leave the same way. The pad end leaves and lands within LOOK's coneDeg of
 * straight out of the pad, so a rocket parked there is not turned at launch.
 */
export function ambientPath(
  seed: number,
  t: number,
  ctx: PathContext,
  want?: AmbientWant,
): TrafficPath {
  return finishDrawing(ambientDrawing(seed, t, ctx, want));
}

/**
 * The same draw as `ambientPath`, one try per `step()` (it returns the path on the step that
 * finishes, null before), so a frame never pays for a whole draw.
 */
/** Which of the three ambient spots (0 and 1: the Post Office's hangars, 2: the station's top pad) and which way: the schedule decides, from which spots hold a rocket. */
export type AmbientWant = { spot: 0 | 1 | 2; outbound: boolean };
export function ambientDrawing(
  seed: number,
  t: number,
  ctx: PathContext,
  want?: AmbientWant,
): Drawing {
  const rng = mulberry32(seed * 7919 + 13);
  const candidates = [OFFICE[0]!, OFFICE[1]!, TOP];
  const first = want ? candidates[want.spot]! : candidates[Math.floor(rng() * 3)]!;
  const outbound = want ? want.outbound : rng() < 0.5;
  const bearing = rad(seed * 137.508 + (rng() - 0.5) * 16);
  // A Post Office pad that faces away from where the rocket is going (it turns with its rock)
  // would need a U-turn, so the pads are tried best-facing first (the station's top pad always
  // faces up); the first pick leads unless it faces away. The first one that comes out clear is used.
  const facing = (e: End): number => {
    if ("fixed" in e) return 1;
    const pad = padInto(
      e.id,
      e.pad,
      t + P.facingLook,
      ctx.speed,
      ctx.growthOf(e.id),
      new THREE.Vector3(),
    );
    const nrm = padNormalInto(e.id, e.pad, t + P.facingLook, new THREE.Vector3());
    const toFar = new THREE.Vector3(
      Math.cos(bearing) * 90 - pad.x,
      0,
      Math.sin(bearing) * 90 - pad.z,
    ).normalize();
    return nrm.setY(0).normalize().dot(toFar);
  };
  const order = want
    ? [first]
    : [first, ...candidates.filter((e) => e !== first)].sort(
        (x, y) => Number(facing(y) >= P.facingMin) - Number(facing(x) >= P.facingMin),
      );
  let best: { path: TrafficPath; v: number } | null = null;
  let idx = 0;
  let cur: Steps | null = null;
  return {
    step() {
      cur ??= ambientVia(seed, t, ctx, order[idx]!, outbound, bearing);
      const r = cur.steps.next();
      if (!r.done) return null;
      if (!best || r.value < best.v) best = { path: cur.path, v: r.value };
      cur = null;
      idx++;
      return r.value === 0 || idx >= order.length ? best.path : null;
    },
  };
}

/** One ambient passage through a given station pad (see `ambientPath`). */
function ambientVia(
  seed: number,
  t: number,
  ctx: PathContext,
  station: End,
  outbound: boolean,
  bearing: number,
): Steps {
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
  const [from, to, n, up, tmp, tmp2] = vectors(6);
  // The random draws are fixed per seed; `redraw` (a new start time) reuses the same stream.
  const draw = function* (t0: number): Generator<void, number, void> {
    const r = mulberry32(seed * 104729 + 7);
    const farPoint = (far as { fixed: Vec3 }).fixed;
    let best: Saved | null = null;
    for (let k = 0; k < P.tries; k++) {
      drawStats.tries++;
      const D = P.farRange[0] + r() * (P.farRange[1] - P.farRange[0]);
      // Traffic for the pad on top of the station comes and goes above the ring plane.
      const y = (r() < 0.5 && station !== TOP ? -1 : 1) * (P.heightBase + r() * P.heightRange);
      // Later tries turn the far end up to bearingSwing either way, if the first bearing is awkward.
      const swing = rad(Math.min(P.bearingSwing, Math.max(0, k - 1) * 10) * (k % 2 ? 1 : -1));
      farPoint.set(Math.cos(bearing + swing) * D, y, Math.sin(bearing + swing) * D);
      const [q1, q2] = [P.armBase + r() * P.armExtra, P.armBase + r() * P.armExtra];
      const lead = P.leadBase + r() * P.leadRange;
      const r2 = r();
      // Later tries climb higher, over whatever the first ones met on the ring.
      const climb = Math.sign(y) * (P.climbBase + k * P.climbPerTry + r() * P.climbRandom);
      const jv = jitter(r, r() * P.jitterRandom + k * P.jitterPerTry, new THREE.Vector3());
      // The pad end's direction: the Post Office's pad leans away from the desk camera beside
      // it and toward where it is going; the station's heads for the hole through the ring
      // (along its axis, on the side the far end is on). Both stay inside the cone round the
      // pad's own up.
      const padArm = (e: End, time: number, toward: Vec3): Vec3 => {
        endNormal(e, time, up);
        n.copy(up);
        if ("fixed" in e) {
          // Straight up, tilted a little away from the ring's plane (the pad is to one side
          // of it) so the climb never drifts toward the tube.
          const away = Math.sign(e.fixed.dot(RING_AXIS)) || 1;
          n.addScaledVector(RING_AXIS, away * Math.tan(rad(P.coneDeg * 0.8))).normalize();
        } else {
          leanToward(n, awayFromDesk(e.id, e.pad, time, ctx, tmp), k * 0.5);
          leanToward(n, tmp.copy(toward), lead);
          // Odd tries tip the take-off up or down inside the cone, away from what the others met.
          n.y += (k % 4 < 2 ? 1 : -1) * (k % 2) * 0.4;
          n.normalize();
        }
        return coneLimit(n, up, P.coneDeg, tmp2);
      };
      let seconds = 12;
      for (let it = 0; it < 3; it++) {
        endPoint(a, t0, ctx, from);
        endPoint(b, t0 + seconds, ctx, to);
        const chord = from.distanceTo(to);
        // Odd tries use a much longer arm, a wider turn for a take-off that points away from where it is going.
        const short = (P.shortArmBase + r2 * P.shortArmExtra) * chord;
        const [k1, k2] = [
          k % 2 && station !== TOP ? short : q1 * chord,
          k % 2 && station !== TOP ? short : q2 * chord,
        ];

        if (outbound) {
          padArm(a, t0, tmp.copy(to).sub(from).normalize());
          c1.copy(from).addScaledVector(n, k1);
          c2.copy(to).addScaledVector(tmp.copy(from).sub(to).normalize(), k2);
          c2.add(jv);
          c2.y += climb * 0.7;
        } else {
          padArm(b, t0 + seconds, tmp.copy(from).sub(to).normalize());
          c2.copy(to).addScaledVector(n, k2);
          c1.copy(from).addScaledVector(tmp.copy(to).sub(from).normalize(), k1);
          c1.add(jv);
          c1.y += climb;
        }
        fill(path, t0, seconds, c1, c2);
        seconds = arcLength(path) / SPEED_OF();
      }
      // The ends have settled: set the offsets once more against the final length.
      fill(path, t0, seconds, c1, c2);
      const v = measure(path, ctx).violation;
      if (!best || v < best.v) best = save(path, v, farPoint);
      if (v === 0) break;
      yield; // one try per step: the caller spreads a draw across frames
    }
    restore(path, best!, farPoint);
    return best!.v;
  };
  path.redraw = (t0) => finish(draw(t0));
  return { path, steps: draw(t) };
}

// ---------------------------------------------------------------- the data rocket's return

/**
 * A loop out from the asteroid's own pad and back to it: out along the pad's normal 18 to 26
 * from the rock, across and home, in 12 to 22 seconds, starting at `t0`. It leaves and lands
 * within LOOK's coneDeg of straight out of the pad. (`startAt` draws it again for a new start.)
 */
export function returnPath(
  id: AsteroidId,
  seed: number,
  t0: number,
  ctx: PathContext,
): TrafficPath {
  return finishDrawing(returnDrawing(id, seed, t0, ctx));
}

/** `returnPath`, one try per `step()` (see `ambientDrawing`). */
export function returnDrawing(id: AsteroidId, seed: number, t0: number, ctx: PathContext): Drawing {
  // A return loop leaves and lands on the asteroid's own pad (the layout's pad).
  let best: { path: TrafficPath; v: number } | null = null;
  let pad = 0;
  let cur: Steps | null = null;
  const pads = 1;
  return {
    step() {
      cur ??= returnVia(id, pad, seed, t0, ctx);
      const r = cur.steps.next();
      if (!r.done) return null;
      if (!best || r.value < best.v) best = { path: cur.path, v: r.value };
      cur = null;
      pad++;
      return r.value === 0 || pad >= pads ? best.path : null;
    },
  };
}

function returnVia(id: AsteroidId, pad: number, seed: number, t0: number, ctx: PathContext): Steps {
  const end: End = { id, pad };
  const path = newPath("return", end, end, ctx, id, pad);
  const [c1, c2, from, to, nA, nB, upA, upB, side, tmp, tmp2, sA, sB] = vectors(13);
  const draw = function* (start: number): Generator<void, number, void> {
    const r = mulberry32(seed * 15485863 + 3);
    let best: Saved | null = null;
    for (let k = 0; k < P.returnTries; k++) {
      drawStats.tries++;
      const reach = P.returnReach[0] + r() * (P.returnReach[1] - P.returnReach[0]);
      const lean = P.loopLeanBase + r() * P.loopLeanRange;
      const L = (reach + 1) / 0.72;
      // Later tries tilt the loop up or down, away from whatever the first ones met.
      const swirl = (r() - 0.5) * P.swirl;
      const tilt = (k % 2 ? -1 : 1) * (P.tiltBase + P.tiltPerTry * k + r() * P.tiltRandom);
      // `seconds` is the cruise time (returnSeconds); the slow start of the climb adds startLagSec to the flight.
      let seconds = (P.returnSeconds[0] + P.returnSeconds[1]) / 2;
      for (let it = 0; it < 3; it++) {
        endPoint(end, start, ctx, from);
        endPoint(end, start + seconds + startLagSec, ctx, to);
        endNormal(end, start, upA);
        endNormal(end, start + seconds + startLagSec, upB);
        nA.copy(upA);
        nB.copy(upB);
        // Later tries lean further from the desk camera beside the pad.
        const away = Math.min((k % 2) * k * P.awayPerTry, P.awayMax);
        leanToward(nA, awayFromDesk(id, pad, start, ctx, tmp), away);
        leanToward(nB, awayFromDesk(id, pad, start + seconds + startLagSec, ctx, tmp), away);
        // Turn the loop sideways round the pad's normal, and tilt it.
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
        // (Even tries spread the arms for all the cone allows; odd tries let the tilt lead.)
        const spread = k % 2 ? lean : lean * 6;
        // When the pad has turned between take-off and landing, the arms already lean toward
        // or away from each other; push them apart along that turn.
        sA.copy(upA).sub(upB);
        sA.addScaledVector(upA, -sA.dot(upA));
        sB.copy(upB).sub(upA);
        sB.addScaledVector(upB, -sB.dot(upB));
        if (sA.length() < 0.05 || sB.length() < 0.05) {
          sA.copy(side);
          sB.copy(side).negate();
        }
        nA.addScaledVector(sA.normalize(), spread);
        nB.addScaledVector(sB.normalize(), spread);
        coneLimit(nA, upA, P.coneDeg, tmp2);
        coneLimit(nB, upB, P.coneDeg, tmp2);
        c1.copy(from).addScaledVector(nA, L);
        c2.copy(to).addScaledVector(nB, L);
        fill(path, start, seconds + startLagSec, c1, c2);
        seconds = THREE.MathUtils.clamp(
          arcLength(path) / SPEED_OF(),
          P.returnSeconds[0],
          P.returnSeconds[1],
        );
      }
      fill(path, start, seconds + startLagSec, c1, c2);
      const m = measure(path, ctx);
      const reachMiss = Math.max(0, P.returnReach[0] - 1 - m.reach, m.reach - P.returnReach[1] - 1);
      const v = m.violation + reachMiss * 2;
      if (!best || v < best.v) best = save(path, v);
      if (v === 0) break;
      yield;
    }
    restore(path, best!);
    return best!.v;
  };
  path.redraw = (t) => finish(draw(t));
  return { path, steps: draw(t0) };
}

// ---------------------------------------------------------------- visits

/**
 * A visit: the asteroid's own rocket from its pad to another asteroid's visitor bay (pad 1), leaving and
 * landing within LOOK's coneDeg of straight out of the pad and bay. Same poses, hold and eased climb as a
 * return flight; its length is the arc at cruise speed (plus the slow start's lag).
 */
export function visitPath(
  from: AsteroidId,
  to: AsteroidId,
  seed: number,
  t0: number,
  ctx: PathContext,
): TrafficPath {
  return finishDrawing(visitDrawing(from, to, seed, t0, ctx));
}
/** `visitPath`, one try per `step()`. */
export function visitDrawing(
  from: AsteroidId,
  to: AsteroidId,
  seed: number,
  t0: number,
  ctx: PathContext,
): Drawing {
  return tripDrawing("visit", { id: from, pad: 0 }, { id: to, pad: 1 }, seed, t0, ctx);
}
/** The way home: a rocket parked in `host`'s bay flies to its own pad at `own`. The take-off is at the usual pace. */
export function leavePath(
  host: AsteroidId,
  own: AsteroidId,
  seed: number,
  t0: number,
  ctx: PathContext,
): TrafficPath {
  return finishDrawing(leaveDrawing(host, own, seed, t0, ctx));
}
export function leaveDrawing(
  host: AsteroidId,
  own: AsteroidId,
  seed: number,
  t0: number,
  ctx: PathContext,
): Drawing {
  return tripDrawing("leave", { id: host, pad: 1 }, { id: own, pad: 0 }, seed, t0, ctx);
}

type Stop = { id: AsteroidId; pad: number };
/** A trip between two pads or bays: a visit, the way home, or a data rocket's flight (see `dataPaths.ts`). One try per `step()`. */
export function tripDrawing(
  kind: "visit" | "leave" | "data",
  a: Stop,
  b: Stop | "vault",
  seed: number,
  t0: number,
  ctx: PathContext,
): Drawing {
  let cur: Steps | null = null;
  return {
    step() {
      cur ??= tripVia(kind, a, b, seed, t0, ctx);
      const r = cur.steps.next();
      if (!r.done) return null;
      return cur.path;
    },
  };
}

/** The Vault's dock port as the far end of a data flight: the point in front of its mouth, and the way out of the mouth (the approach's arm lies along it). */
const VAULT_END: End = { fixed: VAULT_DOCK, normal: VAULT_PORT.axis.clone().negate() };

function tripVia(
  kind: "visit" | "leave" | "data",
  a: Stop,
  b: Stop | "vault",
  seed: number,
  t0: number,
  ctx: PathContext,
): Steps {
  const dock = b === "vault";
  const bEnd: End = dock ? VAULT_END : b;
  const path = newPath(kind, a, bEnd, ctx, a.id, a.pad);
  if (dock) path.docks = true;
  else {
    path.dest = b.id;
    path.destPad = b.pad;
  }
  const lag = kind === "visit" ? startLagSec : 0;
  const [c1, c2, from, to, nA, nB, upA, upB, tmp, tmp2, side, chord] = vectors(12);
  const draw = function* (start: number): Generator<void, number, void> {
    const r = mulberry32(seed * 49979687 + 17);
    let best: Saved | null = null;
    for (let k = 0; k < (dock ? P.dockTries : P.visitTries); k++) {
      drawStats.tries++;
      const arms = dock ? P.dockArm : P.visitArm;
      const armA = arms[0] + r() * arms[1];
      const armB = dock ? P.dockIn[0] + r() * P.dockIn[1] : arms[0] + r() * arms[1];
      const lead = P.leadBase + r() * P.leadRange;
      // Later tries lift the middle up or down and bow it sideways, away from whatever the first ones met.
      const lift =
        (k % 2 ? -1 : 1) * (k === 0 ? 0 : P.visitLift[0] + k * P.visitLift[1] * 0.5 + r() * 2);
      const bow = (r() - 0.5) * 2 * P.visitBow * Math.min(1, k / 6);
      let seconds = 15;
      for (let it = 0; it < 3; it++) {
        endPoint(a, start, ctx, from);
        endPoint(bEnd, start + seconds + lag, ctx, to);
        endNormal(a, start, upA);
        endNormal(bEnd, start + seconds + lag, upB);
        chord.copy(to).sub(from);
        const len = chord.length();
        chord.divideScalar(len || 1);
        side.set(-chord.z, 0, chord.x).normalize();
        nA.copy(upA);
        nB.copy(upB);
        leanToward(
          nA,
          awayFromDesk(a.id, a.pad, start, ctx, tmp),
          (k % 2) * k * P.awayPerTry * 0.3,
        );
        leanToward(nA, tmp.copy(chord), lead);
        // The dock port is approached along its own axis, with no lean, lift or bow at that end.
        if (!dock) {
          leanToward(
            nB,
            awayFromDesk(b.id, b.pad, start + seconds + lag, ctx, tmp),
            (k % 2) * k * P.awayPerTry * 0.3,
          );
          leanToward(nB, tmp.copy(chord).negate(), lead);
        }
        // The lift and the sideways bow bend the arms; the cone is applied last, so both ends still leave within it.
        for (const [arm, n, up, c, e] of [
          [armA, nA, upA, c1, from],
          [armB, nB, upB, c2, to],
        ] as const) {
          if (dock && n === nB) {
            // Straight out of the port's mouth, `arm` scene units.
            c.copy(e).addScaledVector(up, arm);
            continue;
          }
          n.multiplyScalar(arm * len);
          n.y += lift;
          n.addScaledVector(side, bow);
          const mag = n.length();
          coneLimit(n.divideScalar(mag || 1), up, P.coneDeg - 3, tmp2);
          c.copy(e).addScaledVector(n, mag);
        }
        fill(path, start, seconds + lag, c1, c2);
        seconds = THREE.MathUtils.clamp(
          arcLength(path) / SPEED_OF(),
          P.visitSeconds[0],
          P.visitSeconds[1],
        );
      }
      fill(path, start, seconds + lag, c1, c2);
      const v = measure(path, ctx).violation;
      if (!best || v < best.v) best = save(path, v);
      if (v === 0) break;
      yield;
    }
    restore(path, best!);
    return best!.v;
  };
  path.redraw = (t) => finish(draw(t));
  return { path, steps: draw(t0) };
}

/**
 * A calm passage from an asteroid's pad or bay out of the belt (an outbound path from any pad, not
 * only the Post Office's), leaving within LOOK's coneDeg of the pad's own up. The far bearing is
 * tried along the way the pad faces first, then straight out from the station; the first that comes
 * out clear is used, otherwise the best. One try per `step()`.
 */
export function outboundDrawing(from: Stop, seed: number, t0: number, ctx: PathContext): Drawing {
  const rng = mulberry32(seed * 7919 + 29);
  const pad = padInto(from.id, from.pad, t0, ctx.speed, ctx.growthOf(from.id), new THREE.Vector3());
  const nrm = padNormalInto(from.id, from.pad, t0, new THREE.Vector3());
  const facing = Math.atan2(nrm.z, nrm.x);
  const radial = Math.atan2(pad.z, pad.x);
  const jit = () => rad((rng() - 0.5) * 24);
  const bearings = [
    facing + jit(),
    radial + jit(),
    facing + rad(50),
    facing - rad(50),
    radial + jit(),
  ];
  let best: { path: TrafficPath; v: number } | null = null;
  let idx = 0;
  let cur: Steps | null = null;
  return {
    step() {
      cur ??= ambientVia(seed, t0, ctx, { id: from.id, pad: from.pad }, true, bearings[idx]!);
      const r = cur.steps.next();
      if (!r.done) return null;
      if (!best || r.value < best.v) best = { path: cur.path, v: r.value };
      cur = null;
      idx++;
      return r.value === 0 || idx >= bearings.length ? best.path : null;
    },
  };
}

/** Start the path at `t0`: it is drawn again for that moment. Allocates; call it once per flight. */
export function startAt(path: TrafficPath, t0: number): void {
  path.redraw(t0);
}

/**
 * Move a path's start to `t0` without drawing it again: its ends follow the moving pads, so
 * it still joins them; only its clearance may drift. Allocates nothing; for a path drawn a
 * little ahead of the moment it flies.
 */
export function shiftStart(path: TrafficPath, t0: number): void {
  path.t0 = t0;
  (path as unknown as { forget?: () => void }).forget?.();
}

// Orbit helper re-exported for tests that place asteroids themselves.
export { orbitPosition };
