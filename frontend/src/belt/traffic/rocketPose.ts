// Where a rocket's centre is, and which way its nose points, while it is in the air: the
// path's curve, blended into the pad's own frame at both ends (it stands on the pad and leaves
// along its up; it comes down tail first and settles on it). Pure (three.js maths only), shared
// by Traffic.tsx, which draws the rocket there, and the path checks, which keep that very
// rocket clear of the pad's platform or bay walls.
import * as THREE from "three";

import { LOOK } from "../look.ts";
import { ease } from "./flightEase.ts";
import { headingAt, pointAt, type PathKind, type TrafficPath } from "./trafficPaths.ts";

type Vec3 = THREE.Vector3;
const T = LOOK.traffic;

export const smooth01 = (x: number): number => {
  const k = x <= 0 ? 0 : x >= 1 ? 1 : x;
  return k * k * (3 - 2 * k);
};

/**
 * Which ends of a flight have a pad: an outbound rocket stands on one at the start, an inbound one
 * settles on one at the end, a return does both, and a data rocket flies between buildings' pads,
 * so it does both. The one rule for the drawing and for every check of the poses.
 */
export function padEnds(kind: PathKind): { start: boolean; end: boolean } {
  return { start: kind !== "inbound", end: kind !== "outbound" };
}

/** The pads' live positions and ups, at time t (the rocket's resting point and the pad's normal). */
export type PoseEnv = {
  padLive(end: "start" | "end", t: number, out: Vec3): Vec3;
  padUp(end: "start" | "end", t: number, out: Vec3): Vec3;
};
/** What the landing flip remembers across frames. */
export type PoseState = { flipSet: boolean; flipAxis: Vec3 };
export type PoseTmp = { live: Vec3; n: Vec3; d: Vec3; back: Vec3 };
export type PoseOut = { p: Vec3; h: Vec3; heat: number; phase: "flight" | "liftoff" | "landing" };

export const poseTmp = (): PoseTmp => ({
  live: new THREE.Vector3(),
  n: new THREE.Vector3(),
  d: new THREE.Vector3(),
  back: new THREE.Vector3(),
});

/**
 * A data rocket starts inside its source bay's hangar and rolls out onto the deck during the engine-lit
 * hold (it is never scaled up from nothing): the share of the roll-out still to go (1 inside, 0 on the deck).
 */
export const rollOutLeft = (kind: PathKind, elapsed: number): number =>
  kind === "data" ? 1 - smooth01(elapsed / T.holdSec) : 0;

/** Seconds into the climb: zero while the rocket idles on its pad (holdSec), then the time since. */
export const liftTime = (elapsed: number, hasStart: boolean): number =>
  hasStart ? Math.max(0, elapsed - T.holdSec) : elapsed;

/** Own-asteroid take-offs only (a return, or a visit leaving its own pad): the others (ambient flights, a visitor leaving a bay) leave at the usual pace. */
const slowStart = (path: TrafficPath, hasStart: boolean): number =>
  hasStart && (path.kind === "return" || path.kind === "visit") ? T.startEaseSec : 0;
const slowLag = (path: TrafficPath, hasStart: boolean): number => slowStart(path, hasStart) / 2;
/**
 * The slow start puts the climb's clock this far behind; a return path's `seconds` includes it
 * (see returnPath), so cruise and landing run at the pace they had without the slow start.
 */
export const startLagSec = T.startEaseSec / 2;

/** `liftTime`, run up from rest over startEaseSec for an own-asteroid take-off. */
export function climbClock(path: TrafficPath, elapsed: number, hasStart: boolean): number {
  const lift = liftTime(elapsed, hasStart);
  const k = slowStart(path, hasStart);
  if (k <= 0) return lift;
  return lift < k ? (lift * lift) / (2 * k) : lift - k / 2;
}

/**
 * Slide the point `p` toward the pad's axis (the line through `pad` along `up`) by the share
 * `w`: near the pad a rocket rises and settles straight along its up, clear of the gantry.
 */
function alignToAxis(p: Vec3, pad: Vec3, up: Vec3, w: number, tmp: Vec3): void {
  tmp.copy(p).sub(pad);
  tmp.addScaledVector(up, -tmp.dot(up));
  p.addScaledVector(tmp, -w);
}

/**
 * The pose `elapsed` seconds into a flight, at scene time `t`, of a rocket of length `L`.
 * `out.p` is the centre; `out.h` the unit nose direction. Allocates nothing.
 */
export function flightPose(
  path: TrafficPath,
  elapsed: number,
  t: number,
  L: number,
  hasStart: boolean,
  hasEnd: boolean,
  env: PoseEnv,
  st: PoseState,
  tmp: PoseTmp,
  out: PoseOut,
): PoseOut {
  const { p, h } = out;
  const { live, n, d, back } = tmp;
  const secs = path.seconds;
  // A rocket leaving a pad idles on it with its engines lit for holdSec first (the robot sees it go).
  // Its own asteroid's rocket then starts the climb slowly: the climb's clock runs up from rest over
  // startEaseSec (a quarter-parabola), then at full pace, lagging half that time behind; every blend below runs on that clock.
  const lift = climbClock(path, elapsed, hasStart);
  const e = ease(lift / (hasStart ? secs - T.holdSec - slowLag(path, hasStart) : secs));
  pointAt(path, e, p);
  headingAt(path, e, h);
  out.phase = "flight";
  out.heat = T.cruiseHeat;
  if (hasStart) {
    // Lifting off: stand on the pad, follow it as it turns, leave along its up.
    const w = 1 - smooth01(lift / T.padLiftSec);
    if (w > 0) {
      env.padLive("start", t, live);
      env.padUp("start", t, n);
      p.addScaledVector(d.copy(live).sub(path.from()), w);
      p.addScaledVector(n, (L / 2) * w);
      alignToAxis(p, live, n, w, d);
      h.lerp(n, w).normalize();
      out.heat = T.cruiseHeat + (1 - T.cruiseHeat) * w;
      if (lift < 0.4) out.phase = "liftoff";
    }
  }
  if (hasEnd) {
    const left = secs - elapsed;
    const w = 1 - smooth01(left / T.padLiftSec);
    env.padUp("end", t, n);
    if (w > 0) {
      // Coming down: follow the pad as it moves on (the curve ends where the pad will be), so the
      // rocket drops straight onto it and never swings sideways through its gantry.
      env.padLive("end", t, live);
      p.addScaledVector(d.copy(live).sub(path.to()), w);
      p.addScaledVector(n, (L / 2) * w);
      alignToAxis(p, live, n, w, d);
      out.heat = Math.max(out.heat, T.cruiseHeat + (1 - T.cruiseHeat) * w);
    }
    // Turn over, tail first, for the landing.
    const s = smooth01(1 - left / T.flipSec);
    if (s > 0) {
      if (!st.flipSet) {
        st.flipSet = true;
        st.flipAxis.copy(h).cross(n);
        if (st.flipAxis.lengthSq() < 1e-4) st.flipAxis.set(-h.z, 0, h.x);
        if (st.flipAxis.lengthSq() < 1e-6) st.flipAxis.set(1, 0, 0);
        st.flipAxis.normalize();
      }
      // Axis made square to the heading, then the heading turned by up to half a turn.
      d.copy(st.flipAxis).addScaledVector(h, -st.flipAxis.dot(h));
      if (d.lengthSq() < 1e-8) d.set(-h.z, 0, h.x);
      d.normalize();
      const ang = Math.PI * s;
      const along = Math.cos(ang);
      const across = Math.sin(ang);
      back.copy(d).cross(h).multiplyScalar(across);
      h.multiplyScalar(along).add(back);
      // Down onto the pad: ease the nose to the pad's up for the last part.
      h.lerp(n, smooth01((s - 0.6) / 0.4)).normalize();
      out.phase = "landing";
    }
  }
  return out;
}
