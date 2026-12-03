// Tests for the traffic schedule: at most 3 rockets in the air (the sky may be empty), returning rockets about
// once per window, hold, pooled flights, queued data rockets, and at most one path drawn per
// tick. Run: npm test.
import assert from "node:assert/strict";
import { test } from "node:test";
import * as THREE from "three";

import { LOOK } from "../src/belt/look.ts";
import type { QualityLevel } from "../src/belt/quality.ts";
import { ASTEROIDS } from "../src/belt/space/orbit.ts";
import type { AsteroidId } from "../src/belt/surfaceLayout.ts";
import type { BeltRoute } from "../src/belt/traffic/beltRoute.ts";
import type { PathContext, TrafficPath } from "../src/belt/traffic/trafficPaths.ts";
import { ambientPath, returnPath } from "../src/belt/traffic/trafficPaths.ts";
import {
  createSchedule,
  type Flight,
  type PathFactories,
} from "../src/belt/traffic/trafficSchedule.ts";

const T = LOOK.traffic;
const ids = ASTEROIDS.map((a) => a.id as AsteroidId);
const ctx: PathContext = { speed: T.speed, growthOf: () => 0, cameras: [] };
const seen = () => true;
const DT = 1 / 60;

/** Cheap stand-in paths, counting every draw. */
function stubs() {
  const counter = { draws: 0, ids: [] as string[] };
  const stub = (kind: TrafficPath["kind"], seed: number, t0: number): TrafficPath => {
    counter.draws++;
    const a = new THREE.Vector3(seed, 0, 0);
    return {
      kind,
      from: () => a,
      to: () => a,
      c1: new THREE.Vector3(),
      c2: new THREE.Vector3(),
      seconds: 12 + ((seed * 7) % 28),
      t0,
      homePad: 0,
      redraw: () => {},
    };
  };
  const paths: PathFactories = {
    ambient: (seed, t0) => stub("outbound", seed, t0),
    ret: (id, seed, t0) => {
      counter.ids.push(id);
      return stub("return", seed, t0);
    },
    data: (route: BeltRoute, seed, t0) => {
      counter.ids.push(route);
      return stub("data", seed, t0);
    },
  };
  return { counter, paths };
}

const make = (quality: QualityLevel, seed = 1) => {
  const s = stubs();
  return { ...s, sched: createSchedule({ quality, seed, ctx, paths: s.paths }) };
};

for (const quality of ["high", "balanced"] as const) {
  test(`${quality}: at most 3 in the air for 2 hours, one draw per tick, returns and gaps`, () => {
    const { sched, counter } = make(quality, 3);
    let min = 99;
    let max = 0;
    const launches: Record<string, number> = {};
    const last: Record<string, number> = {};
    let gap = 0;
    const ticks = 2 * 3600 * 60;
    for (let i = 0; i < ticks; i++) {
      const t = i * DT;
      const before = counter.draws;
      const r = sched.tick(t, false, seen);
      assert.ok(counter.draws - before <= 1, "at most one path drawn per tick");
      if (t > 5) {
        min = Math.min(min, sched.inAir().length);
        max = Math.max(max, sched.inAir().length);
      }
      assert.ok(sched.inAir().length <= T.maxInAir);
      for (const f of r.launched) {
        if (f.dest.kind !== "building" || !f.dest.home) continue;
        const k = f.dest.id;
        launches[k] = (launches[k] ?? 0) + 1;
        if (last[k] !== undefined) gap = Math.max(gap, t - last[k]!);
        last[k] = t;
      }
    }
    assert.ok(min >= T.minInAir, `min ${min}`);
    assert.ok(max <= T.maxInAir, `max ${max}`);
    for (const id of ids) {
      // about one flight per window (70..160 s) plus the wait for a free slot
      const n = launches[id] ?? 0;
      assert.ok(n > 7200 / 260 && n < 7200 / 60, `${id} flew ${n} times`);
    }
    assert.ok(gap < 400, `longest gap ${gap}`);
    console.log(
      `# ${quality}: in air ${min}..${max}, returns ${JSON.stringify(launches)}, longest gap ${gap.toFixed(0)} s`,
    );
  });
}

test("a landing that would leave the sky empty launches in the same tick", () => {
  const { sched } = make("high");
  let t = 0;
  let warm = false;
  for (let i = 0; i < 60 * 600; i++, t = i * DT) {
    const had = sched.inAir().length;
    const r = sched.tick(t, false, seen);
    if (t > 5) warm = true;
    if (warm && r.landed.length && had === r.landed.length) {
      assert.ok(r.launched.length >= 1, "relaunched at once");
    }
    if (warm) assert.ok(sched.inAir().length >= 1);
  }
});

test("returns leave at different seconds", () => {
  const { sched } = make("high", 5);
  const times: number[] = [];
  for (let i = 0; i < 60 * 1200; i++) {
    for (const f of sched.tick(i * DT, false, seen).launched) {
      if (f.dest.kind === "building" && f.dest.home) times.push(f.startedAt);
    }
  }
  for (let i = 1; i < times.length; i++) {
    assert.ok(Math.floor(times[i]!) !== Math.floor(times[i - 1]!), "no two in the same second");
  }
});

test("hold keeps one flying, launches nothing more, and flights still land", () => {
  const { sched } = make("high", 2);
  let t = 0;
  let i = 0;
  for (; t < 400; t = ++i * DT) sched.tick(t, false, seen);
  const startIds = new Set(sched.inAir().map((f) => f.id));
  for (let n = 0; n < 60 * 300; n++, t = ++i * DT) {
    const r = sched.tick(t, true, seen);
    const air = sched.inAir().length;
    // a launch under hold only happens when the sky would otherwise be empty
    if (r.launched.length) assert.equal(air, 1);
    assert.ok(air >= 1 || n < 1);
    for (const id of r.landed) startIds.delete(id);
  }
  // the flights that were up when the hold began have all landed
  assert.equal(startIds.size, 0);
  assert.ok(sched.inAir().length <= 1);
});

test("the schedule only ever holds maxInAir flight objects", () => {
  const { sched } = make("balanced", 4);
  const all = new Set<Flight>();
  for (let i = 0; i < 60 * 3600; i++) {
    const r = sched.tick(i * DT, false, seen);
    for (const f of r.launched) all.add(f);
  }
  assert.ok(all.size <= T.maxInAir, `${all.size} flight objects`);
});

test("queued data rockets launch in order as slots free, ahead of the rest, never above 3", () => {
  const { sched, counter } = make("high", 6);
  let t = 0;
  let i = 0;
  for (; t < 60; t = ++i * DT) sched.tick(t, false, seen);
  const routes: BeltRoute[] = [
    "career>jobs",
    "jobs>finance",
    "career>jobs",
    "jobs>finance",
    "career>jobs",
    "jobs>finance",
  ];
  routes.forEach((r) => sched.enqueueData(r));
  counter.ids.length = 0;
  const order: string[] = [];
  for (let n = 0; n < 60 * 600 && order.length < 6; n++, t = ++i * DT) {
    const r = sched.tick(t, false, seen);
    assert.ok(sched.inAir().length <= 3);
    for (const f of r.launched)
      if (f.path.kind === "data") order.push(f.dest.kind === "building" ? f.dest.id : "?");
  }
  assert.deepEqual(order, ["jobs", "finance", "jobs", "finance", "jobs", "finance"]);
  assert.deepEqual(counter.ids.filter((x) => x.includes(">")).slice(0, 6), routes);
});

test("data routes wait for a data path factory and are never dropped silently", () => {
  const s = stubs();
  const sched = createSchedule({
    quality: "high",
    seed: 1,
    ctx,
    paths: { ambient: s.paths.ambient, ret: s.paths.ret },
  });
  assert.equal(sched.enqueueData("career>jobs"), true);
  let i = 0;
  for (; i < 60 * 120; i++) {
    for (const f of sched.tick(i * DT, false, seen).launched) assert.notEqual(f.path.kind, "data");
  }
  sched.attachDataPath(s.paths.data!);
  let data = 0;
  for (let n = 0; n < 60 * 120; n++, i++) {
    for (const f of sched.tick(i * DT, false, seen).launched) if (f.path.kind === "data") data++;
  }
  assert.equal(data, 1, "the waiting route flew once a factory was attached");
});

test("enqueueData says when the queue is full", () => {
  const { sched } = make("high", 9);
  let refused = 0;
  for (let i = 0; i < T.dataQueueMax + 5; i++) if (!sched.enqueueData("career>jobs")) refused++;
  assert.equal(refused, 5);
});

test("arriving ambient rockets name where they land", () => {
  const s = stubs();
  const inbound: PathFactories["ambient"] = (seed, t0) => {
    const p = s.paths.ambient(seed, t0, ctx);
    p.kind = "inbound";
    if (seed % 2) p.home = "mail";
    return p;
  };
  const sched = createSchedule({
    quality: "high",
    seed: 2,
    ctx,
    paths: { ...s.paths, ambient: inbound },
  });
  const kinds = new Set<string>();
  for (let i = 0; i < 60 * 1800; i++) {
    for (const f of sched.tick(i * DT, false, seen).launched) {
      if (f.path.kind !== "inbound") continue;
      if (f.path.home) assert.deepEqual(f.dest, { kind: "building", id: "mail", home: false });
      else assert.deepEqual(f.dest, { kind: "station" });
      kinds.add(f.dest.kind);
    }
  }
  assert.deepEqual([...kinds].sort(), ["building", "station"]);
});

test("a long run with data routes and a sometimes-blind inView never has more than 3 flying", () => {
  const { sched, counter } = make("high", 12);
  let min = 99;
  let empty = 0;
  let data = 0;
  let enq = 0;
  for (let i = 0; i < 60 * 3600; i++) {
    const t = i * DT;
    if (i % (60 * 200) === 0) {
      sched.enqueueData(enq++ % 2 ? "jobs>finance" : "career>jobs");
    }
    const before = counter.draws;
    // out of view for 40 s in every 100
    const blind = t % 100 < 40;
    const r = sched.tick(t, false, () => !blind);
    assert.ok(counter.draws - before <= 1);
    for (const f of r.launched) if (f.path.kind === "data") data++;
    if (t > 5) {
      const n = sched.inAir().length;
      min = Math.min(min, n);
      assert.ok(n <= 3);
      if (n === 0) empty++;
    }
  }
  // the sky may be empty at times; it is not usually
  assert.ok(empty < 60 * 3600 * 0.05, `empty ${(empty / 60).toFixed(0)} s of an hour`);
  assert.equal(data, enq, "every queued data route flew");
});

test("nothing is allocated per tick once warm", (t) => {
  const { sched } = make("high", 8);
  for (let i = 0; i < 60 * 300; i++) sched.tick(i * DT, false, seen);
  const g = (globalThis as { gc?: () => void }).gc;
  if (!g) return void t.skip("run the tests with node --expose-gc (npm test does)");
  g();
  const before = process.memoryUsage().heapUsed;
  // flights land and launch with stub paths drawn (a few objects) but the schedule adds none:
  // compare against a generous allowance per draw
  for (let i = 60 * 300; i < 60 * 330; i++) sched.tick(i * DT, false, seen);
  g();
  assert.ok(process.memoryUsage().heapUsed - before < 200_000);
});

test("the real path factories: one draw per tick, rockets keep flying", () => {
  let draws = 0;
  const sched = createSchedule({
    quality: "balanced",
    seed: 11,
    ctx,
    paths: {
      ambient: (...a) => (draws++, ambientPath(...a)),
      ret: (...a) => (draws++, returnPath(...a)),
    },
  });
  let worst = 0;
  let minAir = 99;
  let launched = 0;
  let first = 0;
  const dt = 0.25;
  for (let i = 0; i < 4 * 60 * 4; i++) {
    const t = i * dt;
    const before = draws;
    const t0 = performance.now();
    const r = sched.tick(t, false, seen);
    const ms = performance.now() - t0;
    if (i === 0) first = ms;
    else worst = Math.max(worst, ms);
    assert.ok(draws - before <= 1, "at most one path drawn per tick");
    launched += r.launched.length;
    if (t > 5) minAir = Math.min(minAir, sched.inAir().length);
    for (const f of sched.inAir()) assert.ok(f.path.seconds > 0 && f.startedAt <= t);
  }
  assert.ok(minAir >= 1, `min ${minAir}`);
  assert.ok(launched > 3);
  console.log(
    `# real paths: ${launched} launches in 4 min, first tick ${first.toFixed(0)} ms, worst later tick ${worst.toFixed(0)} ms`,
  );
});
