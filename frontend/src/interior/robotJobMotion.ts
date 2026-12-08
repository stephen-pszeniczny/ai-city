// An asteroid robot's pose on a job, as plain maths: for any moment of a run (belt/robotJobSchedule.ts),
// where the robot floats, which way it faces and where its hands are. The desk reads it every frame.
//
// A job: the hands lift off the keys (seated), it rises straight up off the chair until it clears
// the chair back, backs out over the back and sinks to its glide height, glides the path (body
// centre on the path, as the path tests assume), stops facing each feature and gestures, turns
// round, glides home the same way, sits and puts its hands back on the keys. A rush glides home
// the nearer way at rush speed, turning to face the desk, then sits quickly.
//
// Frame: RobotAway's (workspace units, relative to the chair; yaw 0 faces the desk, +z). Hand
// targets are in the robot's own body frame. Paths are in the asteroid's growing deck frame; near
// the chair (the deck there never grows) the path is used as is, and from the deck's middle on it
// is scaled with the asteroid, so the chair end stays put and the stops stay true to the features.
import * as THREE from "three";

import { LOOK } from "../belt/look.ts";
import { JOBS, type Gesture, type JobPath } from "../belt/robotJobs.ts";
import {
  jobClock,
  newJobClock,
  plainClock,
  WAVE_SEC,
  type JobRun,
} from "../belt/robotJobSchedule.ts";
import { featureLayout } from "../belt/surfaceLayout.ts";
import { CHAIR_BACK } from "./chairLean.ts";
import { BODY_R } from "./deskSize.ts";
import type { RobotAway } from "./Robot.tsx";
import { BODY_AXIS, HOVER_HANDS } from "./robotPoses.ts";
import { ROBOT_HOVER } from "./stationLayout.ts";
import { WORK_AT, WORK_SCALE } from "./workspace.ts";

const J = LOOK.robotJobs;

/** Seated, in the away frame (the chair's hover root sits at the floor). */
const SEATED_Y = -ROBOT_HOVER;
/** From the away position up to the body's centre (work units). */
const BODY_MID = ROBOT_HOVER + (BODY_AXIS.low + BODY_AXIS.high) / 2;
const BACK_TOP = CHAIR_BACK.hingeY + CHAIR_BACK.panelStart + CHAIR_BACK.height;
/** Risen: the body's bottom this far above the chair back's top. */
const BACK_MARGIN = 0.07;
const LIFT_Y = BACK_TOP + BACK_MARGIN - (ROBOT_HOVER + BODY_AXIS.low - BODY_R);
/** Path distance (deck units) before the body is clear behind the chair back; only then it sinks. */
const CLEAR_D = (-(CHAIR_BACK.restZ - CHAIR_BACK.thickness / 2 - BODY_R) + 0.05) * WORK_SCALE;
/** ...and where it reaches glide height (a long, gentle slope, so even a rush climbs smoothly). */
const DESCENT_END = CLEAR_D + 2;
/** Path distance over which it turns from facing the desk to facing where it glides. */
const YAW_BLEND = 0.8;
/** The shortest job path whose rise and turn (blended in from each end) both finish before its middle. */
export const MIN_PATH_LENGTH = 2 * Math.max(DESCENT_END, YAW_BLEND);
/**
 * Path distance over which the path goes from as-is (at the chair) to scaled with the asteroid.
 * Slowly, across the deck (which never grows), so the stretch never speeds the robot up much.
 */
const GROW_FROM = 0.1;
const GROW_TO = DESCENT_END;
/** A rush: seconds for the hands to go back to hovering. */
const RUSH_HANDS = 0.5;

const clamp01 = (x: number) => Math.min(1, Math.max(0, x));
const smooth = (u: number) => {
  const x = clamp01(u);
  return x * x * (3 - 2 * x);
};
const lerp = THREE.MathUtils.lerp;
const TAU = Math.PI * 2;
const nearestTurn = (yaw: number) => TAU * Math.round(yaw / TAU);

/** What a path needs for fast lookups, built once per path. */
type Track = {
  points: THREE.Vector3[];
  /** Length along the path at each point. */
  cum: Float64Array;
  len: number;
  /** Yaw arriving at and leaving each point (they differ only at a stop, where it turns round). */
  yawIn: Float64Array;
  yawOut: Float64Array;
  /** Each stop's point index and fraction along the path. */
  stopIndex: number[];
  stopAt: number[];
  /** The extra height (work units) that puts the robot at its risen height at each chair end. */
  liftStart: number;
  liftEnd: number;
  /** The yaw it sits down with (facing the desk, a whole number of turns from 0). */
  endBase: number;
};

const tracks = new WeakMap<JobPath, Track>();

/** Builds (once) what a path needs for posing; call it ahead of time, never inside a frame. */
export function prepareJobPath(path: JobPath): Track {
  let tr = tracks.get(path);
  if (tr) return tr;
  const pts = path.points;
  const n = pts.length;
  const cum = new Float64Array(n);
  for (let i = 1; i < n; i++) cum[i] = cum[i - 1]! + pts[i]!.distanceTo(pts[i - 1]!);
  const len = cum[n - 1]!;
  const stopAt = path.stops.map((s) => s.at);
  const stopIndex = stopAt.map((at) => {
    let best = 0;
    for (let i = 1; i < n; i++)
      if (Math.abs(cum[i]! - at * len) < Math.abs(cum[best]! - at * len)) best = i;
    return best;
  });
  // Each segment's heading, unwrapped so it never jumps a whole turn.
  const seg = new Float64Array(n - 1);
  for (let j = 0; j < n - 1; j++) {
    const dx = pts[j + 1]!.x - pts[j]!.x;
    const dz = pts[j + 1]!.z - pts[j]!.z;
    const raw = dx * dx + dz * dz > 1e-12 ? Math.atan2(dx, dz) : j > 0 ? seg[j - 1]! : 0;
    seg[j] =
      j === 0
        ? raw
        : seg[j - 1]! + Math.atan2(Math.sin(raw - seg[j - 1]!), Math.cos(raw - seg[j - 1]!));
  }
  const yawIn = new Float64Array(n);
  const yawOut = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    const before = seg[Math.max(0, i - 1)]!;
    const after = seg[Math.min(n - 2, i)]!;
    if (i === 0 || i === n - 1 || stopIndex.includes(i)) {
      yawIn[i] = before;
      yawOut[i] = after;
    } else yawIn[i] = yawOut[i] = (before + after) / 2;
  }
  const work = new THREE.Vector3();
  const liftAt = (p: THREE.Vector3) => LIFT_Y - (toWork(work, p).y - BODY_MID);
  tr = {
    points: pts,
    cum,
    len,
    yawIn,
    yawOut,
    stopIndex,
    stopAt,
    liftStart: liftAt(pts[0]!),
    liftEnd: liftAt(pts[n - 1]!),
    endBase: nearestTurn(yawIn[n - 1]!),
  };
  tracks.set(path, tr);
  return tr;
}

/** Deck point → workspace point (relative to the chair). */
function toWork(out: THREE.Vector3, deck: THREE.Vector3): THREE.Vector3 {
  return out.copy(deck).sub(WORK_AT).divideScalar(WORK_SCALE);
}

/** A RobotAway to reuse every frame (seated). */
export function newJobAway(): RobotAway {
  return {
    active: false,
    position: new THREE.Vector3(0, SEATED_Y, 0),
    yaw: 0,
    hands: [HOVER_HANDS[0].clone(), HOVER_HANDS[1].clone()],
    handWeight: 0,
  };
}

/** Back at the desk with its hands on the keys. */
export function seatAway(out: RobotAway): void {
  out.active = false;
  out.position.set(0, SEATED_Y, 0);
  out.yaw = 0;
  out.handWeight = 0;
  if (out.hands) {
    out.hands[0].copy(HOVER_HANDS[0]);
    out.hands[1].copy(HOVER_HANDS[1]);
  }
}

/**
 * Whether a desk shows its robot's run. In its own desk view the robot never sets off: a visit
 * turns a run into a rush home, or finds it already sitting down ("home"), and both play out; a
 * run still "out" there (it can't be, the schedule rushes it) would be hidden.
 */
export function showsRun(inside: boolean, run: JobRun | null): boolean {
  return run !== null && (!inside || run.phase !== "out");
}

/** What the desk does each frame: pose the robot from its run, or seat it. */
export function deskPose(
  inside: boolean,
  run: JobRun | null,
  t: number,
  path: JobPath | undefined,
  out: RobotAway,
  scale = 1,
): void {
  if (run && path && showsRun(inside, run)) jobPoseAt(run, t, path, out, scale);
  else seatAway(out);
}

/** The hands doing `gesture`, `s` seconds into it (body frame, full strength). */
export function gestureHands(
  gesture: Gesture,
  s: number,
  out: [THREE.Vector3, THREE.Vector3],
): void {
  const [L, R] = out;
  L.copy(HOVER_HANDS[0]);
  R.copy(HOVER_HANDS[1]);
  switch (gesture) {
    case "reach": // reaches up and in to adjust something
      R.set(0.22 + 0.03 * Math.sin(s * 2.1), 1.12 + 0.03 * Math.sin(s * 3.3), 0.48);
      break;
    case "wipe": // small circles with one hand
      R.set(0.16 + 0.08 * Math.cos(s * 5), 0.98 + 0.08 * Math.sin(s * 5), 0.5);
      break;
    case "tap": // taps a light or a panel
      R.set(0.12, 1.02, 0.46 + 0.05 * Math.max(0, Math.sin(s * 6)));
      break;
    case "peer": // hands cupped beside the visor
      L.set(-0.2 + 0.02 * Math.sin(s * 1.3), 1.12, 0.36);
      R.set(0.2 + 0.02 * Math.sin(s * 1.3), 1.12, 0.36);
      break;
    case "wave": // one hand up, waving
      L.set(-0.42 + 0.12 * Math.sin(s * 9), 1.42, 0.2);
      break;
    case "lap": // arms swinging as it glides round
      L.y += 0.04 * Math.sin(s * 4);
      L.z += 0.12 * Math.sin(s * 4);
      R.y -= 0.04 * Math.sin(s * 4);
      R.z -= 0.12 * Math.sin(s * 4);
      break;
  }
}

// Scratch (nothing is allocated per call).
const clock = newJobClock();
const clock0 = newJobClock();
const deckPt = new THREE.Vector3();
const gest: [THREE.Vector3, THREE.Vector3] = [new THREE.Vector3(), new THREE.Vector3()];
const start: { yaw: number; hands: [THREE.Vector3, THREE.Vector3] } = {
  yaw: 0,
  hands: [new THREE.Vector3(), new THREE.Vector3()],
};
let pathYaw = 0;

/** Places the robot `d` units along the path (writes `out.position`, sets `pathYaw`). */
function placeOnPath(tr: Track, d: number, scale: number, out: THREE.Vector3): void {
  const { cum, points } = tr;
  const n = points.length;
  const dd = Math.min(Math.max(d, 0), tr.len);
  let lo = 0;
  let hi = n - 1;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (cum[mid]! <= dd) lo = mid;
    else hi = mid;
  }
  const span = cum[hi]! - cum[lo]!;
  const f = span > 0 ? (dd - cum[lo]!) / span : 0;
  deckPt.lerpVectors(points[lo]!, points[hi]!, f);
  pathYaw = lerp(tr.yawOut[lo]!, tr.yawIn[hi]!, f);
  const fromChair = Math.min(dd, tr.len - dd);
  // As is at the chair, scaled with the asteroid beyond the back-out.
  deckPt.multiplyScalar(1 + (scale - 1) * smooth((fromChair - GROW_FROM) / (GROW_TO - GROW_FROM)));
  toWork(out, deckPt);
  out.y -= BODY_MID;
  // Up over the chair back near the chair, sinking gently to glide height.
  const lift = dd < tr.len / 2 ? tr.liftStart : tr.liftEnd;
  out.y += lift * (1 - smooth((fromChair - CLEAR_D) / (DESCENT_END - CLEAR_D)));
}

/** The yaw while gliding: facing the desk at the chair, turning to face along the path. */
function glideYaw(tr: Track, d: number): number {
  const fromChair = Math.min(d, tr.len - d);
  const base = d < tr.len / 2 ? 0 : tr.endBase;
  return lerp(base, pathYaw, smooth(fromChair / YAW_BLEND));
}

const vertical = (out: RobotAway, lift: number) => {
  out.position.set(0, lerp(SEATED_Y, LIFT_Y, smooth(lift)), 0);
};

const hover = (out: RobotAway) => {
  out.hands![0].copy(HOVER_HANDS[0]);
  out.hands![1].copy(HOVER_HANDS[1]);
};

/** Seconds the wave takes to ease in and out (the turn to the hangar, the hands). */
const WAVE_EASE = 0.8;
const hangarPt = new THREE.Vector3();

/** The pose on the run's own timeline (no rush), with a wave over it if a rocket left a hangar. */
function plainPose(run: JobRun, t: number, tr: Track, out: RobotAway, scale: number): void {
  timelinePose(run, t, tr, out, scale);
  const until = run.waveUntil;
  if (until === undefined || run.waveToward === undefined || !out.active) return;
  const from = until - WAVE_SEC;
  if (t <= from || t >= until) return;
  const w = Math.min(smooth((t - from) / WAVE_EASE), smooth((until - t) / WAVE_EASE));
  gestureHands("wave", t - from, gest);
  out.hands![0].lerp(gest[0], w);
  out.hands![1].lerp(gest[1], w);
  // At a stop it turns to the hangar the rocket left (easing in and out with the stop too, so
  // arriving or leaving mid-wave never snaps); gliding, it keeps facing its way.
  if (clock.seg !== "stay") return;
  const k =
    w *
    Math.min(smooth(clock.stayT / WAVE_EASE), smooth((clock.stayLen - clock.stayT) / WAVE_EASE));
  const h = featureLayout(run.id).features[run.waveToward]!;
  const a = THREE.MathUtils.degToRad(h.angleDeg);
  hangarPt.set(Math.cos(a), 0, Math.sin(a)).multiplyScalar(h.radialOffset * scale);
  const toward = Math.atan2(hangarPt.x - deckPt.x, hangarPt.z - deckPt.z);
  const turn = Math.atan2(Math.sin(toward - out.yaw), Math.cos(toward - out.yaw));
  out.yaw += turn * k;
}

/** The pose on the run's own timeline alone. */
function timelinePose(run: JobRun, t: number, tr: Track, out: RobotAway, scale: number): void {
  const c = plainClock(run, t, tr.len, tr.stopAt, clock);
  hover(out);
  out.handWeight = 1;
  out.active = true;
  out.yaw = 0;
  switch (c.seg) {
    case "lead":
    case "settle":
    case "done":
      out.active = false;
      out.position.set(0, SEATED_Y, 0);
      out.handWeight = smooth(c.hands);
      return;
    case "rise":
      vertical(out, c.lift);
      return;
    case "sit":
      vertical(out, c.lift);
      out.yaw = tr.endBase;
      return;
    case "glide": {
      const d = c.p * tr.len;
      placeOnPath(tr, d, scale, out.position);
      out.yaw = glideYaw(tr, d);
      return;
    }
    case "stay": {
      const i = c.stop;
      const idx = tr.stopIndex[i]!;
      placeOnPath(tr, tr.stopAt[i]! * tr.len, scale, out.position);
      // Gesture, then the hands come back and it turns round to leave.
      const turnFrom = Math.max(0, c.stayLen - J.turnSec);
      out.yaw = lerp(tr.yawIn[idx]!, tr.yawOut[idx]!, smooth((c.stayT - turnFrom) / J.turnSec));
      const ease = J.gestureEaseSec;
      const w = Math.min(smooth(c.stayT / ease), smooth((turnFrom - c.stayT) / ease));
      if (w > 0) {
        const gesture = JOBS[run.id]?.[run.job]?.[i]?.gesture ?? "reach";
        gestureHands(gesture, c.stayT, gest);
        out.hands![0].lerp(gest[0], w);
        out.hands![1].lerp(gest[1], w);
      }
      return;
    }
  }
}

/**
 * Writes the robot's pose `t` seconds into `run` (path = the run's job path, scale = how much the
 * asteroid has grown). Seated (`active` false) before it rises and after it sits; the hands ease
 * off and back on the keys through `handWeight`.
 */
export function jobPoseAt(run: JobRun, t: number, path: JobPath, out: RobotAway, scale = 1): void {
  const tr = prepareJobPath(path);
  if (run.phase !== "rush" || run.rushAt === undefined || t < run.rushAt)
    return plainPose(run, t, tr, out, scale);

  // The rush: where it was when its asteroid was clicked...
  const at = run.rushAt;
  plainPose(run, at, tr, out, scale);
  start.yaw = out.yaw;
  start.hands[0].copy(out.hands![0]);
  start.hands[1].copy(out.hands![1]);
  const c0 = plainClock(run, at, tr.len, tr.stopAt, clock0);
  // ...then home the nearer way, turning to face the desk by the time it sits.
  const c = jobClock(run, t, tr.len, tr.stopAt, clock);
  const el = t - at;
  const glide = (Math.abs((run.rushTo ?? 0) - (run.rushFrom ?? 0)) * tr.len) / J.rushSpeed;
  const turnFor = c0.seg === "rise" ? c0.lift * J.rushSitSec : glide + J.rushSitSec;
  out.yaw = lerp(start.yaw, nearestTurn(start.yaw), smooth(turnFor > 0 ? el / turnFor : 1));
  const h = smooth(el / RUSH_HANDS);
  out.hands![0].lerpVectors(start.hands[0], HOVER_HANDS[0], h);
  out.hands![1].lerpVectors(start.hands[1], HOVER_HANDS[1], h);
  out.active = true;
  out.handWeight = 1;
  switch (c.seg) {
    case "glide":
      placeOnPath(tr, c.p * tr.len, scale, out.position);
      return;
    case "sit":
      vertical(out, c.lift);
      return;
    default:
      // Seated (it may never have left the chair: a click during the lead).
      out.active = false;
      out.yaw = 0;
      out.position.set(0, SEATED_Y, 0);
      out.handWeight = smooth(c.hands);
      hover(out);
  }
}
