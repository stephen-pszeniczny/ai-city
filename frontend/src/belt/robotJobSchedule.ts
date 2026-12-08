// The belt-wide robot job schedule: which asteroid's robot gets up for a small job, and when.
// Pure (no rendering), seeded and pooled, in the style of traffic/trafficSchedule.ts.
//
// Every few minutes (LOOK robotJobs.everySec) one robot with a job leaves its chair, glides along
// its path (chair, stop or stops, chair: one pass), stays a while at each stop, and sits again. Now and then (twoOutShare) a second robot joins
// while the first is still out; never more. A robot is never picked while its asteroid is being
// visited (the click covers the flight in), nor for cooldownSec after the camera leaves it, nor
// while a level-up plays there, nor while a computer screen is open (`hold`).
// Clicking an asteroid whose robot is out (or a level-up there) turns its run into a fast rush home
// the nearer way along the path; a skipped flight, or any rush under reduced motion, removes the
// run at once (the robot is simply seated). The run's timeline (jobClock) is shared with the pose
// maths (interior/robotJobMotion.ts), so the two always agree.
//
// Run records are pooled (maxOut + 1 of them) and the returned array is reused, valid until the
// next tick. Path lengths come from a cache, so no path is built per tick.
import type { BuildingId } from "../api";
import { mulberry32 } from "../interior/robotBrain.ts";
import { rockGround } from "./growth/ground.ts";
import { DECK_Y, ROCK_SCALE, rockSeed } from "./growth/deck.ts";
import { LOOK } from "./look.ts";
import { JOBS, jobPath, type JobPath } from "./robotJobs.ts";
import { rockGeometry } from "./space/rock.ts";
import { ASTEROIDS } from "./space/orbit.ts";
import type { AsteroidId } from "./surfaceLayout.ts";

export type JobRun = {
  id: AsteroidId;
  /** Index into JOBS[id]. */
  job: number;
  /** When the hands lift off the keys (the job's first moment). */
  start: number;
  /** "out": rising, gliding to a stop, staying or gliding on; "home": past the last stop; "rush": the fast way home. */
  phase: "out" | "home" | "rush";
  /** Path progress (0 leaving the chair, 1 back at it) when the rush began. */
  rushFrom?: number | undefined;
  /** The chair end the rush heads for (the nearer one along the path). */
  rushTo?: 0 | 1 | undefined;
  /** When the rush began. */
  rushAt?: number | undefined;
  /** How long it stays at each stop, rolled once at the start (same order as the job's stops). */
  stopSeconds: number[];
  /** When it leaves the last stop, and when its hands are back on the keys (a rush moves `endAt` up). */
  homeAt: number;
  endAt: number;
  /** The Post Office robot waves off a rocket leaving a hangar until then... */
  waveUntil?: number | undefined;
  /** ...turned toward that hangar (its index into featureLayout("mail").features). */
  waveToward?: number | undefined;
};

/**
 * Where a run is in its timeline. A job runs: lead (seated, the hands lift), rise (straight up off
 * the chair), glides and stays along the path (progress 0 to 1, chair to chair), sit, settle
 * (seated, the hands go back to the keys). Fractions are linear; the pose maths eases them.
 */
export type JobClock = {
  seg: "lead" | "rise" | "glide" | "stay" | "sit" | "settle" | "done";
  /** Path progress: 0 leaving the chair, 1 back at it. */
  p: number;
  /** Height off the chair: 0 seated, 1 risen. */
  lift: number;
  /** How far the hands have left the keys: 0 on them, 1 hovering. */
  hands: number;
  /** At a stop: which one, seconds into the stay, and the stay's length (else -1, 0, 0). */
  stop: number;
  stayT: number;
  stayLen: number;
  /** The fast way home. */
  rush: boolean;
};

export const newJobClock = (): JobClock => ({
  seg: "lead",
  p: 0,
  lift: 0,
  hands: 0,
  stop: -1,
  stayT: 0,
  stayLen: 0,
  rush: false,
});

const J = LOOK.robotJobs;

/** Seconds to glide `d` units from rest to rest (speeding up and slowing down over rampSec). */
export function glideTime(d: number): number {
  const v = J.glideSpeed;
  const a = J.rampSec;
  return d >= v * a ? d / v + a : 2 * Math.sqrt((d * a) / v);
}

/** How far a rest-to-rest glide of `d` units has gone after `tau` seconds. */
function glideDist(d: number, tau: number): number {
  const v = J.glideSpeed;
  const a = J.rampSec;
  const total = glideTime(d);
  if (tau <= 0) return 0;
  if (tau >= total) return d;
  if (d >= v * a) {
    if (tau < a) return (v * tau * tau) / (2 * a);
    if (tau < total - a) return (v * a) / 2 + v * (tau - a);
    const r = total - tau;
    return d - (v * r * r) / (2 * a);
  }
  const acc = v / a;
  const half = total / 2;
  if (tau < half) return (acc * tau * tau) / 2;
  const r = total - tau;
  return d - (acc * r * r) / 2;
}

function set(out: JobClock, seg: JobClock["seg"], p: number, lift: number, hands: number) {
  out.seg = seg;
  out.p = p;
  out.lift = lift;
  out.hands = hands;
  out.stop = -1;
  out.stayT = 0;
  out.stayLen = 0;
  out.rush = false;
  return out;
}

/** The run's own timeline at `t`, ignoring any rush. */
export function plainClock(
  run: JobRun,
  t: number,
  len: number,
  stops: readonly number[],
  out: JobClock,
): JobClock {
  let tau = t - run.start;
  if (tau < J.leadSec) return set(out, "lead", 0, 0, Math.max(0, tau / J.leadSec));
  tau -= J.leadSec;
  if (tau < J.riseSec) return set(out, "rise", 0, tau / J.riseSec, 1);
  tau -= J.riseSec;
  let pos = 0;
  for (let i = 0; i <= stops.length; i++) {
    const at = i < stops.length ? stops[i]! : 1;
    const d = (at - pos) * len;
    const g = glideTime(d);
    if (tau < g) return set(out, "glide", pos + glideDist(d, tau) / len, 1, 1);
    tau -= g;
    pos = at;
    if (i === stops.length) break;
    const stay = run.stopSeconds[i] ?? 0;
    if (tau < stay) {
      set(out, "stay", at, 1, 1);
      out.stop = i;
      out.stayT = tau;
      out.stayLen = stay;
      return out;
    }
    tau -= stay;
  }
  if (tau < J.sitSec) return set(out, "sit", 1, 1 - tau / J.sitSec, 1);
  tau -= J.sitSec;
  if (tau < J.settleSec) return set(out, "settle", 1, 0, 1 - tau / J.settleSec);
  return set(out, "done", 1, 0, 0);
}

/** Fills in a fresh run's homeAt and endAt from its start and stays. */
export function planRun(run: JobRun, len: number, stops: readonly number[]): void {
  let t = run.start + J.leadSec + J.riseSec;
  let pos = 0;
  for (let i = 0; i < stops.length; i++) {
    t += glideTime((stops[i]! - pos) * len) + (run.stopSeconds[i] ?? 0);
    pos = stops[i]!;
  }
  run.homeAt = t;
  run.endAt = t + glideTime((1 - pos) * len) + J.sitSec + J.settleSec;
}

const rushScratch = newJobClock();

/**
 * Turns a run into a rush home at `t`, the nearer way along its path. Returns false when it is
 * already sitting down or settling (it carries on as it is).
 */
export function beginRush(run: JobRun, t: number, len: number, stops: readonly number[]): boolean {
  const c = plainClock(run, t, len, stops, rushScratch);
  if (c.seg === "sit" || c.seg === "settle" || c.seg === "done") return false;
  run.phase = "rush";
  run.rushAt = t;
  run.rushFrom = c.p;
  run.rushTo = c.p <= 0.5 ? 0 : 1;
  if (c.seg === "lead") run.endAt = t + c.hands * J.settleSec;
  else if (c.seg === "rise") run.endAt = t + c.lift * J.rushSitSec + J.settleSec;
  else run.endAt = t + rushGlide(run, len) + J.rushSitSec + J.settleSec;
  return true;
}

/** Seconds a rush spends gliding to its chair end. */
function rushGlide(run: JobRun, len: number): number {
  return (Math.abs((run.rushTo ?? 0) - (run.rushFrom ?? 0)) * len) / J.rushSpeed;
}

/** Where a run is at `t`, rush included (`out` is overwritten and returned). */
export function jobClock(
  run: JobRun,
  t: number,
  len: number,
  stops: readonly number[],
  out: JobClock,
): JobClock {
  if (run.phase !== "rush" || run.rushAt === undefined || t < run.rushAt)
    return plainClock(run, t, len, stops, out);
  const at = run.rushAt;
  const c0 = plainClock(run, at, len, stops, rushScratch);
  let el = t - at;
  const to = run.rushTo ?? 0;
  if (c0.seg === "lead") {
    const h = c0.hands - el / J.settleSec;
    return h > 0 ? set(out, "settle", 0, 0, h) : set(out, "done", 0, 0, 0);
  }
  let from = 1;
  if (c0.seg === "rise") from = c0.lift;
  else {
    const g = rushGlide(run, len);
    if (el < g) {
      const from0 = run.rushFrom ?? 0;
      const step = (el * J.rushSpeed) / len;
      set(out, "glide", to > from0 ? from0 + step : from0 - step, 1, 1);
      out.rush = true;
      return out;
    }
    el -= g;
  }
  const p = c0.seg === "rise" ? 0 : to;
  const lift = from - el / J.rushSitSec;
  if (lift > 0) return ((set(out, "sit", p, lift, 1).rush = true), out);
  el -= from * J.rushSitSec;
  const h = 1 - el / J.settleSec;
  return h > 0 ? set(out, "settle", p, 0, h) : set(out, "done", p, 0, 0);
}

export type JobCtx = {
  /** The building being visited or flown to (BeltScene's insideId). */
  visiting: BuildingId | null;
  /** A computer screen is open: no new job starts. */
  hold: boolean;
  /** The building whose level-up is playing. */
  levelUp: BuildingId | null;
  reducedMotion: boolean;
  /** The flight in was skipped by a click or Escape. */
  skip: boolean;
  /** A camera flight is running (the flight in; a rush may be longer than it). */
  flying: boolean;
  /** Post Office hangars a rocket left since the last tick ("mail:0", "mail:1"); read only. */
  launchedFrom: readonly string[];
};

/** How long the Post Office robot waves a rocket off. */
export const WAVE_SEC = 2.5;
/** A Post Office ambient spot's hangar: its index into featureLayout("mail").features. */
const HANGAR_FEATURE: Record<string, number> = { "mail:0": 4, "mail:1": 5 };

export type ScheduleOpts = {
  /** Replaces the real path length (tests). */
  pathLength?: (id: AsteroidId, job: number) => number;
  /** Replaces the real stop fractions along the path, 0 to 1 (tests). */
  stopsAt?: (id: AsteroidId, job: number) => readonly number[];
};

const MAX_RUNS = J.maxOut + 1;
/** A second robot joins this long after the first one left (random in this range, seconds). */
const SECOND_AFTER: [number, number] = [3, 12];

const paths = new Map<string, JobPath>();
/** Each (asteroid, job) path on the real rock, built once and shared (the desks read it too). */
export function jobPathFor(id: AsteroidId, job: number): JobPath {
  const key = `${id}:${job}`;
  let p = paths.get(key);
  if (!p) {
    const index = ASTEROIDS.findIndex((a) => a.id === id);
    const geo = rockGeometry(rockSeed(index), ASTEROIDS[index]!.tint);
    p = jobPath(id, job, rockGround(geo, ROCK_SCALE, DECK_Y));
    geo.dispose();
    paths.set(key, p);
  }
  return p;
}

function realLength(id: AsteroidId, job: number): number {
  const pts = jobPathFor(id, job).points;
  let len = 0;
  for (let i = 1; i < pts.length; i++) len += pts[i]!.distanceTo(pts[i - 1]!);
  return len;
}

const stopFractions = new Map<string, number[]>();
function realStops(id: AsteroidId, job: number): readonly number[] {
  const key = `${id}:${job}`;
  let s = stopFractions.get(key);
  if (!s) {
    s = jobPathFor(id, job).stops.map((st) => st.at);
    stopFractions.set(key, s);
  }
  return s;
}

export class RobotJobSchedule {
  private readonly rng: () => number;
  private readonly ids: AsteroidId[];
  private readonly pathLength: (id: AsteroidId, job: number) => number;
  private readonly stopsAt: (id: AsteroidId, job: number) => readonly number[];
  private readonly pool: JobRun[] = [];
  private readonly out: JobRun[] = [];
  private readonly lengths = new Map<string, number>();
  private readonly cooldownUntil = new Map<AsteroidId, number>();
  private readonly pick: AsteroidId[] = [];
  private readonly clock = newJobClock();
  private prevVisiting: BuildingId | null = null;
  private nextStart = -1;
  private secondAt = -1;

  constructor(seed: number, ids?: readonly AsteroidId[], opts: ScheduleOpts = {}) {
    this.rng = mulberry32(seed);
    this.ids = (ids ?? ASTEROIDS.map((a) => a.id as AsteroidId)).filter(
      (id) => (JOBS[id]?.length ?? 0) > 0,
    );
    this.pathLength = opts.pathLength ?? realLength;
    this.stopsAt = opts.stopsAt ?? realStops;
    // Build every path now, never inside a frame.
    for (const id of this.ids) {
      for (let job = 0; job < JOBS[id]!.length; job++) {
        this.lengthFor(id, job);
        this.stopsAt(id, job);
      }
    }
    for (let i = 0; i < MAX_RUNS; i++) {
      this.pool.push({
        id: "jobs",
        job: 0,
        start: 0,
        phase: "out",
        stopSeconds: [],
        homeAt: 0,
        endAt: 0,
      });
    }
  }

  /** The runs out now. The array is reused: read it before the next tick. */
  tick(t: number, ctx: JobCtx): readonly JobRun[] {
    if (this.nextStart < 0) this.nextStart = t + this.range(J.everySec);

    // Leaving a visit starts that asteroid's cooldown.
    if (this.prevVisiting !== null && this.prevVisiting !== ctx.visiting) {
      this.cooldownUntil.set(this.prevVisiting as AsteroidId, t + J.cooldownSec);
    }
    this.prevVisiting = ctx.visiting;

    // Runs already out: finish, rush or remove. Under reduced motion (or a skipped flight) the
    // robot is simply back at its desk.
    let kept = 0;
    for (const run of this.out) {
      // Seated by the time the flight in ends (it may be shorter than a rush), or when it is skipped.
      if (ctx.visiting === run.id && (ctx.skip || !ctx.flying)) continue;
      if (run.phase !== "rush" && (ctx.visiting === run.id || ctx.levelUp === run.id)) {
        if (ctx.reducedMotion) continue;
        beginRush(run, t, this.lengthOf(run), this.stopsOf(run));
      }
      if (t >= run.endAt) continue;
      if (run.phase === "out" && t >= run.homeAt) run.phase = "home";
      this.out[kept++] = run;
    }
    this.out.length = kept;

    // A rocket leaving a Post Office hangar while that robot is out (risen, not rushing): it waves.
    const from = ctx.launchedFrom[0];
    if (from !== undefined && HANGAR_FEATURE[from] !== undefined) {
      for (const run of this.out) {
        if (run.id !== "mail" || run.phase === "rush" || (run.waveUntil ?? -1) > t) continue;
        const seg = this.clockOf(run, t).seg;
        if (seg !== "glide" && seg !== "stay") continue;
        // Too late on the way home: the wave would run into the sit-down.
        if (t + WAVE_SEC > run.endAt - J.sitSec - J.settleSec) continue;
        run.waveUntil = t + WAVE_SEC;
        run.waveToward = HANGAR_FEATURE[from];
      }
    }

    // A second robot joins the first, if it was lined up and the first is still out.
    if (this.secondAt >= 0 && t >= this.secondAt) {
      this.secondAt = -1;
      if (this.out.length === 1 && !ctx.hold) this.start(t, ctx);
    }
    // A slot: one robot goes out.
    if (t >= this.nextStart && !ctx.hold && this.out.length < J.maxOut) {
      if (this.start(t, ctx)) {
        this.nextStart = t + this.range(J.everySec);
        if (this.rng() < J.twoOutShare) this.secondAt = t + this.range(SECOND_AFTER);
      }
    }
    return this.out;
  }

  /** How far along its path the robot is: 0 leaving the chair, 1 back at it. */
  progress(run: JobRun, t: number): number {
    return jobClock(run, t, this.lengthOf(run), this.stopsOf(run), this.clock).p;
  }

  /** Where the run is in its timeline (the clock is reused: read it before the next call). */
  clockOf(run: JobRun, t: number): JobClock {
    return jobClock(run, t, this.lengthOf(run), this.stopsOf(run), this.clock);
  }

  private start(t: number, ctx: JobCtx): boolean {
    const pick = this.pick;
    pick.length = 0;
    for (const id of this.ids) {
      if (id === ctx.visiting || id === ctx.levelUp) continue;
      if (t < (this.cooldownUntil.get(id) ?? 0)) continue;
      if (this.out.some((r) => r.id === id)) continue;
      pick.push(id);
    }
    if (pick.length === 0 || this.out.length >= MAX_RUNS) return false;
    const id = pick[Math.floor(this.rng() * pick.length)]!;
    const jobs = JOBS[id]!;
    const job = Math.floor(this.rng() * jobs.length);
    const run = this.pool.find((r) => !this.out.includes(r))!;
    const len = this.lengthFor(id, job);
    const stops = jobs[job]!;
    run.id = id;
    run.job = job;
    run.start = t;
    run.phase = "out";
    run.rushFrom = undefined;
    run.rushAt = undefined;
    run.waveUntil = undefined;
    run.waveToward = undefined;
    run.rushTo = undefined;
    run.stopSeconds.length = 0;
    for (const s of stops)
      run.stopSeconds.push(s.seconds[0] + this.rng() * (s.seconds[1] - s.seconds[0]));
    planRun(run, len, this.stopsAt(id, job));
    this.out.push(run);
    return true;
  }

  private lengthFor(id: AsteroidId, job: number): number {
    const key = `${id}:${job}`;
    let len = this.lengths.get(key);
    if (len === undefined) {
      len = this.pathLength(id, job);
      this.lengths.set(key, len);
    }
    return len;
  }

  private lengthOf(run: JobRun): number {
    return this.lengthFor(run.id, run.job);
  }

  private stopsOf(run: JobRun): readonly number[] {
    return this.stopsAt(run.id, run.job);
  }

  private range([lo, hi]: readonly [number, number] | [number, number]): number {
    return lo + this.rng() * (hi - lo);
  }
}
