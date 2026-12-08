// Tests for the robot's pose on a job: it lifts its hands, rises off the chair, glides out to its
// stops, gestures there, glides back, sits and puts its hands back on the keys, with no jumps,
// and rushes home the nearer way when its asteroid is clicked. Run: npm test.
// Positions are checked in deck units (the pose is in workspace units, WORK_SCALE smaller deck
// units), because glide and rush speeds are deck units a second.
import assert from "node:assert/strict";
import { test } from "node:test";

import * as THREE from "three";

import { LOOK } from "../src/belt/look.ts";
import { JOBS, type Gesture } from "../src/belt/robotJobs.ts";
import { featureLayout } from "../src/belt/surfaceLayout.ts";
import {
  beginRush,
  jobClock,
  jobPathFor,
  newJobClock,
  planRun,
  type JobRun,
  WAVE_SEC,
} from "../src/belt/robotJobSchedule.ts";
import type { AsteroidId } from "../src/belt/surfaceLayout.ts";
import { CHAIR_BACK } from "../src/interior/chairLean.ts";
import { BODY_R } from "../src/interior/deskSize.ts";
import { BODY_AXIS, HOVER_HANDS } from "../src/interior/robotPoses.ts";
import {
  deskPose,
  gestureHands,
  jobPoseAt,
  MIN_PATH_LENGTH,
  newJobAway,
  prepareJobPath,
  showsRun,
} from "../src/interior/robotJobMotion.ts";
import { ROBOT_HOVER } from "../src/interior/stationLayout.ts";
import { WORK_SCALE, workToDeck } from "../src/interior/workspace.ts";

const R = LOOK.robotJobs;
const DT = 1 / 60;
const GESTURES: Gesture[] = ["reach", "wipe", "tap", "peer", "wave", "lap"];

const lengthOf = (pts: THREE.Vector3[]) => {
  let len = 0;
  for (let i = 1; i < pts.length; i++) len += pts[i]!.distanceTo(pts[i - 1]!);
  return len;
};
const every = () =>
  (Object.keys(JOBS) as AsteroidId[]).flatMap((id) => JOBS[id]!.map((_, job) => ({ id, job })));

function runFor(id: AsteroidId, job: number, start = 10): JobRun {
  const path = jobPathFor(id, job);
  const run: JobRun = {
    id,
    job,
    start,
    phase: "out",
    stopSeconds: JOBS[id]![job]!.map((s) => (s.seconds[0] + s.seconds[1]) / 2),
    homeAt: 0,
    endAt: 0,
  };
  planRun(
    run,
    lengthOf(path.points),
    path.stops.map((s) => s.at),
  );
  return run;
}

/** A copy of `run` turned into a rush at `t`, or null if it was already sitting down. */
function rushed(run: JobRun, t: number): JobRun | null {
  const path = jobPathFor(run.id, run.job);
  const r = { ...run, stopSeconds: [...run.stopSeconds] };
  const ok = beginRush(
    r,
    t,
    lengthOf(path.points),
    path.stops.map((s) => s.at),
  );
  return ok ? r : null;
}

const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));

type Sample = {
  t: number;
  pos: THREE.Vector3;
  yaw: number;
  hands: THREE.Vector3[];
  w: number;
  active: boolean;
};
function samples(run: JobRun, from: number, to: number, scale = 1): Sample[] {
  const path = jobPathFor(run.id, run.job);
  const out = newJobAway();
  const list: Sample[] = [];
  for (let t = from; t <= to + 1e-9; t += DT) {
    jobPoseAt(run, t, path, out, scale);
    list.push({
      t,
      pos: out.position.clone().multiplyScalar(WORK_SCALE),
      yaw: out.yaw,
      hands: out.hands!.map((h) => h.clone()),
      w: out.handWeight ?? 0,
      active: out.active,
    });
  }
  return list;
}

// A grown asteroid stretches the path (up to `scale` times longer, plus easing from the as-is
// chair end to the scaled part) while the timing stays the same, so there it may go a bit faster.
const STRETCH = 1.25;
function assertSmooth(list: Sample[], label: string, scale = 1) {
  const maxStep = (R.rushSpeed * (scale === 1 ? 1 : scale * STRETCH)) / 60 + 0.01;
  for (let i = 1; i < list.length; i++) {
    const [a, b] = [list[i - 1]!, list[i]!];
    const at = `${label} at ${b.t.toFixed(3)}`;
    const step = a.pos.distanceTo(b.pos);
    assert.ok(step <= maxStep, `${at}: position step ${step.toFixed(4)}`);
    const turn = Math.abs(wrap(b.yaw - a.yaw));
    assert.ok(turn <= 0.12, `${at}: yaw step ${turn.toFixed(4)}`);
    for (const k of [0, 1]) {
      const hs = a.hands[k]!.distanceTo(b.hands[k]!);
      assert.ok(hs <= 0.05, `${at}: hand ${k} step ${hs.toFixed(4)}`);
    }
    assert.ok(Math.abs(b.w - a.w) <= 0.05, `${at}: hand weight step ${Math.abs(b.w - a.w)}`);
  }
}

/** Moments to rush from: in the lead, the rise, on the way out, at a stop, on the way home. */
function rushMoments(run: JobRun): number[] {
  const path = jobPathFor(run.id, run.job);
  const len = lengthOf(path.points);
  const stops = path.stops.map((s) => s.at);
  const c = newJobClock();
  const out: number[] = [];
  for (let t = run.start; t < run.endAt; t += 0.37) {
    jobClock(run, t, len, stops, c);
    if (c.seg !== "sit" && c.seg !== "settle" && c.seg !== "done") out.push(t);
  }
  return out;
}

test("every job path is long enough for the rise and turn at each end to finish", () => {
  // The lift and the turn blend in from either end; a shorter path would switch mid-blend.
  for (const id of Object.keys(JOBS) as AsteroidId[]) {
    JOBS[id]!.forEach((_, job) => {
      const pts = jobPathFor(id, job).points;
      let len = 0;
      for (let i = 1; i < pts.length; i++) len += pts[i]!.distanceTo(pts[i - 1]!);
      assert.ok(len > MIN_PATH_LENGTH, `${id} job ${job}: ${len.toFixed(2)}`);
    });
  }
});

test("no jumps at any step: a full job, and a rush from anywhere on it", () => {
  for (const { id, job } of every()) {
    for (const scale of [1, LOOK.growth.maxAsteroidScale]) {
      const run = runFor(id, job);
      assertSmooth(samples(run, run.start - 0.1, run.endAt + 0.1, scale), `${id} ${job}`, scale);
      const moments = rushMoments(run);
      assert.ok(moments.length > 20);
      for (const t of moments) {
        const r = rushed(run, t)!;
        // From a little before the click to after the hands are back.
        const list = samples(r, t - 0.05, r.endAt + 0.1, scale);
        assertSmooth(list, `${id} ${job} x${scale} rush from ${(t - run.start).toFixed(2)}`, scale);
      }
    }
  }
});

test("starts and ends seated, and sits facing the desk", () => {
  for (const { id, job } of every()) {
    const run = runFor(id, job);
    const runs = [run, ...rushMoments(run).map((t) => rushed(run, t)!)];
    for (const r of runs) {
      const list = samples(r, r.start, r.endAt);
      const first = list[0]!;
      const last = list[list.length - 1]!;
      assert.equal(first.active, false);
      assert.ok(first.w < 0.01, `hand weight at start ${first.w}`);
      assert.equal(last.active, false);
      assert.ok(last.w < 0.05, `hand weight at the end ${last.w}`);
      // The moment it sits: facing the desk, hands still hovering, then easing back to the keys.
      const sat = list.findIndex((s, i) => i > 0 && list[i - 1]!.active && !s.active);
      if (sat < 0) {
        assert.ok(
          list.every((s) => !s.active),
          "never left the chair (a rush during the lead)",
        );
        continue;
      }
      assert.ok(Math.abs(wrap(list[sat - 1]!.yaw)) < 0.01, `sat facing ${list[sat - 1]!.yaw}`);
      assert.ok(list[sat]!.w > 0.95, `hand weight on sitting ${list[sat]!.w}`);
      for (let i = sat + 1; i < list.length; i++) assert.ok(list[i]!.w <= list[i - 1]!.w + 1e-9);
      assert.ok(
        list.slice(sat).every((s) => !s.active),
        "stays seated",
      );
    }
  }
});

test("each gesture moves the hands", () => {
  const hands = [new THREE.Vector3(), new THREE.Vector3()] as [THREE.Vector3, THREE.Vector3];
  for (const g of GESTURES) {
    let moved = 0;
    for (let s = 1; s < 5; s += 0.25) {
      gestureHands(g, s, hands);
      moved = Math.max(
        moved,
        hands[0].distanceTo(HOVER_HANDS[0]),
        hands[1].distanceTo(HOVER_HANDS[1]),
      );
    }
    assert.ok(moved > 0.1, `${g}: hands moved ${moved.toFixed(3)}`);
  }
  // And on a real job, mid-stop, the hands are doing its gesture.
  for (const { id, job } of every()) {
    const run = runFor(id, job);
    const mid = run.homeAt - run.stopSeconds[run.stopSeconds.length - 1]! / 2;
    const out = newJobAway();
    jobPoseAt(run, mid, jobPathFor(id, job), out);
    assert.ok(out.active);
    const d = Math.max(
      out.hands![0].distanceTo(HOVER_HANDS[0]),
      out.hands![1].distanceTo(HOVER_HANDS[1]),
    );
    assert.ok(d > 0.05, `${id} ${job}: hands ${d}`);
  }
});

test("clears the chair back while backing out of the chair", () => {
  const { width, thickness, restZ } = CHAIR_BACK;
  const backTop = CHAIR_BACK.hingeY + CHAIR_BACK.panelStart + CHAIR_BACK.height;
  for (const { id, job } of every()) {
    const run = runFor(id, job);
    const runs = [run, ...rushMoments(run).map((t) => rushed(run, t)!)];
    for (const r of runs) {
      const path = jobPathFor(id, job);
      const out = newJobAway();
      for (let t = r.start; t <= r.endAt; t += DT) {
        jobPoseAt(r, t, path, out);
        if (!out.active) continue;
        const p = out.position;
        // How far the body is from the back panel, seen from above.
        const dx = Math.max(Math.abs(p.x) - width / 2, 0);
        const dz = Math.max(restZ - thickness / 2 - p.z, p.z - (restZ + thickness / 2), 0);
        if (Math.hypot(dx, dz) >= BODY_R) continue;
        const bottom = p.y + ROBOT_HOVER + BODY_AXIS.low - BODY_R;
        assert.ok(
          bottom >= backTop + 0.03,
          `${id} ${job} at ${t.toFixed(2)}: ${bottom.toFixed(3)}`,
        );
      }
    }
  }
});

test("follows its path out at the stops, facing the feature", () => {
  for (const { id, job } of every()) {
    const run = runFor(id, job);
    const path = jobPathFor(id, job);
    const len = lengthOf(path.points);
    const stops = path.stops.map((s) => s.at);
    const out = newJobAway();
    const c = newJobClock();
    path.stops.forEach((stop, i) => {
      // Just after arriving at this stop (a job may have two).
      let arrive = run.start;
      while (arrive < run.endAt) {
        jobClock(run, arrive, len, stops, c);
        if (c.seg === "stay" && c.stop === i) break;
        arrive += 0.01;
      }
      jobPoseAt(run, arrive + 0.2, path, out);
      assert.ok(
        Math.abs(wrap(out.yaw - stop.facing)) < 0.2,
        `${id} ${job} stop ${i}: yaw ${out.yaw} vs ${stop.facing}`,
      );
    });
  }
});

test("the desk view never shows the robot setting off: only the way home shows inside", () => {
  const run = runFor("jobs", 0);
  assert.equal(showsRun(false, run), true);
  assert.equal(showsRun(true, run), false);
  assert.equal(showsRun(true, rushed(run, run.start + 5)!), true);
  assert.equal(showsRun(true, { ...run, phase: "home" }), true);
  assert.equal(showsRun(false, null), false);
});

test("clicked while it sits down: the desk lets the sit finish, no jumps", () => {
  for (const { id, job } of every()) {
    const run = runFor(id, job);
    const path = jobPathFor(id, job);
    const sitFrom = run.endAt - R.sitSec - R.settleSec;
    for (const click of [sitFrom + 0.05, sitFrom + R.sitSec / 2, run.endAt - R.settleSec / 2]) {
      // The schedule can't rush a sit, so the run carries on as "home" while visited.
      assert.equal(rushed(run, click), null);
      const home: JobRun = { ...run, phase: "home" };
      const out = newJobAway();
      const list: Sample[] = [];
      for (let t = click - 0.2; t <= run.endAt + 0.1; t += DT) {
        const r = t <= run.endAt ? home : null; // the schedule drops it at endAt
        deskPose(t >= click, r, t, path, out);
        list.push({
          t,
          pos: out.position.clone().multiplyScalar(WORK_SCALE),
          yaw: out.yaw,
          hands: out.hands!.map((h) => h.clone()),
          w: out.handWeight ?? 0,
          active: out.active,
        });
      }
      assertSmooth(list, `${id} ${job} click at ${(click - run.start).toFixed(2)}`);
      assert.equal(list[list.length - 1]!.active, false);
    }
  }
});

test("no allocation per call", (t) => {
  const run = runFor("jobs", 0);
  const rush = rushed(run, run.start + 6)!;
  const path = jobPathFor("jobs", 0);
  prepareJobPath(path);
  const out = newJobAway();
  const g = (globalThis as { gc?: () => void }).gc;
  if (!g) return void t.skip("run the tests with node --expose-gc (npm test does)");
  const span = run.endAt - run.start;
  for (let i = 0; i < 1000; i++)
    jobPoseAt(i % 2 ? run : rush, run.start + (i / 1000) * span, path, out);
  g();
  const before = process.memoryUsage().heapUsed;
  for (let i = 0; i < 10_000; i++) {
    jobPoseAt(i % 2 ? run : rush, run.start + (i / 10_000) * span, path, out, 1.1);
  }
  g();
  const grew = process.memoryUsage().heapUsed - before;
  assert.ok(grew < 200_000, `heap grew ${grew} bytes`);
});

/** The first moment `run` is staying at stop `i`, or gliding (by the clock). */
function firstSeg(run: JobRun, seg: "stay" | "glide", after = run.start): number {
  const path = jobPathFor(run.id, run.job);
  const len = lengthOf(path.points);
  const stops = path.stops.map((s) => s.at);
  const c = newJobClock();
  for (let t = after; t < run.endAt; t += 0.01) {
    jobClock(run, t, len, stops, c);
    if (c.seg === seg) return t;
  }
  throw new Error(`no ${seg}`);
}

test("waving a rocket off: it turns to the hangar and waves, smoothly, at a stop or gliding", () => {
  const hangars = featureLayout("mail").features;
  for (const job of [0, 1]) {
    for (const seg of ["stay", "glide"] as const) {
      const plain = runFor("mail", job);
      const t0 = firstSeg(plain, seg, seg === "glide" ? plain.start + 4 : plain.start) + 0.3;
      for (const toward of [4, 5]) {
        const run: JobRun = { ...plain, waveUntil: t0 + WAVE_SEC, waveToward: toward };
        const label = `mail ${job} ${seg} toward ${toward}`;
        assertSmooth(samples(run, t0 - 0.2, t0 + WAVE_SEC + 0.3), label, 1);
        // Mid-wave the hands wave (unlike the plain pose)...
        const mid = t0 + WAVE_SEC / 2;
        const [a, b] = [samples(run, mid, mid)[0]!, samples(plain, mid, mid)[0]!];
        assert.ok(
          a.hands[0]!.distanceTo(b.hands[0]!) + a.hands[1]!.distanceTo(b.hands[1]!) > 0.05,
          label,
        );
        // ...and at a stop it faces the hangar the rocket left.
        if (seg === "stay") {
          const h = hangars[toward]!;
          const r = (h.angleDeg * Math.PI) / 180;
          const at = workToDeck(a.pos.clone().divideScalar(WORK_SCALE)); // samples hold pos * WORK_SCALE
          const bearing = Math.atan2(
            h.radialOffset * Math.cos(r) - at.x,
            h.radialOffset * Math.sin(r) - at.z,
          );
          assert.ok(Math.abs(wrap(a.yaw - bearing)) < 0.2, `${label}: yaw ${a.yaw} vs ${bearing}`);
        }
        // After the wave it is back on its own timeline.
        const after = t0 + WAVE_SEC + 0.05;
        const [c, d] = [samples(run, after, after)[0]!, samples(plain, after, after)[0]!];
        assert.ok(Math.abs(wrap(c.yaw - d.yaw)) < 1e-9 && c.pos.distanceTo(d.pos) < 1e-9, label);
      }
    }
  }
});
