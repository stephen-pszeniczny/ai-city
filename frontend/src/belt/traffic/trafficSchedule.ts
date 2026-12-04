// The traffic schedule: which rockets fly and when. Pure (no rendering), seeded and pooled.
//
// Plain rockets (everything but data rockets) launch about once a minute (LOOK plainEverySec), at most
// one of them in the air at a time, so the sky is often empty. Each asteroid has its own rocket, which
// is always somewhere: parked on its own pad, parked in another asteroid's visitor bay, or in flight
// (`fleet()`). A launch slot is either a visit (a rocket at home flies to another asteroid's free bay),
// a homecoming (a visitor whose stay is over flies back; it goes before any new visit, so the bays
// never fill up) or, now and then (LOOK ambientShare), an ambient rocket from the Post Office's hangars
// or the station's top pad. A bay is reserved when a visit is chosen, so no pad or bay ever holds two
// rockets and nothing launches toward a taken bay. Data rockets go first, in order. A data rocket leaves its
// route's source bay and lands in its destination's bay, so it waits while either is taken; it claims the
// destination at launch, stays parked there for the visit stay range, then (with a `dataOut` path factory)
// flies out of the belt, freeing the bay as it goes. `claimBay` / `releaseBay` let outside callers hold a bay.
// While `hold` is true (a computer screen is open) nothing launches; flights in the air still land.
//
// Drawing a path is slow (1 to 43 ms, far more on the first call), so a tick draws AT MOST
// ONE path. The path for the next launch is drawn ahead (LOOK prepSec before it is due) and kept ready;
// the data route at the head of the queue likewise. A path ready for longer than LOOK staleSec is drawn
// again, since the world has turned on. A launch takes a ready path, so nothing is drawn at launch time;
// its start is moved to the real launch time (the ends are live, so the path still joins its pads).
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
import type { BeltRoute } from "./beltRoute.ts";
import type { Vec3 } from "./padPoints.ts";
import { AMBIENT_STYLES, DATA_STYLE, ROCKET_STYLES, type RocketStyle } from "./rocketStyles.ts";
import { PRE_SEC } from "./dataRoll.ts";
import { ease } from "./flightEase.ts";
import {
  ambientDrawing,
  type AmbientWant,
  leaveDrawing,
  pointAt,
  shiftStart,
  visitDrawing,
  type Drawing,
  type PathContext,
  type TrafficPath,
} from "./trafficPaths.ts";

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
  /** The asteroid whose own rocket this is (visits and homecomings), if any. */
  rocket?: AsteroidId;
  /** Ambient flights: which ambient spot (0 and 1 the Post Office's hangars, 2 the station's top pad) it left or lands on. */
  spot?: number;
  /** The rocket stays parked where it lands (an ambient arrival, a data rocket in a bay) instead of hiding. */
  stays?: boolean;
  /** A data rocket flying out of the belt: the asteroid whose bay it was parked in (that very rocket flies). */
  leavesBay?: AsteroidId;
};

/** How paths are drawn: the real ones by default, stubs in tests, the data path from Task 6. */
export type PathFactories = {
  /** A factory gives the path, or a Drawing that makes it one try per tick. */
  ambient(seed: number, t0: number, ctx: PathContext, want?: AmbientWant): TrafficPath | Drawing;
  /** A rocket from its own pad to `to`'s visitor bay. */
  visit(
    from: AsteroidId,
    to: AsteroidId,
    seed: number,
    t0: number,
    ctx: PathContext,
  ): TrafficPath | Drawing;
  /** A visitor in `host`'s bay back to its own pad at `own`. */
  leave(
    host: AsteroidId,
    own: AsteroidId,
    seed: number,
    t0: number,
    ctx: PathContext,
  ): TrafficPath | Drawing;
  /** Without one, data routes wait in the queue until `attachDataPath` gives one. */
  data?(route: BeltRoute, seed: number, t0: number, ctx: PathContext): TrafficPath | Drawing;
  /** A data rocket parked in `host`'s bay out of the belt. Without one it stays until `releaseBay`. */
  dataOut?(host: AsteroidId, seed: number, t0: number, ctx: PathContext): TrafficPath | Drawing;
};

export type ScheduleOpts = {
  /** The flight count is the same on every level; kept so a level can change it later. */
  quality: QualityLevel;
  seed: number;
  ctx: PathContext;
  paths?: Partial<PathFactories>;
};

export type TickResult = { launched: Flight[]; landed: number[] };

/** Where a rocket is parked: an asteroid's own pad (0) or its visitor bay (1). The objects are shared constants. */
export type Spot = { readonly asteroid: AsteroidId; readonly pad: number };
/** One of the seven asteroid rockets: parked at `at`, or in the air (`at` is null). */
export type FleetEntry = { readonly id: AsteroidId; at: Spot | null };

/** An ambient spot: a Post Office hangar (asteroid "mail", pad 1 or 2) or the station's top pad (asteroid null). */
export type AmbientSpot = {
  readonly asteroid: AsteroidId | null;
  readonly pad: number;
  style: RocketStyle | null;
};

export type Schedule = {
  /** `launched` and `landed` (flight ids) are reused: read them before the next tick. */
  tick(t: number, hold: boolean, inView: (p: Vec3) => boolean): TickResult;
  inAir(): readonly Flight[];
  /** The seven asteroid rockets, always: each is parked on a pad or in a bay, or flying. Stable objects, updated by `tick`. */
  fleet(): readonly FleetEntry[];
  /** The three ambient spots: the rocket parked there (its style), or null when empty. Stable objects, updated by `tick`. */
  ambientSpots(): readonly AmbientSpot[];
  /** Is a data rocket parked in this asteroid's bay (it stays until `releaseBay`)? */
  dataHeld(id: BuildingId): boolean;
  /** Queue a data rocket. False when the queue is full (it is never dropped otherwise). */
  enqueueData(route: BeltRoute): boolean;
  /** Where data paths come from; routes queued before it was attached then fly. `out` draws the way out of a bay: with it a parked data rocket leaves after its stay. */
  attachDataPath(
    factory: NonNullable<PathFactories["data"]>,
    out?: NonNullable<PathFactories["dataOut"]>,
  ): void;
  /** Can a rocket land in this asteroid's bay now: no visitor parked, none on its way, no claim? (Rooms and the Post Office have no bay: always true.) */
  bayFree(id: BuildingId): boolean;
  /** Hold this asteroid's bay for a data rocket that lands and waits there; false when it is taken. */
  claimBay(id: BuildingId): boolean;
  /** Let go of a claim, and send a parked data rocket on its way out now (a no-op when there is neither). */
  releaseBay(id: BuildingId): void;
};

const T = LOOK.traffic;
const IDS = ASTEROIDS.map((a) => a.id as AsteroidId);
/** The asteroids with a visitor bay: all but the Post Office. */
const BAYED: AsteroidId[] = IDS.filter((id) => id !== "mail");
const isBayed = (id: string): boolean => (BAYED as string[]).includes(id);
const DEST_OF_ROUTE: Record<BeltRoute, BuildingId> = {
  "career>jobs": "jobs",
  "jobs>finance": "finance",
};
/** Where a route's data rocket takes off: that asteroid's visitor bay. */
const SOURCE_OF_ROUTE: Record<BeltRoute, BuildingId> = {
  "career>jobs": "career",
  "jobs>finance": "jobs",
};
// Destinations are shared constants, so a launch allocates none.
const OUTBOUND: Destination = { kind: "outbound" };
const STATION: Destination = { kind: "station" };
const HOME: Record<string, Destination> = {};
const THERE: Record<string, Destination> = {};
const PAD: Record<string, Spot> = {};
const BAY: Record<string, Spot> = {};
for (const id of [...IDS, "finance", "planner"] as BuildingId[]) {
  HOME[id] = { kind: "building", id, home: true };
  THERE[id] = { kind: "building", id, home: false };
}
for (const id of IDS) {
  PAD[id] = { asteroid: id, pad: 0 };
  BAY[id] = { asteroid: id, pad: 1 };
}

type Ready = { path: TrafficPath | null; at: number };
const empty = (): Ready => ({ path: null, at: -Infinity });
const between = (rng: () => number, range: readonly number[]): number =>
  range[0]! + rng() * (range[1]! - range[0]!);
const QUEUE = T.dataQueueMax;
const CROSS_AT = [0.2, 0.35, 0.5, 0.65, 0.8];

/** What the next plain launch is: chosen a little ahead, so its path can be drawn in time. */
type Plan = {
  kind: "none" | "visit" | "leave" | "ambient";
  /** Ambient: the spot, and whether its parked rocket leaves (otherwise a rocket arrives). */
  spot: 0 | 1 | 2;
  outbound: boolean;
  /** The rocket (index into the fleet) for a visit or homecoming, and the bay's asteroid. */
  rocket: number;
  host: AsteroidId;
};

export function createSchedule(opts: ScheduleOpts): Schedule {
  const rng = mulberry32(opts.seed * 2654435761 + 1);
  const ctx = opts.ctx;
  const make: PathFactories = {
    ambient: opts.paths?.ambient ?? ambientDrawing,
    visit: opts.paths?.visit ?? visitDrawing,
    leave: opts.paths?.leave ?? leaveDrawing,
    data: opts.paths?.data,
    dataOut: opts.paths?.dataOut,
  };
  let ambientSeed = opts.seed * 31 + 1;
  let visitSeed = opts.seed * 17 + 5;
  let dataSeed = opts.seed * 13 + 3;
  let outSeed = opts.seed * 19 + 7;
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

  // The fleet: every asteroid's own rocket, parked at home to begin with.
  const fleet: FleetEntry[] = IDS.map((id) => ({ id, at: PAD[id]! }));
  const stayUntil = new Float64Array(IDS.length);
  /** Which rocket (fleet index) is parked in each asteroid's bay, or -1. */
  const holder = new Int8Array(IDS.length).fill(-1);
  /** A data rocket parked in a bay is held by this marker (never a fleet index). */
  const DATA = 100;
  let dataOut = 0;
  /** When each bay's parked data rocket may leave (Infinity: never, or not parked). */
  const dataStay = new Float64Array(IDS.length).fill(Infinity);
  /** The way out for the data rocket parked in this bay (an index into IDS), drawn ahead. */
  const outReady = empty();
  let outHost = -1;
  /** The ambient spots; some start with a rocket, chosen by the seed. */
  const spots: AmbientSpot[] = [
    { asteroid: "mail", pad: 1, style: null },
    { asteroid: "mail", pad: 2, style: null },
    { asteroid: null, pad: 0, style: null },
  ];
  for (const sp of spots) {
    if (rng() < 0.5) sp.style = AMBIENT_STYLES[Math.floor(rng() * AMBIENT_STYLES.length)]!;
  }
  /** Bays with a visit or data rocket on its way, and bays an outside caller holds. */
  const reserved: boolean[] = IDS.map(() => false);
  const claimed: boolean[] = IDS.map(() => false);
  /** A data rocket's source bay is held from launch until it has lifted off (its roll-out, erect and hold). */
  const sourceUntil = new Float64Array(IDS.length).fill(-Infinity);
  let now = 0;
  const idx = (id: string): number => IDS.indexOf(id as AsteroidId);
  const bayFree = (id: BuildingId): boolean => {
    const i = isBayed(id) ? idx(id) : -1;
    return i < 0 || (holder[i]! < 0 && !reserved[i] && !claimed[i] && now >= sourceUntil[i]!);
  };

  // What is ready, and what is due.
  const plan: Plan = { kind: "none", rocket: -1, host: "jobs", spot: 0, outbound: false };
  const planReady = empty();
  const dataReady = empty();
  const queue: BuildingId[] = [];
  const routes: BeltRoute[] = [];
  let qHead = 0;
  let qLen = 0;
  routes.length = QUEUE;
  queue.length = QUEUE;
  let started = false;
  let nextPlainAt = 0;
  let lastLaunch = -Infinity;
  const scratch = new THREE.Vector3();
  const pickBuf: number[] = [];
  /** Is the path seen across the view: at least crossMinSeen of the points along it are inside the camera's frustum? */
  const crosses = (p: TrafficPath, inView: (v: Vec3) => boolean): boolean => {
    let seen = 0;
    for (const u of CROSS_AT) if (inView(pointAt(p, ease(u), scratch))) seen++;
    return seen >= T.crossMinSeen;
  };

  const stale = (r: Ready, t: number) => r.path === null || t - r.at > T.staleSec;
  const plainInAir = (): number => {
    let n = 0;
    for (const f of air) if (f.style !== DATA_STYLE) n++;
    return n;
  };

  function init(t: number): void {
    started = true;
    nextPlainAt = t + between(rng, T.plainEverySec);
  }

  /** Choose the next plain launch: a due homecoming, else (now and then) an ambient rocket, else a visit. */
  function choose(t: number): void {
    const when = Math.max(nextPlainAt, t);
    let due = -1;
    for (let i = 0; i < fleet.length; i++) {
      const at = fleet[i]!.at;
      if (!at || at.pad !== 1 || stayUntil[i]! > when) continue;
      if (due < 0 || stayUntil[i]! < stayUntil[due]!) due = i;
    }
    if (due >= 0) {
      plan.kind = "leave";
      plan.rocket = due;
      plan.host = fleet[due]!.at!.asteroid;
      return;
    }
    if (rng() >= T.ambientShare) {
      // A visit: a rocket at home to a free bay that is not its own.
      pickBuf.length = 0;
      for (let i = 0; i < fleet.length; i++)
        if (fleet[i]!.at === PAD[fleet[i]!.id]) pickBuf.push(i);
      if (pickBuf.length > 0) {
        const r = pickBuf[Math.floor(rng() * pickBuf.length)]!;
        pickBuf.length = 0;
        for (const b of BAYED) if (b !== fleet[r]!.id && bayFree(b)) pickBuf.push(idx(b));
        if (pickBuf.length > 0) {
          const h = pickBuf[Math.floor(rng() * pickBuf.length)]!;
          plan.kind = "visit";
          plan.rocket = r;
          plan.host = IDS[h]!;
          reserved[h] = true;
          return;
        }
      }
    }
    // An ambient rocket: a random spot; its rocket leaves if it holds one, otherwise one arrives.
    plan.kind = "ambient";
    plan.spot = Math.floor(rng() * 3) as 0 | 1 | 2;
    plan.outbound = spots[plan.spot]!.style !== null;
  }

  /** Give up the plan (a visit's bay is let go). */
  function cancel(): void {
    if (plan.kind === "visit") reserved[idx(plan.host)] = false;
    plan.kind = "none";
    planReady.path = null;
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
    if (!hold && qLen > 0 && make.data && stale(dataReady, t) && dataDestFree()) {
      return begin(dataReady, make.data(routes[qHead]!, dataSeed++, aim, ctx), t);
    }
    if (!hold && make.dataOut) {
      const h = outDue(t + T.prepSec);
      if (h >= 0 && (outHost !== h || stale(outReady, t))) {
        outHost = h;
        outReady.path = null;
        return begin(outReady, make.dataOut(IDS[h]!, outSeed++, aim, ctx), t);
      }
    }
    if (hold) return;
    if (plan.kind === "none" && t >= nextPlainAt - T.prepSec && plainInAir() === 0) choose(t);
    if (plan.kind === "none" || !stale(planReady, t)) return;
    const when = Math.max(nextPlainAt, t);
    const rid = fleet[Math.max(plan.rocket, 0)]!.id;
    if (plan.kind === "visit")
      begin(planReady, make.visit(rid, plan.host, visitSeed++, when, ctx), t);
    else if (plan.kind === "leave")
      begin(planReady, make.leave(plan.host, rid, visitSeed++, when, ctx), t);
    else
      begin(
        planReady,
        make.ambient(ambientSeed++, aim, ctx, { spot: plan.spot, outbound: plan.outbound }),
        t,
      );
  }

  function launch(
    t: number,
    r: Ready,
    style: RocketStyle,
    dest: Destination,
    rocket?: AsteroidId,
  ): Flight | null {
    const path = r.path;
    if (!path) return null;
    const slot = used.indexOf(false);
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
    f.rocket = rocket;
    f.leavesBay = undefined;
    f.spot = undefined;
    f.stays = false;
    air.push(f);
    launched.push(f);
    r.path = null;
    lastLaunch = t;
    return f;
  }

  /** The route at the head of the queue takes off from a free bay and goes to an asteroid whose bay is free, or to a room. */
  const dataDestFree = (): boolean =>
    qLen > 0 &&
    dataOut < T.dataRockets &&
    bayFree(queue[qHead]!) &&
    bayFree(SOURCE_OF_ROUTE[routes[qHead]!]);

  /** The bay whose parked data rocket leaves first, if its stay ends by `by`; else -1. */
  const outDue = (by: number): number => {
    let h = -1;
    for (let i = 0; i < IDS.length; i++) {
      if (holder[i] !== DATA || dataStay[i]! > by) continue;
      if (h < 0 || dataStay[i]! < dataStay[h]!) h = i;
    }
    return h;
  };

  /** The parked data rocket whose stay is over flies out, on the path drawn ahead. */
  const launchOut = (t: number): boolean => {
    const h = outHost;
    if (h < 0 || !outReady.path || holder[h] !== DATA || dataStay[h]! > t) return false;
    const f = launch(t, outReady, DATA_STYLE, OUTBOUND);
    if (!f) return false;
    f.leavesBay = IDS[h];
    f.stays = false;
    // The bay is free from now on; the rocket is counted until it is out of the belt.
    holder[h] = -1;
    dataStay[h] = Infinity;
    outHost = -1;
    return true;
  };

  const launchData = (t: number): boolean => {
    const to = queue[qHead]!;
    if (!bayFree(to) || !bayFree(SOURCE_OF_ROUTE[routes[qHead]!]) || dataOut >= T.dataRockets)
      return false;
    const f = launch(t, dataReady, DATA_STYLE, THERE[to]!);
    if (!f) return false;
    // The bay is claimed at launch; on landing the claim becomes a hold (the rocket stays parked).
    // The rocket rolls out of its hangar and is raised upright first (Traffic draws that); the flight proper, with its engine-lit hold, starts after.
    f.startedAt = t + PRE_SEC;
    const src = idx(SOURCE_OF_ROUTE[routes[qHead]!]);
    if (src >= 0) sourceUntil[src] = f.startedAt + T.holdSec;
    shiftStart(f.path, f.startedAt);
    f.stays = isBayed(to);
    if (f.stays) reserved[idx(to)] = true;
    dataOut++;
    qHead = (qHead + 1) % QUEUE;
    qLen--;
    return true;
  };

  function pickLaunch(t: number, hold: boolean, inView: (p: Vec3) => boolean): void {
    if (hold || air.length >= T.maxInAir) return;
    if (t - lastLaunch >= T.launchGapSec && qLen > 0 && dataReady.path && launchData(t)) return;
    if (t - lastLaunch >= T.launchGapSec && outHost >= 0 && launchOut(t)) return;
    if (plan.kind === "none" || !planReady.path || t < nextPlainAt || plainInAir() > 0) return;
    if (plan.kind === "ambient") {
      const p = planReady.path;
      // An ambient rocket should cross the view: some point along it is seen. One that does not is dropped.
      shiftStart(p, t);
      if (!crosses(p, inView)) {
        cancel();
        nextPlainAt = t + 2;
        return;
      }
      const sp = spots[plan.spot]!;
      // An outbound flight is the rocket parked on the spot; an inbound one is a new rocket that will park there.
      const style = plan.outbound
        ? sp.style!
        : AMBIENT_STYLES[Math.floor(rng() * AMBIENT_STYLES.length)]!;
      const dest = p.kind !== "inbound" ? OUTBOUND : p.home ? THERE[p.home]! : STATION;
      const f = launch(t, planReady, style, dest);
      if (f) {
        f.spot = plan.spot;
        f.stays = !plan.outbound;
        if (plan.outbound) sp.style = null;
        plan.kind = "none";
        nextPlainAt = t + between(rng, T.plainEverySec);
      }
      return;
    }
    const entry = fleet[plan.rocket]!;
    const id = entry.id;
    if (plan.kind === "visit") {
      if (launch(t, planReady, ROCKET_STYLES[id], THERE[plan.host]!, id)) entry.at = null;
    } else {
      // Home: the bay is free from now on.
      if (launch(t, planReady, ROCKET_STYLES[id], HOME[id]!, id)) {
        holder[idx(plan.host)] = -1;
        entry.at = null;
      }
    }
    if (entry.at === null) {
      plan.kind = "none";
      nextPlainAt = t + between(rng, T.plainEverySec);
    }
  }

  return {
    tick(t, hold, inView) {
      if (!started) init(t);
      now = t;
      launched.length = 0;
      landed.length = 0;
      for (let i = air.length - 1; i >= 0; i--) {
        const f = air[i]!;
        // A flight that docks at the Vault stays counted through its slide and the iris closing (Traffic draws them).
        if (t < f.startedAt + f.path.seconds + (f.path.docks ? T.vaultDock.dockHoldSec : 0))
          continue;
        landed.push(f.id);
        used[pool.indexOf(f)] = false;
        if (f.rocket) {
          // Parked where it came down: its own pad, or the visited asteroid's bay (for a while).
          const r = IDS.indexOf(f.rocket);
          if (f.path.kind === "visit") {
            const h = idx(f.path.dest!);
            fleet[r]!.at = BAY[f.path.dest!]!;
            holder[h] = r;
            reserved[h] = false;
            stayUntil[r] = t + between(rng, T.stayRangeSec);
          } else fleet[r]!.at = PAD[f.rocket]!;
        } else if (f.path.kind === "data") {
          // The claim made at launch becomes a hold: the data rocket stays parked in the bay until released.
          if (f.stays && f.dest.kind === "building") {
            const h = idx(f.dest.id);
            reserved[h] = false;
            holder[h] = DATA;
            dataStay[h] = make.dataOut ? t + between(rng, T.stayRangeSec) : Infinity;
          } else dataOut--;
        } else if (f.style === DATA_STYLE) {
          // A data rocket that flew out of the belt: it is gone.
          dataOut--;
        } else if (f.spot !== undefined && f.stays) spots[f.spot]!.style = f.style;
        for (let k = i; k < air.length - 1; k++) air[k] = air[k + 1]!;
        air.length--;
      }
      pickLaunch(t, hold, inView);
      drawOne(t, hold);
      return result;
    },
    inAir: () => air,
    fleet: () => fleet,
    ambientSpots: () => spots,
    dataHeld: (id) => isBayed(id) && holder[idx(id)] === DATA,
    attachDataPath(factory, out) {
      make.data = factory;
      if (out) make.dataOut = out;
    },
    enqueueData(route) {
      if (qLen >= QUEUE) return false;
      const tail = (qHead + qLen) % QUEUE;
      routes[tail] = route;
      queue[tail] = DEST_OF_ROUTE[route];
      qLen++;
      return true;
    },
    bayFree,
    claimBay(id) {
      if (!bayFree(id)) return false;
      const i = idx(id);
      if (i < 0 || !isBayed(id)) return true;
      claimed[i] = true;
      return true;
    },
    releaseBay(id) {
      const i = idx(id);
      if (i < 0) return;
      claimed[i] = false;
      if (holder[i] === DATA) {
        if (make.dataOut) dataStay[i] = -Infinity;
        else {
          holder[i] = -1;
          dataOut--;
        }
      }
    },
  };
}
