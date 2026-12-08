// The belt-wide robot job schedule: which asteroid's robot gets up for a small job, and when.
// Pure (no rendering), seeded and pooled, in the style of traffic/trafficSchedule.ts.
//
// Every few minutes (LOOK robotJobs.everySec) one robot with a job leaves its chair, glides to its
// stop or stops, stays a while, and glides back. Now and then (twoOutShare) a second robot joins
// while the first is still out; never more. A robot is never picked while its asteroid is being
// visited (the click covers the flight in), nor for cooldownSec after the camera leaves it, nor
// while a level-up plays there, nor while a computer screen is open (`hold`).
// Clicking an asteroid whose robot is out turns its run into a fast rush home; a skipped flight or
// reduced motion removes the run at once (the robot is simply seated).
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
  /** When the robot left the chair. */
  start: number;
  /** "out": gliding to a stop, staying or gliding on; "home": gliding back; "rush": the fast way home. */
  phase: "out" | "home" | "rush";
  /** Path progress (0 chair, 1 far end) when the rush began. */
  rushFrom?: number | undefined;
  /** When the rush began. */
  rushAt?: number | undefined;
  /** How long it stays at each stop, rolled once at the start (same order as the job's stops). */
  stopSeconds: number[];
  /** When the glide back begins, and when the robot is seated again (a rush moves `endAt` up). */
  homeAt: number;
  endAt: number;
};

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
};

export type ScheduleOpts = {
  /** Replaces the real path length (tests). */
  pathLength?: (id: AsteroidId, job: number) => number;
  /** Replaces the real stop fractions along the path, 0 to 1 (tests). */
  stopsAt?: (id: AsteroidId, job: number) => readonly number[];
};

const R = LOOK.robotJobs;
const MAX_RUNS = R.maxOut + 1;
/** A second robot joins this long after the first one left (random in this range, seconds). */
const SECOND_AFTER: [number, number] = [3, 12];

const paths = new Map<string, JobPath>();
/** Builds each (asteroid, job) path once, on the real rock. */
function realPath(id: AsteroidId, job: number): JobPath {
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
  const pts = realPath(id, job).points;
  let len = 0;
  for (let i = 1; i < pts.length; i++) len += pts[i]!.distanceTo(pts[i - 1]!);
  return len;
}

const stopFractions = new Map<string, number[]>();
function realStops(id: AsteroidId, job: number): readonly number[] {
  const key = `${id}:${job}`;
  let s = stopFractions.get(key);
  if (!s) {
    s = realPath(id, job).stops.map((st) => st.at);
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
    if (this.nextStart < 0) this.nextStart = t + this.range(R.everySec);

    // Leaving a visit starts that asteroid's cooldown.
    if (this.prevVisiting !== null && this.prevVisiting !== ctx.visiting) {
      this.cooldownUntil.set(this.prevVisiting as AsteroidId, t + R.cooldownSec);
    }
    this.prevVisiting = ctx.visiting;

    // Runs already out: finish, rush or remove.
    let kept = 0;
    for (const run of this.out) {
      if (ctx.visiting === run.id && (ctx.skip || ctx.reducedMotion)) continue;
      if (run.phase !== "rush" && (ctx.visiting === run.id || ctx.levelUp === run.id)) {
        const from = this.progress(run, t);
        run.phase = "rush";
        run.rushFrom = from;
        run.rushAt = t;
        run.endAt = t + (from * this.lengthOf(run)) / R.rushSpeed;
      }
      if (t >= run.endAt) continue;
      if (run.phase === "out" && t >= run.homeAt) run.phase = "home";
      this.out[kept++] = run;
    }
    this.out.length = kept;

    // A second robot joins the first, if it was lined up and the first is still out.
    if (this.secondAt >= 0 && t >= this.secondAt) {
      this.secondAt = -1;
      if (this.out.length === 1 && !ctx.hold) this.start(t, ctx);
    }
    // A slot: one robot goes out.
    if (t >= this.nextStart && !ctx.hold && this.out.length < R.maxOut) {
      if (this.start(t, ctx)) {
        this.nextStart = t + this.range(R.everySec);
        if (this.rng() < R.twoOutShare) this.secondAt = t + this.range(SECOND_AFTER);
      }
    }
    return this.out;
  }

  /** How far along its path the robot is: 0 at the chair, 1 at the far end. */
  progress(run: JobRun, t: number): number {
    const len = this.lengthOf(run);
    if (run.phase === "rush") {
      return Math.max(0, (run.rushFrom ?? 0) - ((t - run.rushAt!) * R.rushSpeed) / len);
    }
    const stops = this.stopsOf(run);
    const per = R.glideSpeed / len; // progress a second
    const te = t - run.start;
    let clock = 0;
    let pos = 0;
    for (let i = 0; i < stops.length; i++) {
      const at = stops[i]!;
      const dt = (at - pos) / per;
      if (te < clock + dt) return pos + (te - clock) * per;
      clock += dt;
      pos = at;
      const stay = run.stopSeconds[i] ?? 0;
      if (te < clock + stay) return at;
      clock += stay;
    }
    const dt = (1 - pos) / per;
    if (te < clock + dt) return pos + (te - clock) * per;
    return Math.max(0, 1 - (te - clock - dt) * per);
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
    run.stopSeconds.length = 0;
    let stay = 0;
    for (const s of stops) {
      const sec = s.seconds[0] + this.rng() * (s.seconds[1] - s.seconds[0]);
      run.stopSeconds.push(sec);
      stay += sec;
    }
    run.homeAt = t + len / R.glideSpeed + stay;
    run.endAt = run.homeAt + len / R.glideSpeed;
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
