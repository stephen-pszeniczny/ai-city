// The traffic schedule: which rockets fly and when. Pure (no rendering), seeded and pooled.
//
// There are always LOOK.traffic.minInAir to maxInAir rockets in the air (ambient, returning and
// data rockets together). Data rockets go first, then an asteroid's returning rocket when its
// time comes, then ambient ones. While `hold` is true (a computer screen is open) only enough
// are launched to keep minInAir flying; flights in the air still land.
//
// Drawing a path is slow (1 to 43 ms, far more on the first call), so a tick draws AT MOST
// ONE path. Paths are drawn ahead of need and kept ready: one ambient path, one return path
// for each asteroid about to fly (LOOK prepSec before it is due) and one for the data route at
// the head of the queue. A path ready for longer than LOOK staleSec is drawn again, since the
// world has turned on. A launch takes a ready path, so nothing is drawn at launch time; its
// start is moved to the real launch time (the ends are live, so the path still joins its pads).
//
// Flight records are pooled (maxInAir of them), and `launched` / `landed` are reused arrays,
// valid until the next tick: nothing is allocated per tick once the paths are drawn.
import * as THREE from "three";

import type { BuildingId } from "../../api";
import { mulberry32 } from "../../interior/robotBrain.ts";
import { LOOK } from "../look.ts";
import { ASTEROIDS } from "../space/orbit.ts";
import type { QualityLevel } from "../quality.ts";
import type { AsteroidId } from "../surfaceLayout.ts";
import type { Vec3 } from "./padPoints.ts";
import { AMBIENT_STYLES, DATA_STYLE, ROCKET_STYLES, type RocketStyle } from "./rocketStyles.ts";
import { ease } from "./flightEase.ts";
import {
  ambientDrawing,
  pointAt,
  returnDrawing,
  shiftStart,
  type Drawing,
  type PathContext,
  type TrafficPath,
} from "./trafficPaths.ts";

/** A data rocket's route (Task 5 moves this to traffic/beltRoute.ts). */
export type BeltRoute = "career>jobs" | "jobs>finance";

export type Destination =
  | { kind: "building"; id: BuildingId; home: boolean }
  | { kind: "outbound" }
  /** Landing on the station's top pad. */
  | { kind: "station" };

export type Flight = {
  /** Counts up with every launch. */
  id: number;
  style: RocketStyle;
  path: TrafficPath;
  startedAt: number;
  dest: Destination;
};

/** How paths are drawn: the real ones by default, stubs in tests, the data path from Task 6. */
export type PathFactories = {
  /** A factory gives the path, or a Drawing that makes it one try per tick. */
  ambient(seed: number, t0: number, ctx: PathContext): TrafficPath | Drawing;
  ret(id: AsteroidId, seed: number, t0: number, ctx: PathContext): TrafficPath | Drawing;
  /** Without one, data routes wait in the queue until `attachDataPath` gives one. */
  data?(route: BeltRoute, seed: number, t0: number, ctx: PathContext): TrafficPath | Drawing;
};

export type ScheduleOpts = {
  /** The flight count is the same on every level; kept so a level can change it later. */
  quality: QualityLevel;
  seed: number;
  ctx: PathContext;
  paths?: Partial<PathFactories>;
};

export type TickResult = { launched: Flight[]; landed: number[] };

export type Schedule = {
  /** `launched` and `landed` (flight ids) are reused: read them before the next tick. */
  tick(t: number, hold: boolean, inView: (p: Vec3) => boolean): TickResult;
  inAir(): readonly Flight[];
  /** Queue a data rocket. False when the queue is full (it is never dropped otherwise). */
  enqueueData(route: BeltRoute): boolean;
  /** Where data paths come from; routes queued before it was attached then fly. */
  attachDataPath(factory: NonNullable<PathFactories["data"]>): void;
};

const T = LOOK.traffic;
const IDS = ASTEROIDS.map((a) => a.id as AsteroidId);
const DEST_OF_ROUTE: Record<BeltRoute, BuildingId> = {
  "career>jobs": "jobs",
  "jobs>finance": "finance",
};
// Destinations are shared constants, so a launch allocates none.
const OUTBOUND: Destination = { kind: "outbound" };
const STATION: Destination = { kind: "station" };
const HOME: Record<string, Destination> = {};
const THERE: Record<string, Destination> = {};
for (const id of [...IDS, "finance", "planner"] as BuildingId[]) {
  HOME[id] = { kind: "building", id, home: true };
  THERE[id] = { kind: "building", id, home: false };
}

type Ready = { path: TrafficPath | null; at: number };
const empty = (): Ready => ({ path: null, at: -Infinity });
const between = (rng: () => number, range: readonly number[]): number =>
  range[0]! + rng() * (range[1]! - range[0]!);
const QUEUE = T.dataQueueMax;
const CROSS_AT = [0.2, 0.35, 0.5, 0.65, 0.8];

export function createSchedule(opts: ScheduleOpts): Schedule {
  const rng = mulberry32(opts.seed * 2654435761 + 1);
  const ctx = opts.ctx;
  const make: PathFactories = {
    ambient: opts.paths?.ambient ?? ambientDrawing,
    ret: opts.paths?.ret ?? returnDrawing,
    data: opts.paths?.data,
  };
  let ambientSeed = opts.seed * 31 + 1;
  let returnSeed = opts.seed * 17 + 5;
  let dataSeed = opts.seed * 13 + 3;
  let nextId = 1;

  // The pooled flights.
  const pool: Flight[] = [];
  const used: boolean[] = [];
  for (let i = 0; i < T.maxInAir; i++) {
    pool.push({
      id: 0,
      style: DATA_STYLE,
      path: null as unknown as TrafficPath,
      startedAt: 0,
      dest: OUTBOUND,
    });
    used.push(false);
  }
  const air: Flight[] = [];
  const launched: Flight[] = [];
  const landed: number[] = [];
  const result: TickResult = { launched, landed };

  // What is ready, and what is due.
  const ambient = empty();
  const rets: Ready[] = IDS.map(empty);
  const dueAt = new Float64Array(IDS.length);
  const dataReady = empty();
  const queue: BuildingId[] = [];
  const routes: BeltRoute[] = [];
  let qHead = 0;
  let qLen = 0;
  routes.length = QUEUE;
  queue.length = QUEUE;
  let started = false;
  let ambientAt = 0;
  let lastLaunch = -Infinity;
  /** Since when the sky has held fewer than minInAir (-1 while it has not). */
  let emptySince = -1;
  const scratch = new THREE.Vector3();
  /** Is the path seen across the view: at least crossMinSeen of the points along it are inside the camera's frustum? */
  const crosses = (p: TrafficPath, inView: (v: Vec3) => boolean): boolean => {
    let seen = 0;
    for (const u of CROSS_AT) if (inView(pointAt(p, ease(u), scratch))) seen++;
    return seen >= T.crossMinSeen;
  };

  const stale = (r: Ready, t: number) => r.path === null || t - r.at > T.staleSec;

  function init(t: number): void {
    started = true;
    ambientAt = t + between(rng, T.ambientEverySec);
    const [lo, hi] = T.returnEverySec;
    for (let i = 0; i < IDS.length; i++) {
      let d = t + lo! * 0.3 + rng() * (hi! - lo! * 0.3);
      // No two leave within a launch gap of each other.
      for (let k = 0; k < IDS.length * 4; k++) {
        let clash = false;
        for (let j = 0; j < i; j++) if (Math.abs(dueAt[j]! - d) < T.launchGapSec * 2) clash = true;
        if (!clash) break;
        d += T.launchGapSec * 2.1;
      }
      dueAt[i] = d;
    }
  }

  /** The draw in progress, if any: it gets one try per tick until it ends. */
  let drawing: { d: Drawing; into: Ready; at: number } | null = null;
  const isDrawing = (x: TrafficPath | Drawing): x is Drawing => "step" in x;
  /** Start drawing into `into` (a ready path is taken at once; a Drawing gets its first try now). */
  function begin(into: Ready, made: TrafficPath | Drawing, t: number): void {
    if (!isDrawing(made)) {
      into.path = made;
      into.at = t;
      return;
    }
    drawing = { d: made, into, at: t };
    stepDrawing();
  }
  function stepDrawing(): void {
    const cur = drawing!;
    const path = cur.d.step();
    if (path) {
      cur.into.path = path;
      cur.into.at = cur.at;
      drawing = null;
    }
  }

  /** Make one try at one path, if any is wanted. At most one try per tick, whatever the order of need. */
  function drawOne(t: number, hold: boolean): void {
    if (drawing) return stepDrawing();
    const aim = t + T.staleSec / 2; // launches happen about halfway through a path's shelf life
    if (!hold && qLen > 0 && make.data && stale(dataReady, t)) {
      return begin(dataReady, make.data(routes[qHead]!, dataSeed++, aim, ctx), t);
    }
    if (ambient.path === null) {
      return begin(ambient, make.ambient(ambientSeed++, aim, ctx), t);
    }
    if (!hold) {
      let pick = -1;
      for (let i = 0; i < IDS.length; i++) {
        if (dueAt[i]! > t + T.prepSec || !stale(rets[i]!, t)) continue;
        if (pick < 0 || dueAt[i]! < dueAt[pick]!) pick = i;
      }
      if (pick >= 0) {
        const made = make.ret(IDS[pick]!, returnSeed++, Math.max(dueAt[pick]!, t), ctx);
        return begin(rets[pick]!, made, t);
      }
    }
    if (stale(ambient, t)) begin(ambient, make.ambient(ambientSeed++, aim, ctx), t);
  }

  function launch(t: number, r: Ready, style: RocketStyle, dest: Destination): Flight | null {
    const path = r.path;
    if (!path) return null;
    let slot = used.indexOf(false);
    if (slot < 0) return null;
    // Move the start to now: the path's ends follow the moving pads.
    shiftStart(path, t);
    used[slot] = true;
    const f = pool[slot]!;
    f.id = nextId++;
    f.style = style;
    f.path = path;
    f.startedAt = t;
    f.dest = dest;
    air.push(f);
    launched.push(f);
    r.path = null;
    lastLaunch = t;
    return f;
  }

  const launchData = (t: number): boolean => {
    const dest = THERE[queue[qHead]!]!;
    if (!launch(t, dataReady, DATA_STYLE, dest)) return false;
    qHead = (qHead + 1) % QUEUE;
    qLen--;
    return true;
  };

  function pickLaunch(t: number, hold: boolean, inView: (p: Vec3) => boolean): void {
    const count = air.length;
    // The last flights in the sky are replaced a few seconds before they land, so it is never empty.
    let fresh = 0;
    for (const f of air) if (t < f.startedAt + f.path.seconds - T.overlapSec) fresh++;
    const ending = !hold && fresh < T.minInAir && count > 0;
    if (fresh >= T.minInAir) emptySince = -1;
    if (count >= T.maxInAir) return;
    const forced = count < T.minInAir || ending;
    if (hold && !forced) return;
    const spaced = t - lastLaunch >= T.launchGapSec;
    if (!forced && !spaced) return;
    if (!hold) {
      if (qLen > 0 && dataReady.path && launchData(t)) return;
      let pick = -1;
      for (let i = 0; i < IDS.length; i++) {
        if (dueAt[i]! > t || !rets[i]!.path) continue;
        if (pick < 0 || dueAt[i]! < dueAt[pick]!) pick = i;
      }
      if (pick >= 0) {
        const id = IDS[pick]!;
        if (launch(t, rets[pick]!, ROCKET_STYLES[id], HOME[id]!)) {
          dueAt[pick] = t + between(rng, T.returnEverySec);
          return;
        }
      }
    }
    const wantsAmbient = forced || t >= ambientAt;
    if (wantsAmbient && ambient.path) {
      const p = ambient.path;
      // An ambient rocket should cross the view: some point along it is seen. One that does
      // not is drawn again with the next seed; but the sky never sits empty longer than
      // emptyLaunchSec, so after that the next one flies wherever it goes.
      shiftStart(p, t);
      if (forced && emptySince < 0) emptySince = t;
      const patient = forced && t - emptySince < T.emptyLaunchSec;
      if (!crosses(p, inView) && (patient || !forced)) {
        ambient.path = null;
        ambientAt = Math.min(ambientAt, t + 2);
        return;
      }
      const style = AMBIENT_STYLES[Math.floor(rng() * AMBIENT_STYLES.length)]!;
      const dest = p.kind !== "inbound" ? OUTBOUND : p.home ? THERE[p.home]! : STATION;
      if (launch(t, ambient, style, dest)) ambientAt = t + between(rng, T.ambientEverySec);
      return;
    }
    if (forced) {
      // Nothing ambient is ready: any ready path is better than an empty sky.
      for (let i = 0; i < IDS.length; i++) {
        const id = IDS[i]!;
        if (rets[i]!.path && launch(t, rets[i]!, ROCKET_STYLES[id], HOME[id]!)) {
          dueAt[i] = t + between(rng, T.returnEverySec);
          return;
        }
      }
    }
  }

  return {
    tick(t, hold, inView) {
      if (!started) init(t);
      launched.length = 0;
      landed.length = 0;
      for (let i = air.length - 1; i >= 0; i--) {
        const f = air[i]!;
        if (t < f.startedAt + f.path.seconds) continue;
        landed.push(f.id);
        used[pool.indexOf(f)] = false;
        for (let k = i; k < air.length - 1; k++) air[k] = air[k + 1]!;
        air.length--;
      }
      pickLaunch(t, hold, inView);
      drawOne(t, hold);
      return result;
    },
    inAir: () => air,
    attachDataPath(factory) {
      make.data = factory;
    },
    enqueueData(route) {
      if (qLen >= QUEUE) return false;
      const tail = (qHead + qLen) % QUEUE;
      routes[tail] = route;
      queue[tail] = DEST_OF_ROUTE[route];
      qLen++;
      return true;
    },
  };
}
