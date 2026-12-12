// Camera routes through the space station: belt → control room, control room →
// belt, and Mission Control ↔ the Vault. A flight in from the belt swings round
// onto the hatch's axis well out, runs straight in to the dock, rests there for
// the second half of the door's opening, then flies in through the hatch and
// bends toward its room. A flight out is the same path in reverse, slowing
// through the dock without stopping. The first visit of a session also stops
// before the vault door while the robot opens it. Each leg's speed and turning
// are planned so the flight stays inside LOOK.flights.limits (times
// LOOK.flights.insideBoost after the hatch hold), then stretched to the leg's
// time. Pure maths, so it's tested.
import * as THREE from "three";

import { pathMetrics } from "./flightMetrics.ts";
import type { Pose } from "./flightPath.ts";
import { LOOK } from "./look.ts";
import {
  doorSide,
  HALL,
  HATCH,
  HATCH_DOCK,
  MODULE_X,
  ROOM_OFFSET,
  ROOM_SIZE,
  roomView,
  VAULT_DOOR,
  VAULT_GREETING,
} from "../interior/stationLayout.ts";

export type StationRoom = "planner" | "finance";

/** A still hold partway along a route: when it starts and how long it lasts. */
export type RouteStop = { kind: "hatch" | "vault"; at: number; hold: number };

export type Route = {
  /** Seconds from start to finish, including any holds. */
  duration: number;
  /** Where the camera is `t` seconds in (clamped to the route's ends). */
  sample(t: number): Pose;
  /** The holds along the route, in order (`at` is the route time the hold starts). */
  stops: RouteStop[];
  /**
   * The route time at which the camera passes the hatch dock (for the door to
   * open or shut by), or null for a route that never passes it.
   */
  dockPass: number | null;
};

const v = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
const clamp01 = (x: number) => Math.min(1, Math.max(0, x));
const smooth = (u: number) => u * u * (3 - 2 * u);
/** Like smooth, but also starts and ends with no change in its rate (no kink in a turn). */
const smoother = (u: number) => u * u * u * (u * (u * 6 - 15) + 10);

/** Camera height inside the station. */
const EYE = HATCH.centreY + 0.25;
/** The station's outline (hub, hallways, rooms), for telling inside from outside. */
const HULL = new THREE.Box3(
  v(MODULE_X.planner - ROOM_SIZE.far, -2, ROOM_SIZE.back - 0.2),
  v(MODULE_X.finance + ROOM_SIZE.far, 2.5, HATCH.z),
);
/** The hatch's centre: what the camera keeps in view while out in space. */
const HATCH_POINT = v(0, HATCH.centreY, HATCH.z);
/** Straight in along the hatch's axis (from outside toward the hub). */
const HATCH_AXIS_IN = v(0, 0, -1);
/**
 * Through the hatch the camera stays on its axis, looking along it, until it is
 * this far in (z): past where the outside model is swapped for the inside one
 * (z 2.55 to 2.9), so a turned view never shows past the doorway's edge.
 */
const STRAIGHT_UNTIL_Z = HATCH.z - 0.3;
/** Distance past STRAIGHT_UNTIL_Z over which the heading eases off the axis into the bend. */
const BEND_LENGTH = 4.0;
/** Where the camera waits outside the hatch while its door opens. */
const DOCK = v(HATCH_DOCK.x, HATCH_DOCK.y, HATCH_DOCK.z);
/** By this distance from the station, the approach has lined up with the hatch side. */
const LINED_UP_AT = 22;
/** The approach's last straight run in toward the hatch starts this much further out. */
const RAY_RUN = 8;
/** The approach's arc keeps at least this far from the hub (flat distance). */
const ARC_MIN_RADIUS = 17;
/** A view within this angle (radians) of straight out from the hatch counts as in front. */
const IN_FRONT = 0.3;
/** Extra seconds for an approach that has to swing all the way round (half that for 90°). */
const EXTRA_FOR_FULL_SWING = 0.75;
/** Share of each smoothness limit the planner aims for; the rest is headroom. */
const MARGIN = 0.97;
/** Share of each limit a planned leg must measure within (checked finer than the tests sample). */
const CHECK_SHARE = 0.98;
/** Sample rates the check measures at: the tests' rate, and a finer one for sharp spots. */
const CHECK_FPS = [60, 120];
/** Spacing (station units) of the points a leg is planned on. */
const GRID_STEP = 0.005;
/** Distance along a leg (each side, per pass) the camera's heading is averaged over, to stop sway. */
const HEADING_SMOOTHING = 2.5;
/** Distance at each end of a leg over which the heading settles exactly on the start or end view. */
const PIN_LENGTH = 2.0;
/** Slowest the camera passes the dock on the way out, before the leg is stretched to its time. */
const DOCK_PASS_SPEED = 0.8;
/** Closer than this to the dock, a flight in heads straight for it. */
const AT_DOCK = 2.5;
/** On the way out, the corner at the dock is rounded off within this distance of it. */
const DOCK_ROUNDING = 0.3;
/** A flight is flown at most this many times slower than its quickest. */
const MAX_STRETCH = 1.6;
/** Samples per second of the eased distance-over-time table. */
const EASE_HZ = 240;
/** Speed (units per second) below which a dip is left alone, so no flight crawls to even one out. */
const MIN_CRUISE = 2;
/** A camera this close to the dock (or past it toward the hatch) counts as at the dock. */
const DOCK_TOLERANCE = 0.05;
/** A flight out counts as passing the dock if it comes this close to it. */
const DOCK_PASS_RADIUS = 1;
/** How far off the hatch axis a camera past the dock may be and still carry straight on in. */
const PAST_DOCK_RADIUS = 1.0;

/** How far round the station (radians, 0..π) a view at `p` is from the hatch side. */
function swingFrom(p: THREE.Vector3): number {
  if (Math.hypot(p.x, p.z) <= LINED_UP_AT) return 0;
  return Math.abs(Math.atan2(p.x, p.z));
}
/** A flight's seconds, a little longer when the approach swings round the station. */
const withSwing = (seconds: number, p: THREE.Vector3) =>
  seconds + (EXTRA_FOR_FULL_SWING * swingFrom(p)) / Math.PI;

/** The room view: behind the robot, looking at its screen (station coordinates). */
export function roomPose(room: StationRoom): Pose {
  const centre = v(MODULE_X[room], 0, 0).add(ROOM_OFFSET);
  const rv = roomView(room);
  return { position: centre.clone().add(rv.camera), target: centre.clone().add(rv.screen) };
}

/** The camera at the dock, looking at the hatch. */
const dockPose = (): Pose => ({ position: DOCK.clone(), target: HATCH_POINT.clone() });

/** -1 toward Mission Control, +1 toward the Vault. */
const towards = (room: StationRoom) => (room === "planner" ? -1 : 1);

/**
 * Station path points from the hatch to a room's camera spot. `toHallway` runs
 * from the hatch (still on its axis, so the bend starts only as the camera goes
 * through) round the hub's corner into the hallway; `toRoom` runs
 * down the hallway and through the doorway. `stop` is the spot before the vault door.
 */
function hatchToRoom(room: StationRoom) {
  const s = towards(room);
  const roomSide = doorSide(room); // which way the hallway door is from the room's centre
  const intoRoom = v(MODULE_X[room] + roomSide * (ROOM_SIZE.near - 0.6), EYE + 0.6, -1.0);
  const toHallway = [
    v(0, EYE, HATCH.z + 0.3), // at the hatch, on its axis
    v(0, EYE, STRAIGHT_UNTIL_Z - 0.2), // through it, still on its axis
    v(s * 0.9, EYE + 0.05, 1.3), // rounding the hub's corner
    v(s * 2.0, EYE + 0.1, 0.3),
    v(s * (HALL.startX + 0.6), EYE + 0.12, HALL.z), // into the hallway
  ];
  const toRoom = [
    v(s * (HALL.endX - 0.8), EYE + 0.2, HALL.z), // hallway end
    intoRoom,
    roomPose(room).position,
  ];
  // Far enough back to see the robot, its seat and the whole door.
  const stop = v(VAULT_DOOR.x - 3.4, EYE + 0.3, HALL.z + 0.35);
  return { toHallway, toRoom, stop };
}

/** Room camera spot → through its hallway to the hub (Mission Control or Vault side). */
function roomToHub(room: StationRoom) {
  const { toHallway, toRoom } = hatchToRoom(room);
  // Leave out the room spot itself and the points by the hatch (the route decides those).
  return [...toRoom.slice(0, -1).reverse(), toHallway.at(-1)!];
}

/** Yaw and pitch of a direction, and back (the camera never rolls). */
const toAngles = (d: THREE.Vector3) => ({
  yaw: Math.atan2(d.x, d.z),
  pitch: Math.asin(THREE.MathUtils.clamp(d.y, -1, 1)),
});
const fromAngles = (yaw: number, pitch: number, out = new THREE.Vector3()) =>
  out.set(Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), Math.cos(yaw) * Math.cos(pitch));
/** Signed yaw turn from a to b, the short way round. */
function yawTurn(a: THREE.Vector3, b: THREE.Vector3) {
  const dy = toAngles(b).yaw - toAngles(a).yaw;
  return Math.atan2(Math.sin(dy), Math.cos(dy));
}
/**
 * Blend direction a toward b by k. `sign` fixes which way round a big turn goes
 * (+1 or -1), so a turn of nearly 180° can't flip sides from one point to the next.
 */
function blendDir(a: THREE.Vector3, b: THREE.Vector3, k: number, sign: number) {
  const A = toAngles(a);
  const B = toAngles(b);
  let dy = yawTurn(a, b);
  if (Math.abs(dy) > Math.PI / 2 && Math.sign(dy) !== sign) dy += sign * 2 * Math.PI;
  return fromAngles(A.yaw + dy * k, A.pitch + (B.pitch - A.pitch) * k);
}
const dirOf = (p: Pose) => p.target.clone().sub(p.position).normalize();
const sideOf = (dy: number) => (dy >= 0 ? 1 : -1);

/** One stretch of a route, flown from rest to rest. */
export type Leg = { duration: number; sample(t: number): Pose };

/** A planned leg: the quickest it can be flown within the limits, and the leg at any longer time. */
type Plan = { minSeconds: number; leg(duration: number): Leg };

type PlanOptions = {
  /** Keep the hatch centred until the camera passes this point, then face along the route. */
  faceHatchUntil?: THREE.Vector3;
  /** Where the turn to the end view starts: a point passed, or a share of the leg's length. */
  endBlendFrom?: THREE.Vector3 | number;
  /**
   * The leg goes through the hatch: from the dock (or the start) until it's past
   * STRAIGHT_UNTIL_Z, the camera looks straight along the hatch's axis.
   */
  throughHatch?: boolean;
  /**
   * Turn from the start view to the end view evenly over the leg (a short leg that is
   * mostly a turn).
   */
  turnEvenly?: boolean;
  /** Slow to this speed (units per second) when passing this point, without stopping. */
  slowAt?: { point: THREE.Vector3; speed: number };
  /**
   * The leg is all inside the hull, after the hatch hold: it may use the limits
   * times LOOK.flights.insideBoost.
   */
  inside?: boolean;
};

/** How far a leg may go past LOOK.flights.limits: the inside boost, or 1. */
const limitScale = (opts: PlanOptions) => (opts.inside ? LOOK.flights.insideBoost : 1);

/** Box-average a list of numbers over ±reach (a running sum), the given number of times. */
function boxAverage(xs: Float64Array, reach: number, passes: number): Float64Array {
  const n = xs.length;
  let src = xs;
  for (let p = 0; p < passes; p++) {
    const out = new Float64Array(n);
    let sum = 0;
    let lo = 0;
    let hi = -1;
    for (let i = 0; i < n; i++) {
      const wantLo = Math.max(0, i - reach);
      const wantHi = Math.min(n - 1, i + reach);
      while (hi < wantHi) sum += src[++hi]!;
      while (lo < wantLo) sum -= src[lo++]!;
      out[i] = sum / (hi - lo + 1);
    }
    src = out;
  }
  return src;
}
/** A leg that stays put and only turns, from the start view to the end view. */
function turnInPlace(start: Pose, end: Pose): Plan {
  const L = LOOK.flights.limits;
  const a = dirOf(start);
  const b = dirOf(end);
  const angle = a.angleTo(b);
  const sign = sideOf(yawTurn(a, b));
  // A smoothstep turn peaks at 1.5x its average rate and 6θ/T² turn-rate change.
  const minSeconds = Math.max(
    0.2,
    (1.5 * angle) / (MARGIN * L.maxTurnRate),
    Math.sqrt((6 * angle) / (MARGIN * L.maxTurnRateChange)),
  );
  const startDist = start.position.distanceTo(start.target);
  const endDist = end.position.distanceTo(end.target);
  return {
    minSeconds,
    leg: (duration) => ({
      duration,
      sample(t) {
        const k = clamp01(t / duration);
        if (k >= 1) return { position: end.position.clone(), target: end.target.clone() };
        if (k <= 0) return { position: start.position.clone(), target: start.target.clone() };
        const dir = blendDir(a, b, smooth(k), sign);
        const position = start.position.clone();
        const dist = THREE.MathUtils.lerp(startDist, endDist, smooth(k));
        return { position, target: position.clone().addScaledVector(dir, dist) };
      },
    }),
  };
}

/**
 * Plan one leg through `points` (the first is the start pose's position, the last
 * the end pose's), starting and ending at rest. The camera's heading is worked
 * out along the path first; then its speed is the fastest that keeps the speed
 * change, turn rate and turn-rate change inside LOOK.flights.limits (with
 * headroom), found by a forward and backward pass. Flying it slower than its
 * quickest time stretches it evenly, which only lowers every one of those.
 */
function planRaw(points: THREE.Vector3[], start: Pose, end: Pose, opts: PlanOptions = {}): Plan {
  const pts = points.filter((p, i) => i === 0 || p.distanceTo(points[i - 1]!) > 1e-4);
  if (pts.length < 2) return turnInPlace(start, end);
  const curve = new THREE.CatmullRomCurve3(pts, false, "centripetal");
  // Distance along the curve, finely, then resampled into equal steps (fine
  // enough that the step from one point's turn to the next never shows as a jolt).
  const M = Math.min(10000, Math.max(3000, Math.ceil(curve.getLength() / GRID_STEP)));
  const raw = new Float64Array(3 * (M + 1));
  const rawLen = new Float64Array(M + 1);
  const at = new THREE.Vector3();
  for (let i = 0; i <= M; i++) {
    curve.getPoint(i / M, at);
    raw[3 * i] = at.x;
    raw[3 * i + 1] = at.y;
    raw[3 * i + 2] = at.z;
    if (i > 0) {
      const dx = at.x - raw[3 * i - 3]!;
      const dy = at.y - raw[3 * i - 2]!;
      const dz = at.z - raw[3 * i - 1]!;
      rawLen[i] = rawLen[i - 1]! + Math.sqrt(dx * dx + dy * dy + dz * dz);
    }
  }
  const total = rawLen[M]!;
  if (total < 1e-3) return turnInPlace(start, end);
  const N = Math.min(10000, Math.max(400, Math.ceil(total / GRID_STEP)));
  const ds = total / N;
  const P: THREE.Vector3[] = [];
  for (let i = 0, j = 0; i <= N; i++) {
    const s = i * ds;
    while (j < M - 1 && rawLen[j + 1]! < s) j++;
    const f = clamp01((s - rawLen[j]!) / (rawLen[j + 1]! - rawLen[j]! || 1));
    const a = 3 * j;
    P.push(
      v(
        raw[a]! + (raw[a + 3]! - raw[a]!) * f,
        raw[a + 1]! + (raw[a + 4]! - raw[a + 1]!) * f,
        raw[a + 2]! + (raw[a + 5]! - raw[a + 2]!) * f,
      ),
    );
  }
  const nearest = (q: THREE.Vector3) => {
    let best = 0;
    P.forEach((p, i) => {
      if (p.distanceToSquared(q) < P[best]!.distanceToSquared(q)) best = i;
    });
    return best;
  };

  // Where the camera wants to face at each point: at the hatch while out in
  // space, then a little ahead along the path (past the end it carries on in the
  // end's direction), then the end view once it passes `endBlendFrom`.
  const startDir = dirOf(start);
  const endDir = dirOf(end);
  const hatchEnd = opts.faceHatchUntil ? nearest(opts.faceHatchUntil) : -1;
  const endFrom =
    opts.endBlendFrom instanceof THREE.Vector3
      ? nearest(opts.endBlendFrom)
      : Math.round((opts.endBlendFrom ?? 1) * N);
  const endTangent = P[N]!.clone()
    .sub(P[N - 1]!)
    .normalize();
  const ahead = Math.max(1, Math.round(LOOK.flights.lookAhead / ds));
  // Through the hatch: points from just after the hatch-facing stretch until
  // past STRAIGHT_UNTIL_Z look straight along the axis (indices a to b).
  const straightFrom = hatchEnd + 1;
  let straightTo = straightFrom - 1;
  if (opts.throughHatch) {
    straightTo = straightFrom;
    while (straightTo < N && P[straightTo]!.z > STRAIGHT_UNTIL_Z) straightTo++;
  }
  const wanted = P.map((p, i) => {
    if (i <= hatchEnd) return HATCH_POINT.clone().sub(p).normalize();
    if (i <= straightTo) return HATCH_AXIS_IN.clone();
    if (i >= endFrom) return endDir.clone();
    const j = i + ahead;
    const q = j <= N ? P[j]! : P[N]!.clone().addScaledVector(endTangent, (j - N) * ds);
    return q.clone().sub(p).normalize();
  });
  // Averaged over a stretch either side (the start view before the start, the end
  // view after the end), so every turn is spread out and nothing sways.
  const reach = Math.max(1, Math.round(HEADING_SMOOTHING / ds));
  const pad = 3 * reach;
  const averageOf = (dirs: THREE.Vector3[]) => {
    const axis = (pick: (d: THREE.Vector3) => number) => {
      const padded = new Float64Array(N + 1 + 2 * pad);
      padded.fill(pick(startDir), 0, pad);
      for (let i = 0; i <= N; i++) padded[pad + i] = pick(dirs[i]!);
      padded.fill(pick(dirs === wanted ? endDir : dirs[N]!), pad + N + 1);
      return boxAverage(padded, reach, 3).subarray(pad, pad + N + 1);
    };
    const xs = axis((d) => d.x);
    const ys = axis((d) => d.y);
    const zs = axis((d) => d.z);
    return dirs.map((_, i) => v(xs[i]!, ys[i]!, zs[i]!).normalize());
  };
  const averaged = averageOf(wanted);
  if (straightTo > straightFrom) {
    // Up to the end of the straight, average as if it carried straight on, so
    // the bend ahead never pulls the view off the axis early.
    const straightOn = wanted.map((d, i) => (i > straightTo ? HATCH_AXIS_IN : d));
    averageOf(straightOn).forEach((d, i) => {
      if (i <= straightTo) averaged[i] = d;
    });
  }
  // Pinned to the exact start and end views over a short stretch at each end.
  const pin = Math.min(0.3 * total, PIN_LENGTH);
  const startSign = sideOf(yawTurn(startDir, averaged[0]!));
  const endSign = sideOf(yawTurn(averaged[N]!, endDir));
  let H = averaged.map((d, i) => {
    const s = i * ds;
    let dir = d;
    if (s < pin) dir = blendDir(startDir, dir, smoother(s / pin), startSign);
    if (s > total - pin) dir = blendDir(dir, endDir, smoother((s - (total - pin)) / pin), endSign);
    return dir.normalize();
  });
  if (straightTo > straightFrom) {
    // Settle onto the axis from the way it was facing, hold it while in the
    // hatch's mouth (so the view never reaches past the doorway's edge while the
    // outside model is still drawn), then ease into the bend: each with no kink.
    const a = straightFrom;
    const b = straightTo;
    const settle = Math.max(ds, Math.min(PIN_LENGTH, 0.8 * (b - a) * ds));
    for (let i = a; i <= b; i++) {
      const inSign = sideOf(yawTurn(H[i]!, HATCH_AXIS_IN));
      const k = smoother(Math.min(1, ((i - a) * ds) / settle));
      H[i] = blendDir(H[i]!, HATCH_AXIS_IN, k, inSign);
    }
    const bend = Math.min(BEND_LENGTH, (N - b) * ds);
    for (let i = b + 1; i < N && (i - b) * ds < bend; i++) {
      const outSign = sideOf(yawTurn(HATCH_AXIS_IN, H[i]!));
      H[i] = blendDir(HATCH_AXIS_IN, H[i]!, smoother(((i - b) * ds) / bend), outSign);
    }
  }
  if (opts.turnEvenly) {
    // A short leg that is mostly a turn: turn from the start view to the end view
    // evenly over the leg's time (timed by a plain push-then-brake run along it).
    const aMax = MARGIN * limitScale(opts) * LOOK.flights.limits.maxSpeedChange;
    const tAt = P.map((_, i) => {
      const s = i * ds;
      return s <= total / 2
        ? Math.sqrt((2 * s) / aMax)
        : 2 * Math.sqrt(total / aMax) - Math.sqrt((2 * (total - s)) / aMax);
    });
    const sign = sideOf(yawTurn(startDir, endDir));
    H = tAt.map((t) => blendDir(startDir, endDir, smoother(t / tAt[N]!), sign).normalize());
  }
  H[0] = startDir.clone();
  H[N] = endDir.clone();

  // How fast the heading turns per unit of distance (κ), and how that changes
  // along the path (κ', signed), each averaged with its neighbours only (one
  // point each side, twice) to take out grid noise: wider averaging hides sharp
  // spots from the planner, and the flight then measures over the limits.
  const kRaw = new Float64Array(N + 1);
  for (let i = 0; i < N; i++) kRaw[i] = H[i]!.angleTo(H[i + 1]!) / ds;
  kRaw[N] = kRaw[N - 1]!;
  const kappa = boxAverage(kRaw, 1, 2);
  const dRaw = new Float64Array(N + 1);
  for (let i = 0; i < N; i++) dRaw[i] = (kappa[i + 1]! - kappa[i]!) / ds;
  dRaw[N] = dRaw[N - 1]!;
  const dkappa = boxAverage(dRaw, 1, 2);

  // The fastest speed profile within the limits (a forward pass pushing as hard
  // as allowed, a backward pass braking as hard as allowed). With speed v and
  // push a, the camera turns at κ·v and its turn rate changes by κ'·v² + κ·a.
  const L = LOOK.flights.limits;
  const scale = MARGIN * limitScale(opts);
  const aMax = scale * L.maxSpeedChange;
  const wMax = scale * L.maxTurnRate;
  const alMax = scale * L.maxTurnRateChange;
  const vCap = new Float64Array(N + 1);
  for (let i = 0; i <= N; i++) {
    const k = kappa[i]!;
    const turn = k > 1e-9 ? wMax / k : Infinity;
    // Above this, no push keeps the turn-rate change within the limit.
    const dk = Math.abs(dkappa[i]!);
    const feasible = dk > 1e-9 ? Math.sqrt((alMax + k * aMax) / dk) : Infinity;
    vCap[i] = Math.min(turn, feasible);
  }
  if (opts.slowAt) {
    const i = nearest(opts.slowAt.point);
    vCap[i] = Math.min(vCap[i]!, opts.slowAt.speed);
  }
  /** Hardest push allowed at point i at speed v (negative: it must brake). */
  const pushMax = (i: number, v2: number) => {
    const k = kappa[i]!;
    return k > 1e-9 ? Math.min(aMax, (alMax - dkappa[i]! * v2) / k) : aMax;
  };
  /** Hardest braking allowed at point i at speed v (negative: it must push). */
  const brakeMax = (i: number, v2: number) => {
    const k = kappa[i]!;
    return k > 1e-9 ? Math.min(aMax, (alMax + dkappa[i]! * v2) / k) : aMax;
  };
  const v2 = new Float64Array(N + 1);
  const passes = () => {
    v2[0] = 0;
    for (let i = 0; i < N; i++)
      v2[i + 1] = Math.max(0, Math.min(vCap[i + 1]! ** 2, v2[i]! + 2 * pushMax(i, v2[i]!) * ds));
    v2[N] = 0;
    for (let i = N - 1; i >= 0; i--)
      v2[i] = Math.min(v2[i]!, Math.max(0, v2[i + 1]! + 2 * brakeMax(i + 1, v2[i + 1]!) * ds));
    v2[0] = 0;
  };
  passes();
  // No surging: speed rises once and falls once. Where it would dip and pick up
  // again, everything on the slower side of the dip is held near the dip's speed.
  for (let round = 0; opts.inside && round < 4; round++) {
    const sp = v2.map(Math.sqrt);
    let top = 0;
    sp.forEach((x, i) => {
      if (x > sp[top]!) top = i;
    });
    let changed = false;
    for (const [from, step] of [
      [0, 1],
      [N, -1],
    ] as const) {
      // Walking from an end toward the fastest point, the speed should only rise.
      let ceiling = Infinity;
      for (let i = top; i !== from - step; i -= step) {
        ceiling = Math.min(ceiling, Math.max(sp[i]!, MIN_CRUISE) * LOOK.flights.insideSurge);
        if (Math.abs(i - from) < N * 0.04) break;
        if (vCap[i]! > ceiling) {
          vCap[i] = ceiling;
          changed = true;
        }
      }
    }
    if (!changed) break;
    passes();
  }
  const vel = v2.map(Math.sqrt);
  // Time at each point (constant push between neighbouring points).
  const T = new Float64Array(N + 1);
  for (let i = 0; i < N; i++) T[i + 1] = T[i]! + (2 * ds) / (vel[i]! + vel[i + 1]! || 1e-9);
  const quickest = T[N]!;
  const startDist = start.position.distanceTo(start.target);
  const endDist = end.position.distanceTo(end.target);
  /** Distance travelled (in grid steps) at time tau of the quickest flight. */
  const stepsAt = (tau: number) => {
    let lo = 0;
    let hi = N;
    while (hi - lo > 1) {
      const m = (lo + hi) >> 1;
      if (T[m]! <= tau) lo = m;
      else hi = m;
    }
    const dt = tau - T[lo]!;
    const push = (vel[lo + 1]! ** 2 - vel[lo]! ** 2) / (2 * ds);
    return lo + clamp01((vel[lo]! * dt + 0.5 * push * dt * dt) / ds);
  };
  return {
    minSeconds: quickest + LOOK.flights.easeSeconds,
    leg: (duration) => {
      // Distance over time, averaged twice over a short stretch: the same path
      // and the same rest at both ends, but push and brake build up gradually.
      const move = duration - LOOK.flights.easeSeconds;
      const n = Math.ceil(duration * EASE_HZ);
      const raw = new Float64Array(n + 1);
      for (let i = 0; i <= n; i++) {
        const t = (i / n) * duration - LOOK.flights.easeSeconds / 2;
        raw[i] = stepsAt(clamp01(t / move) * quickest);
      }
      const reach = Math.max(1, Math.round((LOOK.flights.easeSeconds * n) / duration / 4));
      const eased = boxAverage(raw, reach, 2);
      return {
        duration,
        sample(t) {
          const k = clamp01(t / duration);
          if (k <= 0) return { position: start.position.clone(), target: start.target.clone() };
          if (k >= 1) return { position: end.position.clone(), target: end.target.clone() };
          const i = Math.min(n - 1, Math.floor(k * n));
          const at = THREE.MathUtils.lerp(eased[i]!, eased[i + 1]!, k * n - i);
          const lo = Math.min(N - 1, Math.floor(at));
          const f = clamp01(at - lo);
          const position = P[lo]!.clone().lerp(P[lo + 1]!, f);
          const dir = H[lo]!.clone()
            .lerp(H[lo + 1]!, f)
            .normalize();
          const dist = THREE.MathUtils.lerp(startDist, endDist, (lo + f) / N);
          return { position, target: position.clone().addScaledVector(dir, dist) };
        },
      };
    },
  };
}

/**
 * Plan a leg (see planRaw), then measure it flown at its quickest and stretch
 * that time until every measured limit has headroom (the plan works on a grid,
 * so a sharp spot can come out a little over).
 */
function planLeg(points: THREE.Vector3[], start: Pose, end: Pose, opts: PlanOptions = {}): Plan {
  const plan = planRaw(points, start, end, opts);
  const L = LOOK.flights.limits;
  const share = CHECK_SHARE * limitScale(opts);
  const quickest = plan.leg(plan.minSeconds);
  // Stretching time by k divides speed change and turn-rate change by k², turn rate by k.
  let stretch = 1;
  for (const fps of CHECK_FPS) {
    const m = pathMetrics((t) => quickest.sample(t), plan.minSeconds, fps);
    stretch = Math.max(
      stretch,
      Math.sqrt(m.maxSpeedChange / (share * L.maxSpeedChange)),
      m.maxTurnRate / (share * L.maxTurnRate),
      Math.sqrt(m.maxTurnRateChange / (share * L.maxTurnRateChange)),
    );
  }
  return { minSeconds: plan.minSeconds * stretch, leg: plan.leg };
}

/**
 * Legs sharing `seconds` in proportion to their quickest times (so all are
 * stretched alike): never quicker than that (the limits), and never more than
 * MAX_STRETCH slower (a short hop, such as one started partway, doesn't crawl).
 */
function fitted(plans: Plan[], seconds: number): Leg[] {
  const sum = plans.reduce((a, p) => a + p.minSeconds, 0);
  const total = Math.max(sum, Math.min(seconds, sum * MAX_STRETCH));
  return plans.map((p) => p.leg((total * p.minSeconds) / sum));
}
/** One leg flown in `seconds`, or its quickest time if that's too short. */
const flown = (plan: Plan, seconds: number) => fitted([plan], seconds)[0]!;
/** One leg flown in exactly `seconds` (or its quickest), however slow that is for it. */
const atLeast = (plan: Plan, seconds: number): Leg => plan.leg(Math.max(plan.minSeconds, seconds));

/** A leg flown backwards (for flights out, which retrace the way in). */
function reversed(leg: Leg): Leg {
  return { duration: leg.duration, sample: (t) => leg.sample(leg.duration - t) };
}

/**
 * A route of N legs flown in order, with a still hold between each pair
 * (`holds[i]` follows leg i): the hatch dock or the vault door.
 */
export function route(legs: Leg[], holds: { seconds: number; kind: RouteStop["kind"] }[]): Route {
  if (holds.length !== legs.length - 1)
    throw new RangeError(`route needs ${legs.length - 1} holds for ${legs.length} legs`);
  const stops: RouteStop[] = [];
  const starts: number[] = []; // route time each leg starts
  let at = 0;
  legs.forEach((leg, i) => {
    starts.push(at);
    at += leg.duration;
    if (i < holds.length) {
      stops.push({ kind: holds[i]!.kind, at, hold: holds[i]!.seconds });
      at += holds[i]!.seconds;
    }
  });
  return {
    duration: at,
    stops,
    dockPass: stops.find((s) => s.kind === "hatch")?.at ?? null,
    sample(t) {
      for (let i = 0; i < legs.length; i++) {
        const end = starts[i]! + legs[i]!.duration;
        if (t < end || i === legs.length - 1) return legs[i]!.sample(t - starts[i]!);
        const next = i < holds.length ? end + holds[i]!.seconds : end;
        if (t < next) return legs[i]!.sample(legs[i]!.duration);
      }
      throw new RangeError("route has no legs");
    },
  };
}

/**
 * The time a route's camera is closest to the dock, or null if it never comes
 * within DOCK_PASS_RADIUS of it. Only samples the route: nothing about it changes.
 */
function dockPassOf(r: Route): number | null {
  const step = 1 / 30;
  let best = Infinity;
  let bestT = 0;
  for (let t = 0; t <= r.duration + 1e-9; t += step) {
    const d = r.sample(Math.min(t, r.duration)).position.distanceTo(DOCK);
    if (d < best) {
      best = d;
      bestT = Math.min(t, r.duration);
    }
  }
  return best < DOCK_PASS_RADIUS ? bestT : null;
}

const withDockPass = (r: Route): Route => ({ ...r, dockPass: dockPassOf(r) });

/** True when a point is inside (or right by) the station. */
export const inside = (p: THREE.Vector3) => HULL.distanceToPoint(p) < 0.5;

/** Index of the segment of `points` closest to `p`. */
function closestSegment(p: THREE.Vector3, points: THREE.Vector3[]) {
  let best = 0;
  let bestD = Infinity;
  const seg = new THREE.Line3();
  const closest = new THREE.Vector3();
  for (let i = 0; i < points.length - 1; i++) {
    seg.set(points[i]!, points[i + 1]!);
    seg.closestPointToPoint(p, true, closest);
    const d = closest.distanceTo(p);
    if (d < bestD) {
      bestD = d;
      best = i;
    }
  }
  return best;
}

/** Drop the route points already behind a start that's partway along them (inside the station). */
function fromPartway(start: THREE.Vector3, points: THREE.Vector3[]): THREE.Vector3[] {
  return inside(start) ? aheadOf(start, points) : points;
}

/** The points still ahead of `start`, a spot partway along them. */
function aheadOf(start: THREE.Vector3, points: THREE.Vector3[]): THREE.Vector3[] {
  if (points.length < 2) return points;
  return points.slice(closestSegment(start, points) + 1);
}

/**
 * The route points up to a point partway along them; those past it are dropped
 * (fromPartway reversed).
 */
function upTo(end: THREE.Vector3, points: THREE.Vector3[]): THREE.Vector3[] {
  return fromPartway(end, [...points].reverse()).reverse();
}

/**
 * The approach from a belt view at `p` toward the dock: one wide, gradual arc
 * round the station that ends on the hatch's axis (x = 0) RAY_RUN beyond
 * LINED_UP_AT, then a straight run in along the axis to the dock. The tilted
 * outer ring (RING) never comes near the axis, so there is nothing to steer
 * round: no sideways jog, and the camera never circles the station once it's
 * close. A view already close and in front just heads in. Flying out uses the
 * same points in reverse. The dock itself comes next.
 */
function approachFrom(p: THREE.Vector3): THREE.Vector3[] {
  if (p.distanceTo(DOCK) < AT_DOCK) return [];
  const r0 = Math.hypot(p.x, p.z);
  const yaw0 = Math.atan2(p.x, p.z); // 0 = straight out from the hatch
  // Close and already in front: straight in.
  if (r0 <= ARC_MIN_RADIUS && Math.abs(yaw0) < IN_FRONT) return [];
  /** On the hatch's axis, `z` out, at height `y`. */
  const onAxis = (z: number, y: number) => v(0, y, z);
  // The arc keeps at least ARC_MIN_RADIUS from the hub, so a close view behind
  // swings round the station rather than past it.
  const arcEnd = Math.min(Math.max(r0, ARC_MIN_RADIUS), LINED_UP_AT + RAY_RUN);
  const end = onAxis(arcEnd, EYE + 4); // stays above the asteroid ring until close
  let turn = -yaw0; // round to the axis (yaw 0), the short way; straight behind goes by the Vault
  turn = Math.atan2(Math.sin(turn), Math.cos(turn));
  if (Math.abs(Math.abs(turn) - Math.PI) < 1e-6) turn = -Math.PI;
  const steps = Math.max(1, Math.ceil(Math.abs(turn) / 0.45)); // a point every ~25°
  const arc: THREE.Vector3[] = [];
  for (let i = 1; i < steps; i++) {
    const f = i / steps;
    const yaw = yaw0 + turn * f;
    const r = THREE.MathUtils.lerp(r0, arcEnd, f);
    const y = THREE.MathUtils.lerp(p.y, end.y, f);
    arc.push(v(Math.sin(yaw) * r, y, Math.cos(yaw) * r));
  }
  // The straight run in: points on the axis, easing down to the dock's height.
  const run = [0.75, 0.45]
    .map((f) => DOCK.z + (arcEnd - DOCK.z) * f)
    .filter((z) => z < arcEnd - 1)
    .map((z) => onAxis(z, THREE.MathUtils.lerp(DOCK.y, end.y, (z - DOCK.z) / (arcEnd - DOCK.z))));
  return [...arc, end, ...run];
}

/**
 * The rest of the way to a room from `start` (the path so far: the dock, or a
 * spot inside the station): one leg into the room, or, the first Vault visit,
 * a leg to the vault door and the glide in after it opens.
 */
function legsToRoom(
  room: StationRoom,
  start: THREE.Vector3[],
  startPose: Pose,
  door: boolean,
  inside: boolean,
) {
  const path = hatchToRoom(room);
  const end = roomPose(room);
  if (!door) {
    const pts = [...start, ...path.toRoom];
    const plan = planLeg(pts, startPose, end, {
      endBlendFrom: path.toRoom[0]!,
      throughHatch: true,
      inside,
    });
    return { plan, glide: null };
  }
  const atDoor: Pose = {
    position: path.stop.clone(),
    target: v(VAULT_DOOR.x, VAULT_DOOR.centreY, HALL.z),
  };
  const plan = planLeg([...start, path.stop], startPose, atDoor, {
    throughHatch: true,
    endBlendFrom: path.toHallway.at(-1)!,
    inside,
  });
  // After the door opens, glide in with the robot, arriving as it sits down.
  const glide = atLeast(
    planLeg([path.stop, ...path.toRoom], atDoor, end, { turnEvenly: true }),
    VAULT_GREETING.seated - VAULT_GREETING.swing,
  );
  return { plan, glide };
}

/**
 * Two curves that meet at the dock (the approach and the way in), as one run of
 * close-spaced points: each keeps its own shape, and the corner between them is
 * rounded off within a short distance of the dock.
 */
function joinedAtDock(approach: THREE.Vector3[], station: THREE.Vector3[]): THREE.Vector3[] {
  const dense = (pts: THREE.Vector3[]) => {
    const kept = pts.filter((p, i) => i === 0 || p.distanceTo(pts[i - 1]!) > 1e-4);
    if (kept.length < 2) return kept;
    const curve = new THREE.CatmullRomCurve3(kept, false, "centripetal");
    return curve.getSpacedPoints(Math.max(2, Math.ceil(curve.getLength() / 0.1)));
  };
  const clear = (p: THREE.Vector3) => p.distanceTo(DOCK) > DOCK_ROUNDING;
  const a = dense(approach);
  const b = dense(station);
  return [
    a[0]!,
    ...a.slice(1).filter(clear),
    DOCK.clone(),
    ...b.slice(0, -1).filter(clear),
    b.at(-1)!,
  ];
}

/**
 * The legs from the dock into each room never depend on where the flight
 * started, so each is planned once. Plans are never changed after they're made
 * (every sample is a fresh pose), so sharing them between routes is safe.
 */
const fromDockPlans = new Map<string, ReturnType<typeof legsToRoom>>();
function legsFromDock(room: StationRoom, door: boolean) {
  const key = `${room}:${door ? "vault door" : "straight in"}`;
  let legs = fromDockPlans.get(key);
  if (!legs) {
    legs = legsToRoom(room, [DOCK.clone(), ...hatchToRoom(room).toHallway], dockPose(), door, true);
    fromDockPlans.set(key, legs);
  }
  return legs;
}

/**
 * Plan the legs from the dock ahead of time. The page does this once it's idle
 * (below), so the first click into the station doesn't pay for planning them,
 * nor for the browser's first run through this maths.
 */
const WARM_PLANS: [StationRoom, boolean][] = [
  ["planner", false],
  ["finance", false],
  ["finance", true],
];
export function warmStationRoutes() {
  for (const [room, door] of WARM_PLANS) legsFromDock(room, door);
}
type Idle = { timeRemaining(): number };
const whenIdle = (globalThis as { requestIdleCallback?: (run: (d: Idle) => void) => number })
  .requestIdleCallback;
/** One plan per idle period, the next after it, so no single callback holds the page up. */
function warmNext(i: number) {
  if (!whenIdle || i >= WARM_PLANS.length) return;
  whenIdle((deadline) => {
    // Little time left in this idle period: wait for the next one.
    if (deadline.timeRemaining() < 5) return warmNext(i);
    legsFromDock(...WARM_PLANS[i]!);
    warmNext(i + 1);
  });
}
warmNext(0);

/** True for a camera at the dock or past it on the way in (between the dock and the hatch). */
const atOrPastDock = (p: THREE.Vector3) =>
  !inside(p) && p.z <= DOCK.z + DOCK_TOLERANCE && Math.hypot(p.x, p.y - DOCK.y) < PAST_DOCK_RADIUS;

/** The vault door hold, while the robot opens it. */
const VAULT_HOLD = { seconds: VAULT_GREETING.swing, kind: "vault" } as const;

/** Into a control room from outside (the belt view), stopping at the dock while the hatch opens. */
export function routeIn(room: StationRoom, from: Pose, opts: { stopAtDoor: boolean }): Route {
  const door = opts.stopAtDoor && room === "finance";
  const seconds = withSwing(LOOK.flights.toStationSeconds, from.position);
  const path = hatchToRoom(room);
  if (inside(from.position) || atOrPastDock(from.position)) {
    // Already at the dock, past it or in: carry on from here, with no hatch stop
    // and never back toward the dock.
    const lead = inside(from.position) ? [] : [DOCK.clone()];
    if (door) {
      const rest = aheadOf(from.position, [...lead, ...path.toHallway, path.stop]).slice(0, -1);
      const { plan, glide } = legsToRoom(room, [from.position.clone(), ...rest], from, true, true);
      return route([flown(plan, seconds), glide!], [VAULT_HOLD]);
    }
    const rest = aheadOf(from.position, [...lead, ...path.toHallway, ...path.toRoom]).slice(0, -1);
    const pts = [from.position.clone(), ...rest, roomPose(room).position];
    const plan = planLeg(pts, from, roomPose(room), {
      endBlendFrom: path.toRoom[0]!,
      throughHatch: true,
      inside: true,
    });
    return route([flown(plan, seconds)], []);
  }
  const approach = planLeg(
    [from.position.clone(), ...approachFrom(from.position), DOCK.clone()],
    from,
    dockPose(),
    { faceHatchUntil: DOCK },
  );
  const { plan, glide } = legsFromDock(room, door);
  const legs = fitted([approach, plan], seconds);
  const hatch = { seconds: LOOK.flights.hatchDoor.holdSeconds, kind: "hatch" } as const;
  return glide ? route([...legs, glide], [hatch, VAULT_HOLD]) : route(legs, [hatch]);
}

/**
 * Out of a control room, back to the belt view `to`: the flight in, played in
 * reverse as one continuous leg that slows through the dock without stopping (the
 * hatch door is already open). It backs out facing where it came from (the robot,
 * the hallway, the hub, then the whole station shrinking away) and settles on the
 * belt view, so it never has to turn round. Starting partway (Back pressed
 * mid-flight), it backs out from wherever the camera is.
 */
export function routeOut(room: StationRoom, from: Pose, to: Pose): Route {
  const seconds = withSwing(LOOK.flights.fromStationSeconds, to.position);
  const approach = inside(to.position) ? [] : approachFrom(to.position);
  if (!inside(from.position)) {
    // Still outside (Back pressed before the hatch): retrace the approach out to the belt view.
    const way = [to.position.clone(), ...approach, DOCK.clone()];
    const pts = [...way.slice(0, closestSegment(from.position, way) + 1), from.position.clone()];
    const plan = planLeg(pts, to, from, { faceHatchUntil: from.position });
    return withDockPass(route([reversed(flown(plan, seconds))], []));
  }
  const path = hatchToRoom(room);
  const station = [...path.toHallway, ...path.toRoom.slice(0, -1)];
  // The same two curves as the flight in, joined at the dock with a short rounding.
  const pts = joinedAtDock(
    [to.position.clone(), ...approach, DOCK.clone()],
    // (The dock leads the station points, so a start between it and the hatch
    // keeps only the dock, and the camera never steps inward before heading out.)
    [...upTo(from.position, [DOCK.clone(), ...station]), from.position.clone()],
  );
  const atRoom = from.position.distanceTo(roomPose(room).position) < 0.05;
  const plan = planLeg(pts, to, from, {
    faceHatchUntil: DOCK,
    throughHatch: true,
    endBlendFrom: atRoom ? path.toRoom[0]! : 0.9,
    slowAt: { point: DOCK, speed: DOCK_PASS_SPEED },
  });
  return withDockPass(route([reversed(flown(plan, seconds))], []));
}

/** From one control room to the other, through the hallways and the hub. */
export function routeBetween(
  fromRoom: StationRoom,
  toRoom: StationRoom,
  from: Pose,
  opts: { stopAtDoor: boolean },
): Route {
  // Still outside (switched rooms early in the flight in): go in through the hatch to the other room.
  if (!inside(from.position)) return routeIn(toRoom, from, opts);
  const door = opts.stopAtDoor && toRoom === "finance";
  const a = towards(fromRoom);
  const out = roomToHub(fromRoom);
  const hub = [v(a * 0.9, EYE + 0.1, 0.35), v(0, EYE + 0.15, 0.55), v(-a * 0.9, EYE + 0.1, 0.35)];
  const inHall = hatchToRoom(toRoom).toHallway.at(-1)!;
  const first = fromPartway(from.position, [roomPose(fromRoom).position, ...out, ...hub, inHall]);
  const { plan, glide } = legsToRoom(toRoom, [from.position.clone(), ...first], from, door, false);
  // Room to room keeps its own time (only the flights in and out got quicker).
  const leg = atLeast(plan, LOOK.flights.roomToRoomSeconds);
  return glide ? route([leg, glide], [VAULT_HOLD]) : route([leg], []);
}
