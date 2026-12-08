// Tests for the belt-wide robot job schedule. Run: npm test.
// Most tests stub the path length so they stay fast; the rush test uses the real paths.
import assert from "node:assert/strict";
import { test } from "node:test";

import { LOOK } from "../src/belt/look.ts";
import { JOBS, jobPath } from "../src/belt/robotJobs.ts";
import { RobotJobSchedule, type JobCtx } from "../src/belt/robotJobSchedule.ts";
import type { AsteroidId } from "../src/belt/surfaceLayout.ts";
import { groundOf } from "./growthStub.ts";

const R = LOOK.robotJobs;
const calm: JobCtx = { visiting: null, hold: false, levelUp: null, reducedMotion: false, skip: false };
const stub = { pathLength: () => 6, stopsAt: (id: AsteroidId, job: number) => JOBS[id]![job]!.map((_, i, a) => (i + 1) / a.length) };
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
  const { starts } = simulate(make(3), 3, { ...calm, visiting: "jobs" });
  assert.equal(starts.length, 0);
});

test("only asteroids with jobs are picked", () => {
  const { starts } = simulate(make(4, ["jobs", "mail", "shipyard"]), 3);
  assert.ok(starts.length > 0);
  assert.ok(starts.every((s) => s.id === "jobs"));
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

test("clicking an asteroid turns its run into a rush home", () => {
  const s = new RobotJobSchedule(5, ["jobs"]); // real paths
  const t0 = untilOut(s);
  const t1 = t0 + 3;
  const runs = s.tick(t1, { ...calm, visiting: "jobs" });
  assert.equal(runs[0]!.phase, "rush");
  assert.ok(runs[0]!.rushFrom! > 0);
  const ground = groundOf("jobs");
  for (let job = 0; job < JOBS.jobs!.length; job++) {
    const pts = jobPath("jobs", job, ground).points;
    let len = 0;
    for (let i = 1; i < pts.length; i++) len += pts[i]!.distanceTo(pts[i - 1]!);
    assert.ok(len / R.rushSpeed <= 2.5, `job ${job}: ${len / R.rushSpeed} s`);
  }
  assert.equal(s.tick(t1 + 2.5, { ...calm, visiting: "jobs" }).length, 0);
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

test("a run goes out, then home, then is gone; progress runs 0 to 1 and back", () => {
  const s = make(13, ["jobs"]);
  const t0 = untilOut(s);
  const run = s.tick(t0, calm)[0]!;
  assert.equal(run.phase, "out");
  const mid = s.progress(run, run.start + 3);
  assert.ok(mid > 0 && mid < 1);
  const homeRun = s.tick(run.homeAt + 1, calm)[0]!;
  assert.equal(homeRun.phase, "home");
  assert.ok(s.progress(homeRun, homeRun.homeAt + 1) < 1);
  assert.equal(s.tick(homeRun.endAt + 0.1, { ...calm, hold: true }).length, 0);
});
