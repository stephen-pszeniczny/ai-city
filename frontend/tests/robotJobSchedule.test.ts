// Tests for the belt-wide robot job schedule. Run: npm test.
// Most tests stub the path length so they stay fast; the rush tests use the real paths.
import assert from "node:assert/strict";
import { test } from "node:test";

import { LOOK } from "../src/belt/look.ts";
import { JOBS } from "../src/belt/robotJobs.ts";
import { RobotJobRuns } from "../src/belt/robotJobRuns.ts";
import {
  RobotJobSchedule,
  beginRush,
  jobClock,
  jobPathFor,
  newJobClock,
  planRun,
  type JobCtx,
  type JobRun,
} from "../src/belt/robotJobSchedule.ts";
import type { AsteroidId } from "../src/belt/surfaceLayout.ts";

const R = LOOK.robotJobs;
const calm: JobCtx = {
  visiting: null,
  hold: false,
  levelUp: null,
  reducedMotion: false,
  skip: false,
  flying: false,
  launchedFrom: [],
};
// A path's stops sit evenly along it (one stop: half way, the far end of a there-and-back path).
const stub = {
  pathLength: () => 6,
  stopsAt: (id: AsteroidId, job: number) =>
    JOBS[id]![job]!.map((_, i, a) => (i + 1) / (a.length + 1)),
};
const make = (seed = 1, ids?: readonly AsteroidId[]) => new RobotJobSchedule(seed, ids, stub);

/** Runs the schedule at 10 Hz and returns each start (time and id). */
function simulate(s: RobotJobSchedule, hours: number, ctx: JobCtx = calm) {
  const starts: { t: number; id: AsteroidId }[] = [];
  const seen = new Set<string>();
  let twoOut = 0;
  let max = 0;
  const steps = hours * 36000;
  for (let i = 0; i < steps; i++) {
    const t = i / 10;
    const runs = s.tick(t, ctx);
    max = Math.max(max, runs.length);
    if (runs.length === 2) twoOut++;
    for (const r of runs) {
      const key = `${r.id}@${r.start}`;
      if (!seen.has(key)) {
        seen.add(key);
        starts.push({ t: r.start, id: r.id });
      }
    }
  }
  return { starts, max, twoShare: twoOut / steps };
}

test("at most maxOut robots out, two only rarely", () => {
  const { max, twoShare } = simulate(make(), 6);
  assert.ok(max <= 2);
  assert.ok(twoShare <= R.twoOutShare + 0.05, `two out ${twoShare}`);
});

test("gaps between starts follow everySec", () => {
  const { starts } = simulate(make(2), 6);
  assert.ok(starts.length > 20);
  const gaps = starts.slice(1).map((s, i) => s.t - starts[i]!.t);
  const mean = gaps.reduce((a, b) => a + b, 0) / gaps.length;
  assert.ok(mean >= R.everySec[0] * 0.8 && mean <= R.everySec[1], `mean ${mean}`);
});

test("a visited asteroid's robot is never picked", () => {
  assert.equal(simulate(make(3, ["jobs"]), 3, { ...calm, visiting: "jobs" }).starts.length, 0);
  const { starts } = simulate(make(3), 3, { ...calm, visiting: "jobs" });
  assert.ok(starts.length > 0);
  assert.ok(starts.every((s) => s.id !== "jobs"));
});

test("only asteroids with jobs are picked", () => {
  const before = JOBS.projects;
  delete JOBS.projects;
  try {
    const { starts } = simulate(make(4, ["jobs", "mail", "projects"]), 3);
    assert.ok(starts.length > 0);
    assert.ok(starts.every((s) => s.id !== "projects"));
  } finally {
    JOBS.projects = before;
  }
});

test("same seed, same schedule", () => {
  const a = simulate(make(9), 2).starts;
  const b = simulate(make(9), 2).starts;
  assert.deepEqual(a, b);
  assert.notDeepEqual(a, simulate(make(10), 2).starts);
});

/** Ticks until a robot is out; returns the time. */
function untilOut(s: RobotJobSchedule, ctx: JobCtx = calm): number {
  for (let t = 0; t < 4000; t += 0.1) if (s.tick(t, ctx).length > 0) return t;
  throw new Error("no job started");
}

const lengthOf = (id: AsteroidId, job: number) => {
  const pts = jobPathFor(id, job).points;
  let len = 0;
  for (let i = 1; i < pts.length; i++) len += pts[i]!.distanceTo(pts[i - 1]!);
  return len;
};
const stopsOfReal = (id: AsteroidId, job: number) => jobPathFor(id, job).stops.map((s) => s.at);
const every = () =>
  (Object.keys(JOBS) as AsteroidId[]).flatMap((id) => JOBS[id]!.map((_, job) => ({ id, job })));

test("clicking an asteroid turns its run into a rush home", () => {
  const s = new RobotJobSchedule(5, ["jobs"]); // real paths
  const t0 = untilOut(s);
  const t1 = t0 + 3;
  const runs = s.tick(t1, { ...calm, visiting: "jobs", flying: true });
  assert.equal(runs[0]!.phase, "rush");
  assert.equal(s.tick(t1 + 2.5, { ...calm, visiting: "jobs", flying: true }).length, 0);
});

test("the app's real rock gives every job a path short enough to rush in 2.5 s", () => {
  for (const { id, job } of every()) {
    const len = lengthOf(id, job);
    assert.ok(len / R.rushSpeed <= 2.5, `${id} job ${job}: ${(len / R.rushSpeed).toFixed(2)} s`);
  }
});

test("a rush from anywhere on the path (far end, home leg) is seated and done in time", () => {
  const clock = newJobClock();
  for (const { id, job } of every()) {
    const len = lengthOf(id, job);
    const stops = stopsOfReal(id, job);
    const run: JobRun = {
      id,
      job,
      start: 0,
      phase: "out",
      stopSeconds: JOBS[id]![job]!.map((st) => st.seconds[1]),
      homeAt: 0,
      endAt: 0,
    };
    planRun(run, len, stops);
    const end = run.endAt;
    // Every moment from the first rise to the last glide, every 0.05 s: the far end (a stop)
    // and the home leg are both in there.
    let checked = 0;
    for (let t = R.leadSec; t < end - R.sitSec - R.settleSec; t += 0.05) {
      const r = { ...run, stopSeconds: [...run.stopSeconds] };
      const from = jobClock(r, t, len, stops, clock).p;
      const seg = clock.seg;
      assert.ok(beginRush(r, t, len, stops), `${id} ${job} at ${t}`);
      const dist = Math.min(from, 1 - from) * len;
      // The glide home follows the path the nearer way, then the quick sit and the hands.
      assert.ok(dist / R.rushSpeed <= len / R.rushSpeed / 2 + 1e-9);
      const took = r.endAt - t;
      assert.ok(
        took <= dist / R.rushSpeed + R.rushSitSec + R.settleSec + 1e-6,
        `${id} ${job} ${seg} at ${t.toFixed(2)}: ${took.toFixed(2)} s`,
      );
      // Seated well before the ~3 s flight in ends.
      let seated = -1;
      for (let u = t; u <= r.endAt + 1e-9; u += 1 / 60) {
        const c = jobClock(r, u, len, stops, clock);
        if (c.seg === "settle" || c.seg === "done") {
          seated = u - t;
          break;
        }
      }
      assert.ok(seated >= 0 && seated <= 2.5, `${id} ${job} seated after ${seated}`);
      assert.ok(took <= 2.5, `${id} ${job} done after ${took}`);
      checked++;
    }
    assert.ok(checked > 100);
  }
});
test("a skipped flight finds the robot seated", () => {
  const s = make(6, ["jobs"]);
  const t0 = untilOut(s);
  assert.equal(s.tick(t0 + 1, { ...calm, visiting: "jobs", skip: true }).length, 0);
});

test("reduced motion sends a robot home at once", () => {
  const s = make(7, ["jobs"]);
  const t0 = untilOut(s);
  assert.equal(s.tick(t0 + 1, { ...calm, visiting: "jobs", reducedMotion: true }).length, 0);
});

test("reduced motion: a level-up also puts the robot straight back at its desk", () => {
  const s = make(17, ["jobs"]);
  const t0 = untilOut(s);
  assert.equal(s.tick(t0 + 4, { ...calm, levelUp: "jobs", reducedMotion: true }).length, 0);
});

test("no job during the cooldown after a visit", () => {
  const s = make(8, ["jobs"]);
  s.tick(0, { ...calm, visiting: "jobs" });
  const left = 100000;
  s.tick(left, { ...calm, visiting: "jobs" });
  assert.equal(s.tick(left + 1, calm).length, 0); // the camera left
  for (let t = left + 1; t < left + R.cooldownSec; t += 0.5) {
    assert.equal(s.tick(t, calm).length, 0, `out at +${t - left}`);
  }
  let out = false;
  for (let t = left + R.cooldownSec; t < left + R.cooldownSec + 400; t += 0.5) {
    if (s.tick(t, calm).length > 0) out = true;
  }
  assert.ok(out, "a job after the cooldown");
});

test("going straight from one visited asteroid to another starts the first one's cooldown", () => {
  const s = make(18, ["jobs"]);
  s.tick(0, { ...calm, visiting: "jobs" });
  const left = 100000;
  s.tick(left, { ...calm, visiting: "jobs" });
  // Room to room without coming back out to the belt.
  for (let t = left + 0.5; t < left + R.cooldownSec; t += 0.5) {
    assert.equal(s.tick(t, { ...calm, visiting: "career" }).length, 0, `out at +${t - left}`);
  }
  let out = false;
  for (let t = left + R.cooldownSec; t < left + R.cooldownSec + 400; t += 0.5) {
    if (s.tick(t, { ...calm, visiting: "career" }).length > 0) out = true;
  }
  assert.ok(out, "a job after the cooldown");
});

test("over a long run a second robot does sometimes join the first", () => {
  // Only one asteroid has jobs so far; lend a second one a job for this test.
  const jobs = JOBS as Record<string, unknown>;
  const had = Object.prototype.hasOwnProperty.call(jobs, "library");
  const before = jobs.library;
  jobs.library = [[{ feature: 0, gesture: "wipe", seconds: [8, 14] }]];
  try {
    const { max, twoShare } = simulate(make(19, ["jobs", "library"]), 24);
    assert.equal(max, 2);
    assert.ok(twoShare > 0 && twoShare <= R.twoOutShare + 0.05, `two out ${twoShare}`);
  } finally {
    if (had) jobs.library = before;
    else delete jobs.library;
  }
});

test("a level-up sends the robot home", () => {
  const s = make(11, ["jobs"]);
  const t0 = untilOut(s);
  const runs = s.tick(t0 + 1, { ...calm, levelUp: "jobs" });
  assert.equal(runs[0]!.phase, "rush");
});

test("no job starts while hold is true", () => {
  const { starts } = simulate(make(12), 3, { ...calm, hold: true });
  assert.equal(starts.length, 0);
});

test("a run goes out, stays, comes home in one pass, then is gone", () => {
  // (Was "0 to 1 and back": the path already runs chair to stop to chair, so one pass is the job.)
  const s = make(13, ["jobs"]);
  const t0 = untilOut(s);
  const run = s.tick(t0, calm)[0]!;
  assert.equal(run.phase, "out");
  assert.equal(s.clockOf(run, run.start).seg, "lead");
  let prev = 0;
  for (let t = run.start; t < run.endAt; t += 0.05) {
    const p = s.progress(run, t);
    assert.ok(p >= prev - 1e-9, `progress went back at ${t - run.start}`);
    prev = p;
  }
  assert.equal(s.clockOf(run, run.homeAt - 0.01).seg, "stay");
  const homeRun = s.tick(run.homeAt + 1, calm)[0]!;
  assert.equal(homeRun.phase, "home");
  const mid = s.progress(homeRun, homeRun.homeAt + 1);
  assert.ok(mid > 0.5 && mid < 1);
  assert.equal(s.clockOf(homeRun, homeRun.endAt - 0.01).seg, "settle");
  assert.equal(s.tick(homeRun.endAt + 0.1, { ...calm, hold: true }).length, 0);
});

test("the shared store ticks the schedule once a frame, on the first read", () => {
  let ticks = 0;
  const s = make(20, ["jobs"]);
  const tick = s.tick.bind(s);
  s.tick = (t, c) => (ticks++, tick(t, c));
  const ctx: JobCtx = { ...calm };
  let refreshed = 0;
  const store = new RobotJobRuns();
  assert.equal(store.at(1).length, 0, "nothing before a schedule is attached");
  store.attach(s, ctx, (c) => {
    refreshed++;
    c.levelUp = null;
  });
  store.at(1);
  store.runOf("jobs", 1);
  store.at(1);
  assert.equal(ticks, 1);
  assert.equal(refreshed, 1);
  store.at(1 + 1 / 60);
  assert.equal(ticks, 2);
  store.detach(s);
  assert.equal(store.at(2).length, 0);
});

test("an asteroid visited while no flight is running leaves no run, in any phase", () => {
  // The flight in (about 1.2 s) can be shorter than a rush, so the run must go once it ends.
  for (const phase of ["out", "stay", "home", "rush"] as const) {
    const s = new RobotJobSchedule(5, ["jobs"]); // real paths
    const t0 = untilOut(s);
    const run = s.tick(t0, calm)[0]!;
    let t = t0 + 1;
    if (phase === "home") t = run.homeAt + 0.5;
    if (phase === "stay") t = run.start + R.leadSec + R.riseSec + 4;
    const live = { ...calm, visiting: "jobs" as const };
    if (phase === "rush") s.tick(t, { ...live, flying: true });
    else s.tick(t, calm);
    assert.equal(s.tick(t + 0.1, { ...live, flying: false }).length, 0, phase);
  }
});

/** Ticks a Post Office-only schedule until its robot is out at a stop; returns the time and run. */
function mailRobotAtStop(s: RobotJobSchedule): { t: number; run: JobRun } {
  for (let t = 0; t < 3600; t += 0.1) {
    const run = s.tick(t, calm).find((r) => r.id === "mail");
    if (run && s.clockOf(run, t).seg === "stay") return { t, run };
  }
  throw new Error("the Post Office robot never went out");
}

test("a launch from a Post Office hangar while its robot is at the hangars starts a wave", () => {
  const s = make(5, ["mail"]);
  const { t, run } = mailRobotAtStop(s);
  const t1 = t + 0.1;
  s.tick(t1, { ...calm, launchedFrom: ["mail:1"] });
  assert.equal(run.waveUntil, t1 + 2.5);
  assert.equal(run.waveToward, 5); // spot 1 is the second hangar, feature 5
  // A second launch mid-wave doesn't restart it.
  s.tick(t1 + 1, { ...calm, launchedFrom: ["mail:0"] });
  assert.equal(run.waveUntil, t1 + 2.5);
});

test("no launch, no wave", () => {
  const s = make(5, ["mail"]);
  const { t, run } = mailRobotAtStop(s);
  for (let u = t; u < run.endAt; u += 0.1) s.tick(u, calm);
  assert.equal(run.waveUntil, undefined);
});

test("a launch while the robot is still seated (or another asteroid's robot is out) starts no wave", () => {
  const s = make(5, ["jobs"]);
  for (let t = 0; t < 600; t += 0.1) {
    for (const r of s.tick(t, { ...calm, launchedFrom: ["mail:0"] }))
      assert.equal(r.waveUntil, undefined);
  }
  const m = make(5, ["mail"]);
  for (let t = 0; t < 3600; t += 0.1) {
    const run = m.tick(t, { ...calm, launchedFrom: ["mail:0"] }).find((r) => r.id === "mail");
    if (run && m.clockOf(run, t).seg === "lead") assert.equal(run.waveUntil, undefined);
    if (run && m.clockOf(run, t).seg === "glide") break;
  }
});

test("a launch too late on the way home starts no wave: it would run into the sit", () => {
  const s = make(5, ["mail"]);
  let checked = false;
  for (let t = 0; t < 3600 && !checked; t += 0.1) {
    const run = s.tick(t, calm).find((r) => r.id === "mail");
    if (!run || run.phase !== "home" || s.clockOf(run, t).seg !== "glide") continue;
    const sitAt = run.endAt - R.sitSec - R.settleSec;
    if (t + 2.5 <= sitAt) continue;
    s.tick(t + 0.05, { ...calm, launchedFrom: ["mail:0"] });
    assert.equal(run.waveUntil, undefined);
    checked = true;
  }
  assert.ok(checked);
});
