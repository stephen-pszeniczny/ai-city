// Tests for the traffic schedule: plain rockets visit other asteroids' bays about once a minute,
// at most one plain rocket in the air, landed rockets stay parked, no pad or bay ever holds two,
// data rockets queue in order and wait for a free bay, pooled flights, and at most one path drawn
// per tick. Run: npm test.
import assert from "node:assert/strict";
import { test } from "node:test";
import * as THREE from "three";

import { LOOK } from "../src/belt/look.ts";
import type { QualityLevel } from "../src/belt/quality.ts";
import { ASTEROIDS } from "../src/belt/space/orbit.ts";
import type { AsteroidId } from "../src/belt/surfaceLayout.ts";
import type { BeltRoute } from "../src/belt/traffic/beltRoute.ts";
import type { PathContext, TrafficPath } from "../src/belt/traffic/trafficPaths.ts";
import { ambientPath, leavePath, visitPath } from "../src/belt/traffic/trafficPaths.ts";
import {
  createSchedule,
  DATA_MESHES,
  type Flight,
  type PathFactories,
  type Schedule,
} from "../src/belt/traffic/trafficSchedule.ts";
import { hangarLaunches, publishLaunches, takeLaunches } from "../src/belt/traffic/launchedFrom.ts";
import { RobotJobSchedule } from "../src/belt/robotJobSchedule.ts";

const T = LOOK.traffic;
const ids = ASTEROIDS.map((a) => a.id as AsteroidId);
const BAYED = ids.filter((id) => id !== "mail");
const ctx: PathContext = { speed: T.speed, growthOf: () => 0, cameras: [] };
const seen = () => true;
const DT = 1 / 60;
const isPlain = (f: Flight) => f.path.kind !== "data";

/** Cheap stand-in paths, counting every draw. */
function stubs() {
  const counter = { draws: 0, ids: [] as string[] };
  const stub = (
    kind: TrafficPath["kind"],
    seed: number,
    t0: number,
    home?: AsteroidId,
    dest?: AsteroidId,
  ): TrafficPath => {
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
      home,
      dest,
      homePad: kind === "leave" ? 1 : 0,
      destPad: kind === "leave" ? 0 : 1,
      redraw: () => {},
    };
  };
  const paths: PathFactories = {
    ambient: (seed, t0, _c, want) => {
      const p = stub(want?.outbound === false ? "inbound" : "outbound", seed, t0);
      if (want && want.spot < 2) {
        p.home = "mail";
        p.homePad = want.spot + 1;
      }
      return p;
    },
    visit: (from, to, seed, t0) => stub("visit", seed, t0, from, to),
    leave: (host, own, seed, t0) => stub("leave", seed, t0, host, own),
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

/** Where every rocket is, as "asteroid:pad" or "air". */
const spots = (s: Schedule) =>
  s.fleet().map((r) => (r.at ? `${r.at.asteroid}:${r.at.pad}` : "air"));

for (const quality of ["high", "balanced"] as const) {
  test(`${quality}: over 2 hours plain launches are 45 to 90 s apart on average, one plain rocket at most, the sky often empty`, () => {
    const { sched, counter } = make(quality, 3);
    const starts: number[] = [];
    let emptyTicks = 0;
    let counted = 0;
    const ticks = 2 * 3600 * 60;
    for (let i = 0; i < ticks; i++) {
      const t = i * DT;
      const before = counter.draws;
      const r = sched.tick(t, false, seen);
      assert.ok(counter.draws - before <= 1, "at most one path drawn per tick");
      assert.ok(
        sched.inAir().filter(isPlain).length <= T.maxPlainInAir,
        "more than one plain in the air",
      );
      assert.ok(sched.inAir().length <= T.maxInAir);
      for (const f of r.launched) if (isPlain(f)) starts.push(t);
      if (t > 120) {
        counted++;
        if (sched.inAir().length === 0) emptyTicks++;
      }
    }
    const gaps = starts.slice(1).map((s, i) => s - starts[i]!);
    const mean = gaps.reduce((a, b) => a + b, 0) / gaps.length;
    assert.ok(mean >= 45 && mean <= 90, `mean gap ${mean.toFixed(1)} s`);
    assert.ok(Math.min(...gaps) >= T.plainEverySec[0] - 1, `shortest gap ${Math.min(...gaps)}`);
    assert.ok(
      emptyTicks / counted >= 0.25,
      `empty only ${((emptyTicks / counted) * 100).toFixed(0)}%`,
    );
    console.log(
      `# ${quality}: mean gap ${mean.toFixed(1)} s, sky empty ${((emptyTicks / counted) * 100).toFixed(0)}%`,
    );
  });
}

test("every plain trip goes to a different asteroid, every visitor goes home, destinations vary", () => {
  const { sched } = make("high", 5);
  const visits: Record<string, number> = {};
  const away = new Map<string, number>();
  let homeTrips = 0;
  let ambient = 0;
  let plain = 0;
  for (let i = 0; i < 4 * 3600 * 60; i++) {
    const t = i * DT;
    for (const f of sched.tick(t, false, seen).launched) {
      if (!isPlain(f)) continue;
      plain++;
      if (f.path.kind === "visit") {
        assert.notEqual(f.path.home, f.path.dest);
        assert.ok(f.path.dest !== "mail", "nothing lands at the Post Office");
        assert.deepEqual(f.dest, { kind: "building", id: f.path.dest, home: false });
        visits[f.path.dest!] = (visits[f.path.dest!] ?? 0) + 1;
        away.set(f.path.home!, t);
      } else if (f.path.kind === "leave") {
        assert.deepEqual(f.dest, { kind: "building", id: f.path.dest, home: true });
        const left = away.get(f.path.dest!);
        assert.ok(left !== undefined, "a rocket went home that was not away");
        assert.ok(t - left! <= 900, `stayed away ${(t - left!).toFixed(0)} s`);
        away.delete(f.path.dest!);
        homeTrips++;
      } else ambient++;
    }
    for (const [id, since] of away) assert.ok(t - since < 900, `${id} stuck away`);
  }
  const total = Object.values(visits).reduce((a, b) => a + b, 0);
  for (const id of BAYED) {
    const n = visits[id] ?? 0;
    assert.ok(n > 0 && n / total < 0.35, `${id} got ${n} of ${total} visits`);
  }
  assert.ok(homeTrips >= total - 6);
  assert.ok(ambient > 0 && ambient / plain < 0.4, `${ambient} ambient of ${plain}`);
});

test("a visitor stays parked in the bay for the stay range before it goes home", () => {
  const { sched } = make("high", 7);
  const landed = new Map<string, number>();
  const stays: number[] = [];
  for (let i = 0; i < 3 * 3600 * 60; i++) {
    const t = i * DT;
    const r = sched.tick(t, false, seen);
    for (const f of r.launched) {
      if (f.path.kind === "visit") landed.set(f.path.home!, t + f.path.seconds);
      if (f.path.kind === "leave") {
        stays.push(t - landed.get(f.path.dest!)!);
      }
    }
  }
  assert.ok(stays.length > 20);
  assert.ok(Math.min(...stays) >= T.stayRangeSec[0] - 1, `shortest stay ${Math.min(...stays)}`);
});

test("no pad or bay ever holds two rockets, and a rocket never launches toward an occupied bay", () => {
  const { sched } = make("high", 9);
  const inbound = new Set<string>();
  for (let i = 0; i < 4 * 3600 * 60; i++) {
    const t = i * DT;
    const before = spots(sched);
    const r = sched.tick(t, false, seen);
    const now = spots(sched).filter((s) => s !== "air");
    assert.equal(
      new Set(now).size,
      now.length,
      `two rockets in one spot at ${t.toFixed(1)}: ${now}`,
    );
    for (const f of r.launched) {
      if (f.path.kind !== "visit") continue;
      const bay = `${f.path.dest}:1`;
      assert.ok(!before.includes(bay), `launched toward the occupied ${bay}`);
      assert.ok(!inbound.has(bay), `launched toward ${bay} while another is on the way`);
      inbound.add(bay);
    }
    for (const f of sched.inAir()) if (f.path.kind === "visit") inbound.add(`${f.path.dest}:1`);
    for (const b of [...inbound]) {
      if (!sched.inAir().some((f) => f.path.kind === "visit" && `${f.path.dest}:1` === b))
        inbound.delete(b);
    }
  }
});

test("a landed rocket stays: parked plus flying is always the whole fleet of seven", () => {
  const { sched } = make("balanced", 11);
  assert.equal(sched.fleet().length, 7);
  let sawParkedAway = false;
  for (let i = 0; i < 2 * 3600 * 60; i++) {
    sched.tick(i * DT, false, seen);
    const fleet = sched.fleet();
    assert.equal(fleet.length, 7);
    const flying = fleet.filter((r) => r.at === null).length;
    const plainFlights = sched
      .inAir()
      .filter((f) => f.path.kind === "visit" || f.path.kind === "leave").length;
    assert.equal(flying, plainFlights, `flying ${flying} vs flights ${plainFlights}`);
    assert.equal(fleet.filter((r) => r.at !== null).length + flying, 7);
    assert.deepEqual([...new Set(fleet.map((r) => r.id))].sort(), [...ids].sort());
    if (fleet.some((r) => r.at && r.at.asteroid !== r.id)) sawParkedAway = true;
  }
  assert.ok(sawParkedAway, "no rocket ever stayed in a bay");
});

test("hold launches nothing, flights still land, and launching resumes after", () => {
  const { sched } = make("high", 2);
  let t = 0;
  let i = 0;
  for (; t < 400; t = ++i * DT) sched.tick(t, false, seen);
  for (let n = 0; n < 60 * 300; n++, t = ++i * DT) {
    assert.equal(sched.tick(t, true, seen).launched.length, 0);
  }
  assert.equal(sched.inAir().length, 0, "flights landed during the hold");
  let launched = 0;
  for (let n = 0; n < 60 * 200; n++, t = ++i * DT)
    launched += sched.tick(t, false, seen).launched.length;
  assert.ok(launched >= 1);
});

test("the schedule only ever holds maxInAir flight objects", () => {
  const { sched } = make("balanced", 4);
  const all = new Set<Flight>();
  for (let i = 0; i < 60 * 3600; i++) {
    for (const f of sched.tick(i * DT, false, seen).launched) all.add(f);
  }
  assert.ok(all.size <= T.maxInAir, `${all.size} flight objects`);
});

test("queued data rockets launch in order, do not count toward the plain limit, never above 3 in the air", () => {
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
  let withPlain = 0;
  for (let n = 0; n < 60 * 1800 && order.length < 6; n++, t = ++i * DT) {
    const r = sched.tick(t, false, seen);
    assert.ok(sched.inAir().length <= 3);
    assert.ok(sched.inAir().filter(isPlain).length <= 1);
    for (const f of r.launched)
      if (f.path.kind === "data") {
        order.push(f.dest.kind === "building" ? f.dest.id : "?");
        if (sched.inAir().some(isPlain)) withPlain++;
      }
    sched.releaseBay("jobs");
  }
  assert.deepEqual(order, ["jobs", "finance", "jobs", "finance", "jobs", "finance"]);
  assert.deepEqual(counter.ids.filter((x) => x.includes(">")).slice(0, 6), routes);
  assert.ok(withPlain >= 0);
});

test("a data rocket waits while its destination's bay is taken, claims it at launch and stays parked after landing", () => {
  const s = stubs();
  const sched = createSchedule({ quality: "high", seed: 3, ctx, paths: s.paths });
  assert.equal(sched.bayFree("jobs"), true);
  assert.equal(sched.claimBay("jobs"), true);
  assert.equal(sched.claimBay("jobs"), false, "a taken bay cannot be claimed twice");
  assert.equal(sched.bayFree("jobs"), false);
  sched.enqueueData("career>jobs");
  let i = 0;
  let flew = 0;
  for (; i < 60 * 300; i++) {
    for (const f of sched.tick(i * DT, false, seen).launched) if (f.path.kind === "data") flew++;
  }
  assert.equal(flew, 0, "launched toward a taken bay");
  sched.releaseBay("jobs");
  let landed = false;
  for (let n = 0; n < 60 * 900 && !landed; n++, i++) {
    const r = sched.tick(i * DT, false, seen);
    for (const f of r.launched) if (f.path.kind === "data") flew++;
    if (flew) assert.equal(sched.bayFree("jobs"), false, "the bay was free while data held it");
    if (flew && !sched.inAir().some((f) => f.path.kind === "data")) landed = true;
  }
  assert.equal(flew, 1);
  assert.equal(landed, true);
  // It stays parked: no visit ever takes the bay, however long we wait.
  for (let n = 0; n < 60 * 1200; n++, i++) {
    for (const f of sched.tick(i * DT, false, seen).launched) {
      assert.ok(
        !(f.path.kind === "visit" && f.path.dest === "jobs"),
        "a visit took the data rocket's bay",
      );
    }
    assert.equal(sched.dataHeld("jobs"), true);
    assert.equal(sched.bayFree("jobs"), false);
  }
  sched.releaseBay("jobs");
  assert.equal(sched.dataHeld("jobs"), false);
  assert.equal(sched.bayFree("jobs"), true);
  // The Vault's route goes to a station room, which has no bay to wait for.
  assert.equal(sched.bayFree("planner" as never), true);
});

test("a data flight claimed its bay at launch: a visit planned in the same tick never gets it", () => {
  for (const seed of [1, 2, 3, 4, 5, 6, 7, 8]) {
    const s = stubs();
    const sched = createSchedule({ quality: "high", seed, ctx, paths: s.paths });
    let i = 0;
    let enq = 0;
    const heldBays = new Set<string>();
    for (; i < 60 * 3600; i++) {
      if (i % (60 * 150) === 0) sched.enqueueData(enq++ % 3 === 2 ? "jobs>finance" : "career>jobs");
      const r = sched.tick(i * DT, false, seen);
      for (const f of r.launched) {
        if (f.path.kind === "visit")
          assert.ok(!heldBays.has(f.path.dest!), `seed ${seed}: visit into a held bay`);
        if (f.path.kind === "data" && f.dest.kind === "building" && f.dest.id !== "finance") {
          assert.equal(sched.bayFree(f.dest.id), false, "the bay was not claimed at launch");
          heldBays.add(f.dest.id);
        }
      }
      for (const b of [...heldBays])
        assert.equal(sched.bayFree(b as never), false, `${b} lost to someone else`);
      if (i % (60 * 400) === 0) {
        for (const b of [...heldBays]) {
          sched.releaseBay(b as never);
          heldBays.delete(b);
        }
      }
    }
    assert.ok(enq > 10);
  }
});

test("ambient rockets park too: every ambient rocket is flying or parked on a hangar or the station pad, none pops in or out", () => {
  const { sched } = make("high", 21);
  const spotsNow = () => sched.ambientSpots().map((x) => x.style !== null);
  assert.equal(sched.ambientSpots().length, 3);
  let prev = spotsNow();
  const starts = new Set<string>();
  starts.add(prev.join());
  let outbound = 0;
  let inbound = 0;
  let sawParkedAfterLanding = 0;
  for (let i = 0; i < 4 * 3600 * 60; i++) {
    const r = sched.tick(i * DT, false, seen);
    const now = spotsNow();
    const air = sched
      .inAir()
      .filter((f) => f.path.kind === "outbound" || f.path.kind === "inbound");
    assert.ok(air.length <= 1, "more than one ambient flight");
    for (const f of r.launched) {
      if (f.path.kind === "outbound") {
        outbound++;
        assert.equal(prev[f.spot!], true, "an outbound rocket left an empty spot");
        assert.equal(now[f.spot!], false, "the spot still holds the rocket that left");
        assert.equal(f.stays, false);
      } else if (f.path.kind === "inbound") {
        inbound++;
        assert.equal(prev[f.spot!], false, "an inbound rocket is heading for a taken spot");
        assert.equal(f.stays, true);
      }
    }
    // Only the landing of an inbound flight fills a spot, and only the launch of an outbound one empties it.
    for (let k = 0; k < 3; k++) {
      if (now[k] && !prev[k]) {
        assert.ok(r.landed.length > 0, "a rocket appeared on a spot with no landing");
        sawParkedAfterLanding++;
      }
      if (!now[k] && prev[k])
        assert.ok(
          r.launched.some((f) => f.spot === k),
          "a rocket vanished from a spot",
        );
    }
    // No spot is ever promised to two rockets.
    for (const f of air) if (f.path.kind === "inbound") assert.equal(now[f.spot!], false);
    prev = now;
  }
  assert.ok(outbound > 5 && inbound > 5, `${outbound} out, ${inbound} in`);
  assert.ok(sawParkedAfterLanding > 5);
  // The start state follows the seed: across seeds the hangars are sometimes full and sometimes empty.
  for (const seed of [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]) {
    starts.add(
      make("high", seed)
        .sched.ambientSpots()
        .map((x) => x.style !== null)
        .join(),
    );
  }
  assert.ok(starts.size >= 3, `${starts.size} different start states`);
});

test("data routes wait for a data path factory and are never dropped silently", () => {
  const s = stubs();
  const sched = createSchedule({
    quality: "high",
    seed: 1,
    ctx,
    paths: { ambient: s.paths.ambient, visit: s.paths.visit, leave: s.paths.leave },
  });
  assert.equal(sched.enqueueData("career>jobs"), true);
  let i = 0;
  for (; i < 60 * 600; i++) {
    for (const f of sched.tick(i * DT, false, seen).launched) assert.notEqual(f.path.kind, "data");
  }
  sched.attachDataPath(s.paths.data!);
  let data = 0;
  for (let n = 0; n < 60 * 600; n++, i++) {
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
  const sched = createSchedule({ quality: "high", seed: 2, ctx, paths: s.paths });
  const kinds = new Set<string>();
  for (let i = 0; i < 60 * 4 * 3600; i++) {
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
  let data = 0;
  let enq = 0;
  for (let i = 0; i < 60 * 3600; i++) {
    const t = i * DT;
    if (i % (60 * 200) === 0) sched.enqueueData(enq++ % 2 ? "jobs>finance" : "career>jobs");
    const before = counter.draws;
    const blind = t % 100 < 40;
    const r = sched.tick(t, false, () => !blind);
    assert.ok(counter.draws - before <= 1);
    for (const f of r.launched) if (f.path.kind === "data") data++;
    assert.ok(sched.inAir().length <= 3);
    // A parked data rocket holds its bay until the caller lets it go (Task 6 will).
    if (i % 600 === 0 && sched.dataHeld("jobs")) sched.releaseBay("jobs");
  }
  assert.equal(data, enq, "every queued data route flew");
});

test("nothing is allocated per tick once warm", (t) => {
  const { sched } = make("high", 8);
  for (let i = 0; i < 60 * 300; i++) sched.tick(i * DT, false, seen);
  const g = (globalThis as { gc?: () => void }).gc;
  if (!g) return void t.skip("run the tests with node --expose-gc (npm test does)");
  g();
  const before = process.memoryUsage().heapUsed;
  for (let i = 60 * 300; i < 60 * 330; i++) sched.tick(i * DT, false, seen);
  g();
  assert.ok(process.memoryUsage().heapUsed - before < 200_000);
});

test("the real path factories: one draw per tick, visits and homecomings fly", () => {
  let draws = 0;
  const sched = createSchedule({
    quality: "balanced",
    seed: 11,
    ctx,
    paths: {
      ambient: (...a) => (draws++, ambientPath(...a)),
      visit: (...a) => (draws++, visitPath(...a)),
      leave: (...a) => (draws++, leavePath(...a)),
    },
  });
  let worst = 0;
  let launched = 0;
  const kinds = new Set<string>();
  const dt = 0.25;
  for (let i = 0; i < 12 * 60 * 4; i++) {
    const t = i * dt;
    const before = draws;
    const t0 = performance.now();
    const r = sched.tick(t, false, seen);
    worst = Math.max(worst, performance.now() - t0);
    assert.ok(draws - before <= 1, "at most one path drawn per tick");
    launched += r.launched.length;
    for (const f of r.launched) kinds.add(f.path.kind);
    for (const f of sched.inAir()) assert.ok(f.path.seconds > 0 && f.startedAt <= t);
    assert.equal(sched.fleet().length, 7);
  }
  assert.ok(launched >= 5, `${launched} launches`);
  assert.ok(kinds.has("visit"), [...kinds].join());
  console.log(`# real paths: ${launched} launches in 12 min, worst tick ${worst.toFixed(0)} ms`);
});

test("the real ambient factory serves each spot: rockets leave full spots and park on empty ones", () => {
  const sched = createSchedule({
    quality: "high",
    seed: 5,
    ctx,
    paths: {
      ambient: (...a) => ambientPath(...a),
      visit: (...a) => visitPath(...a),
      leave: (...a) => leavePath(...a),
    },
  });
  const spotsSeen = new Set<number>();
  let out = 0;
  let inn = 0;
  const dt = 0.25;
  for (let i = 0; i < 1.5 * 3600 * 4; i++) {
    for (const f of sched.tick(i * dt, false, seen).launched) {
      if (f.spot === undefined) continue;
      spotsSeen.add(f.spot);
      if (f.stays) inn++;
      else out++;
    }
  }
  assert.ok(out > 3 && inn > 3, `${out} out, ${inn} in`);
  assert.equal(spotsSeen.size, 3, `spots used: ${[...spotsSeen].join()}`);
});

// ---------------------------------------------------------------- data rocket: source bay, stay, fly-off

/** The stand-in paths plus a way out of a bay (the real one is dataOutDrawing). */
function stubsWithOut() {
  const s = stubs();
  const paths: PathFactories = {
    ...s.paths,
    data: (route: BeltRoute, seed, t0) => {
      s.counter.ids.push(route);
      const p = s.paths.ambient(seed, t0, ctx);
      p.kind = "data";
      p.home = route === "career>jobs" ? "career" : "jobs";
      p.homePad = 1;
      p.dest = route === "career>jobs" ? "jobs" : undefined;
      p.destPad = 1;
      return p;
    },
    dataOut: (host, seed, t0) => {
      const p = s.paths.ambient(seed, t0, ctx, { spot: 2, outbound: true });
      p.kind = "outbound";
      p.home = host;
      p.homePad = 1;
      return p;
    },
  };
  return { ...s, paths };
}

test("a data rocket leaves from Flight School's bay, so it waits while that bay is taken", () => {
  const s = stubsWithOut();
  const sched = createSchedule({ quality: "high", seed: 3, ctx, paths: s.paths });
  assert.equal(sched.claimBay("career"), true);
  sched.enqueueData("career>jobs");
  let i = 0;
  let flew = 0;
  for (; i < 60 * 300; i++) {
    for (const f of sched.tick(i * DT, false, seen).launched) if (f.path.kind === "data") flew++;
  }
  assert.equal(flew, 0, "launched from a taken bay");
  sched.releaseBay("career");
  for (let n = 0; n < 60 * 300; n++, i++) {
    for (const f of sched.tick(i * DT, false, seen).launched) {
      if (f.path.kind !== "data") continue;
      flew++;
      assert.deepEqual(f.dest, { kind: "building", id: "jobs", home: false });
      assert.equal(f.path.home, "career");
    }
  }
  assert.equal(flew, 1);
});

test("jobs>finance leaves from the Opportunity Office's bay, so it waits while that bay is taken", () => {
  const s = stubsWithOut();
  const sched = createSchedule({ quality: "high", seed: 3, ctx, paths: s.paths });
  assert.equal(sched.claimBay("jobs"), true);
  sched.enqueueData("jobs>finance");
  let i = 0;
  let flew = 0;
  for (; i < 60 * 300; i++) {
    for (const f of sched.tick(i * DT, false, seen).launched) if (f.path.kind === "data") flew++;
  }
  assert.equal(flew, 0, "launched from a taken bay");
  sched.releaseBay("jobs");
  for (let n = 0; n < 60 * 300; n++, i++) {
    for (const f of sched.tick(i * DT, false, seen).launched) {
      if (f.path.kind !== "data") continue;
      flew++;
      assert.deepEqual(f.dest, { kind: "building", id: "finance", home: false });
      assert.equal(f.stays, false, "nothing parks at the Vault");
    }
  }
  assert.equal(flew, 1);
});

test("a data rocket parks in the bay for the visit stay range, then flies outbound and frees the bay", () => {
  const s = stubsWithOut();
  const sched = createSchedule({ quality: "high", seed: 5, ctx, paths: s.paths });
  sched.enqueueData("career>jobs");
  let landedAt = -1;
  let leftAt = -1;
  let dataIn = false;
  const isData = (f: Flight) => f.style.glow;
  for (let i = 0; i < 60 * 1800 && leftAt < 0; i++) {
    const t = i * DT;
    const r = sched.tick(t, false, seen);
    for (const f of r.launched) {
      if (f.path.kind === "outbound" && isData(f)) {
        leftAt = t;
        assert.deepEqual(f.dest, { kind: "outbound" });
        assert.equal(f.leavesBay, "jobs");
        assert.equal(f.stays, false);
        assert.equal(sched.dataHeld("jobs"), false, "the bay is let go as it leaves");
        assert.equal(sched.bayFree("jobs"), true);
      }
    }
    const flying = sched.inAir().some((f) => f.path.kind === "data");
    if (flying) dataIn = true;
    if (dataIn && !flying && landedAt < 0) landedAt = t;
    if (landedAt >= 0 && leftAt < 0) {
      assert.equal(sched.dataHeld("jobs"), true, "still parked");
      assert.equal(sched.bayFree("jobs"), false);
    }
  }
  assert.ok(landedAt > 0 && leftAt > 0, "it landed and then left");
  const stay = leftAt - landedAt;
  const [lo, hi] = T.stayRangeSec;
  // The path is drawn ahead and launches wait for a free slot, so allow a little slack.
  assert.ok(stay >= lo - 1 && stay <= hi + 20, `stayed ${stay.toFixed(1)} s`);
});

test("an outbound data rocket does not count as a plain rocket and never blocks the plain schedule", () => {
  const s = stubsWithOut();
  const sched = createSchedule({ quality: "high", seed: 7, ctx, paths: s.paths });
  let enq = 0;
  let plain = 0;
  let outbound = 0;
  for (let i = 0; i < 60 * 3600; i++) {
    if (i % (60 * 400) === 0) sched.enqueueData(enq++ % 2 ? "jobs>finance" : "career>jobs");
    const r = sched.tick(i * DT, false, seen);
    const plainNow = sched.inAir().filter((f) => !f.style.glow).length;
    assert.ok(plainNow <= T.maxPlainInAir);
    assert.ok(sched.inAir().length <= T.maxInAir);
    for (const f of r.launched) {
      if (f.style.glow && f.path.kind === "outbound") outbound++;
      else if (!f.style.glow) plain++;
    }
  }
  assert.ok(outbound >= 3, `${outbound} fly-offs`);
  assert.ok(plain > 20, `${plain} plain launches`);
});

test("a data flight's engine-lit hold and take-off start after the roll-out and the erect", () => {
  const s = stubsWithOut();
  const sched = createSchedule({ quality: "high", seed: 3, ctx, paths: s.paths });
  sched.enqueueData("career>jobs");
  const pre = T.dataRoll.rollSec + T.dataRoll.erectSec;
  let checked = false;
  for (let i = 0; i < 60 * 300 && !checked; i++) {
    const t = i * DT;
    for (const f of sched.tick(t, false, seen).launched) {
      if (f.path.kind !== "data") continue;
      assert.ok(
        Math.abs(f.startedAt - (t + pre)) < 1e-9,
        "the flight proper starts after the pre-launch",
      );
      assert.ok(Math.abs(f.path.t0 - f.startedAt) < 1e-9, "its ends are live from then");
      checked = true;
    }
  }
  assert.ok(checked);
});

test("a docking flight stays in the air through the slide and the iris: the cap of 3 holds, and its slot is not freed early", () => {
  const s = stubsWithOut();
  const paths: PathFactories = {
    ...s.paths,
    data: (route, seed, t0) => {
      const p = s.paths.data!(route, seed, t0, ctx) as TrafficPath;
      if (route === "jobs>finance") p.docks = true;
      return p;
    },
  };
  const sched = createSchedule({ quality: "high", seed: 3, ctx, paths });
  sched.enqueueData("jobs>finance");
  let f: Flight | null = null;
  let i = 0;
  for (; i < 60 * 120 && !f; i++)
    for (const l of sched.tick(i * DT, false, seen).launched) if (l.path.kind === "data") f = l;
  assert.ok(f, "launched");
  const flight = f as unknown as Flight;
  const end = flight.startedAt + flight.path.seconds;
  const inAir = () => sched.inAir().some((x) => x.id === flight.id);
  for (; i * DT < end + 1; i++) sched.tick(i * DT, false, seen);
  assert.equal(inAir(), true, "still counted just after its flight");
  for (; i * DT < end + T.vaultDock.dockHoldSec - 0.2; i++) sched.tick(i * DT, false, seen);
  assert.equal(inAir(), true, "still counted until its slide and iris are done");
  for (; i * DT < end + T.vaultDock.dockHoldSec + 1; i++) sched.tick(i * DT, false, seen);
  assert.equal(inAir(), false, "gone after");
});

test("a data rocket's source bay is reserved from launch until lift-off, so no visitor takes it during the roll-out", () => {
  const s = stubsWithOut();
  const sched = createSchedule({ quality: "high", seed: 3, ctx, paths: s.paths });
  sched.enqueueData("jobs>finance");
  let f: Flight | null = null;
  let i = 0;
  for (; i < 60 * 120 && !f; i++)
    for (const l of sched.tick(i * DT, false, seen).launched) if (l.path.kind === "data") f = l;
  const flight = f as unknown as Flight;
  assert.ok(flight, "launched");
  const liftOff = flight.startedAt + T.holdSec;
  assert.equal(sched.bayFree("jobs"), false, "taken at launch");
  for (; i * DT < liftOff - 0.1; i++) {
    sched.tick(i * DT, false, seen);
    assert.equal(sched.bayFree("jobs"), false, `taken at ${i * DT}`);
  }
  for (; i * DT < liftOff + 0.5; i++) sched.tick(i * DT, false, seen);
  assert.equal(sched.bayFree("jobs"), true, "free once it has lifted off");
});

test("the view's data meshes cover a launch in the same tick as an out-flight's end", () => {
  // Traffic shows a tick's launches before it releases the flights that ended in that same tick, so
  // it is built with one data mesh more than the data rockets that may be out at once. (The schedule
  // draws the next data path only after a slot frees, so today a launch trails the end by a tick or
  // more; the spare mesh keeps a same-tick launch from flying unseen should that ever change.)
  assert.equal(DATA_MESHES, T.dataRockets + 1);
  let best = 0;
  for (let seed = 1; seed <= 12; seed++) {
    for (const every of [200, 400, 900]) {
      const s = stubsWithOut();
      const sched = createSchedule({ quality: "high", seed, ctx, paths: s.paths });
      const meshes = new Map<number, boolean>(); // flight id -> its mesh is freed when it lands
      let busy = 0;
      let peak = 0;
      for (let i = 0; i < 60 * 3600; i++) {
        const t = i * DT;
        if (i % every === 0) {
          sched.enqueueData(seed % 2 ? "career>jobs" : "jobs>finance");
          sched.enqueueData(seed % 3 ? "jobs>finance" : "career>jobs");
        }
        const r = sched.tick(t, false, seen);
        for (const f of r.launched) {
          if (!f.style.glow) continue;
          if (!f.leavesBay) busy++;
          meshes.set(f.id, !f.stays);
        }
        peak = Math.max(peak, busy);
        for (const id of r.landed) if (meshes.get(id)) busy--;
        for (const id of r.landed) meshes.delete(id);
        if (i % every === every / 2) sched.releaseBay("jobs");
      }
      best = Math.max(best, peak);
    }
  }
  assert.ok(best <= DATA_MESHES, `${best} data meshes wanted, ${DATA_MESHES} built`);
});

test("robot jobs never change the traffic schedule: identical launches with or without them", () => {
  const record = (withRobots: boolean) => {
    const { sched } = make("high", 7);
    const robots = new RobotJobSchedule(3, ["mail"], { pathLength: () => 6, stopsAt: () => [0.5] });
    const from: string[] = [];
    const log: string[] = [];
    let waves = 0;
    for (let t = 0; t < 4 * 3600; t += 0.1) {
      const res = sched.tick(t, false, seen);
      for (const f of res.launched)
        log.push(`${f.id}@${t.toFixed(1)}:${f.spot ?? "-"}:${f.stays ?? "-"}`);
      if (!withRobots) continue;
      publishLaunches(res.launched);
      const runs = robots.tick(t, {
        visiting: null,
        hold: false,
        levelUp: null,
        reducedMotion: false,
        skip: false,
        flying: false,
        launchedFrom: takeLaunches(from),
      });
      if (runs.some((r) => r.waveUntil !== undefined)) waves++;
    }
    return { log, waves };
  };
  const plain = record(false);
  const robots = record(true);
  assert.ok(plain.log.length > 20);
  assert.deepEqual(robots.log, plain.log);
  assert.ok(robots.waves > 0, "the robots did wave at some launches");
});

test("hangar launches name the Post Office hangar a rocket left (arrivals and other flights don't count)", () => {
  const f = (spot: number | undefined, stays: boolean) => ({ spot, stays }) as unknown as Flight;
  assert.deepEqual(
    hangarLaunches([f(0, false), f(1, false), f(1, true), f(2, false), f(undefined, false)], []),
    ["mail:0", "mail:1"],
  );
});
