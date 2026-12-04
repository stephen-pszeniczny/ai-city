// Tests for the traffic paths: ambient passages and the data rocket's loop home keep clear of
// the station's keep-out zones and solid parts, every rock and every camera, never repeat,
// turn smoothly, and never allocate when sampled. Run: npm test.
// (The no-allocation check needs the garbage collector; npm test runs node --expose-gc.)
import assert from "node:assert/strict";
import { test } from "node:test";
import * as THREE from "three";

import { ringTubeDistance } from "../src/interior/stationLayout.ts";
import { DECK_Y, ROCK_SCALE, rockSeed, spinRate } from "../src/belt/growth/deck.ts";
import { deckWorldInto } from "../src/belt/traffic/padPoints.ts";
import { rockGeometry } from "../src/belt/space/rock.ts";
import { LOOK } from "../src/belt/look.ts";
import { ASTEROIDS, orbitPosition } from "../src/belt/space/orbit.ts";
import { STATION_KEEP_OUT, STATION_TOP_PAD, intrudes } from "../src/belt/stationKeepOut.ts";
import type { AsteroidId } from "../src/belt/surfaceLayout.ts";
import {
  deckTopInto,
  padInto,
  padNormalInto,
  padWorld,
  postOfficePads,
  rockCentreWorld,
  rockRadius,
  worldToDeckInto,
} from "../src/belt/traffic/padPoints.ts";
import { AMBIENT_STYLES, LONGEST_ROCKET, ROCKET_STYLES } from "../src/belt/traffic/rocketStyles.ts";
import { DESK_SIGHTS, hidesDesk, inDeskPicture } from "../src/belt/traffic/deskView.ts";
import {
  climbClock,
  flightPose,
  liftTime,
  padEnds,
  poseTmp,
  type PoseEnv,
  type PoseState,
} from "../src/belt/traffic/rocketPose.ts";
import { DESK_SPOT } from "../src/interior/workspace.ts";
import { stationGap } from "../src/belt/traffic/stationBody.ts";
import {
  HOME_SLACK,
  ambientPath,
  controlPoints,
  deskAxisInto,
  deskSightsInto,
  measure,
  padCheckSpan,
  padHits,
  headingAt,
  homePoseRunner,
  pointAt,
  returnPath,
  visitPath,
  leavePath,
  startAt,
  trafficCameras,
  type PathContext,
  type PathKind,
  type TrafficPath,
} from "../src/belt/traffic/trafficPaths.ts";

const ids = ASTEROIDS.map((a) => a.id as AsteroidId);
const T = [0, 41, 97.5, 250, 611];
const END = 0.08;
/** Half the longest rocket: how far a rocket's nose can be from its centre. */
const BODY = LONGEST_ROCKET / 2;

/** The conditions a path is checked under: growth (1 to 1.3) and orbit speed (normal and reduced motion). */
const WORLDS: { name: string; speed: number; growth: (id: string) => number }[] = [
  {
    name: "mixed growth",
    speed: 0.02,
    growth: (id) => (id === "mail" ? 1.3 : id === "gym" ? 1.15 : 1),
  },
  { name: "growth 1", speed: 0.02, growth: () => 1 },
  { name: "growth 1.3", speed: 0.02, growth: () => 1.3 },
  { name: "reduced motion", speed: 0.004, growth: (id) => (id === "mail" ? 1.3 : 1.1) },
];
const world = WORLDS[0]!;
const ctxOf = (w: (typeof WORLDS)[number]): PathContext => ({
  speed: w.speed,
  growthOf: w.growth,
  cameras: [],
});
const SPEED = world.speed;
const GROWTH = world.growth;
const ctx = ctxOf(world);

const seeds = Array.from({ length: 200 }, (_, i) => i);
const ambient = (w: (typeof WORLDS)[number]) =>
  seeds.map((seed) => ambientPath(seed, T[seed % T.length]!, ctxOf(w)));
const paths = ambient(world);

type Stats = {
  keepOut: number;
  rock: number;
  camera: number;
  station: number;
  ring: number;
  homeCamera: number;
  standing: number;
  heading: number;
};
const fresh = (): Stats => ({
  keepOut: Infinity,
  rock: Infinity,
  camera: Infinity,
  station: Infinity,
  ring: Infinity,
  homeCamera: Infinity,
  standing: Infinity,
  heading: 0,
});
const stats = fresh();

const angle = (a: THREE.Vector3, b: THREE.Vector3) =>
  (Math.acos(THREE.MathUtils.clamp(a.dot(b), -1, 1)) * 180) / Math.PI;

/** Check one path against the rules (independently of the generator's own measuring). */
function check(
  path: TrafficPath,
  label: string,
  w = world,
  into = stats,
  rockFloor = LOOK.traffic.rockClear,
) {
  const p = new THREE.Vector3();
  const box = new THREE.Box3();
  const c = new THREE.Vector3();
  const pad = new THREE.Vector3();
  const h = new THREE.Vector3();
  const h0 = headingAt(path, 0, new THREE.Vector3());
  for (let i = 0; i <= 100; i++) {
    const u = i / 100;
    const t = path.t0 + u * path.seconds;
    const ends = u < END || u > 1 - END;
    pointAt(path, u, p);
    if (i > 0) {
      headingAt(path, u, h);
      const deg = angle(h0, h);
      h0.copy(h);
      into.heading = Math.max(into.heading, deg);
      assert.ok(
        deg <= (path.kind === "return" ? 6.5 : 6),
        `${label} turns ${deg.toFixed(2)} degrees at u=${u}`,
      );
    }
    if (!ends) {
      box.setFromCenterAndSize(p, new THREE.Vector3(2 * BODY, 2 * BODY, 2 * BODY));
      assert.equal(
        intrudes(box, STATION_KEEP_OUT)?.name ?? null,
        null,
        `${label} keep-out at ${u}`,
      );
      for (const z of STATION_KEEP_OUT)
        into.keepOut = Math.min(into.keepOut, z.box.distanceToPoint(p));
    }
    // The station's solid parts: the whole way, take-off and landing included.
    const gap = stationGap(p);
    const ring = ringTubeDistance(p);
    into.station = Math.min(into.station, gap);
    into.ring = Math.min(into.ring, ring);
    assert.ok(
      gap >= BODY - (ends ? HOME_SLACK : 0),
      `${label} is ${gap.toFixed(2)} from the station at u=${u}`,
    );
    assert.ok(
      ring >= BODY - (ends ? HOME_SLACK : 0),
      `${label} is ${ring.toFixed(2)} from the ring at u=${u}`,
    );
    for (const id of ids) {
      rockCentreWorld(id, t, w.speed, w.growth(id), c);
      const g = p.distanceTo(c) - rockRadius(id, w.growth(id));
      // The home rock is not a sphere: the raycast test below checks it against the real mesh.
      if (id === path.home || id === path.dest) continue;
      into.rock = Math.min(into.rock, g);
      assert.ok(g >= rockFloor, `${label} ${id} gap ${g.toFixed(2)} at u=${u}`);
    }
    const foot = new THREE.Vector3();
    for (const id of ids) {
      if ((id === path.home || id === path.dest) && (u < 3 * END || u > 1 - 3 * END)) continue;
      deckTopInto(id, t, w.speed, foot);
      const post = Math.hypot(
        p.x - foot.x,
        p.z - foot.z,
        p.y - THREE.MathUtils.clamp(p.y, foot.y, foot.y + LOOK.traffic.paths.standingHeight),
      );
      into.standing = Math.min(into.standing, post - LOOK.traffic.paths.standingRadius);
      assert.ok(
        post - LOOK.traffic.paths.standingRadius >= LOOK.traffic.rockClear,
        `${label} ${id} post gap ${(post - LOOK.traffic.paths.standingRadius).toFixed(2)} at u=${u}`,
      );
    }
    const cams = trafficCameras(t, w.speed, w.growth);
    // Cameras 0 to 13 are the desk views, two per asteroid in ASTEROIDS order.
    for (let k = 0; k < cams.length; k++) {
      const d = p.distanceTo(cams[k]!);
      const owner = k < 14 ? ids[k >> 1] : null;
      if (
        owner &&
        (owner === path.home || owner === path.dest) &&
        (u < 2 * END || u > 1 - 2 * END)
      ) {
        // Beside its own pad the rocket may be nearer its desk camera than cameraGap, but only
        // more than 60 degrees off the camera's view axis.
        const axis = deskAxisInto(owner, k & 1, t, w.speed, new THREE.Vector3());
        const off = angle(axis, p.clone().sub(cams[k]!).normalize());
        if (off <= 60) {
          into.homeCamera = Math.min(into.homeCamera, d);
          assert.ok(
            d >= LOOK.traffic.cameraGap,
            `${label} is ${d.toFixed(2)} from its own camera, ${off.toFixed(0)} deg off its axis, at u=${u}`,
          );
        }
        continue;
      }
      into.camera = Math.min(into.camera, d);
      assert.ok(d >= LOOK.traffic.cameraGap, `${label} camera ${d.toFixed(2)} at u=${u}`);
    }
  }
}

test("200 ambient seeds start or end at a launch pad, with the far end at least 70 out", () => {
  seeds.forEach((seed, i) => {
    const path = paths[i]!;
    const t0 = T[seed % T.length]!;
    assert.ok(path.kind === "outbound" || path.kind === "inbound", `seed ${seed}`);
    const near = path.kind === "outbound" ? path.from().clone() : path.to().clone();
    const far = path.kind === "outbound" ? path.to() : path.from();
    const ends = [
      STATION_TOP_PAD,
      ...postOfficePads(path.kind === "outbound" ? t0 : t0 + path.seconds, SPEED, GROWTH("mail")),
    ];
    assert.ok(
      ends.some((e) => e.distanceTo(near) < 1e-6),
      `seed ${seed}: no launch pad at the near end`,
    );
    assert.ok(far.length() >= 70, `seed ${seed}: far end ${far.length().toFixed(1)}`);
  });
});

test("no two ambient paths repeat, and consecutive ones leave on different bearings", () => {
  const cps = paths.map((p) => controlPoints(p));
  for (let i = 0; i < cps.length; i++) {
    for (let j = i + 1; j < cps.length; j++) {
      const same = cps[i]![0].distanceTo(cps[j]![0]) < 1 && cps[i]![1].distanceTo(cps[j]![1]) < 1;
      assert.equal(same, false, `seeds ${i} and ${j} repeat`);
    }
  }
  const bearing = (p: TrafficPath) => {
    const far = p.kind === "outbound" ? p.to() : p.from();
    return (Math.atan2(far.z, far.x) * 180) / Math.PI;
  };
  for (let i = 1; i < paths.length; i++) {
    let d = Math.abs(bearing(paths[i]!) - bearing(paths[i - 1]!)) % 360;
    if (d > 180) d = 360 - d;
    assert.ok(d > 20, `seeds ${i - 1} and ${i}: ${d.toFixed(1)} degrees apart`);
  }
});

test("every ambient path keeps clear of the keep-outs, the station, every rock and every camera", () => {
  seeds.forEach((seed, i) => check(paths[i]!, `seed ${seed}`));
  const f = (n: number) => n.toFixed(2);
  console.log(
    `200 seeds, ${world.name}: keep-out ${f(stats.keepOut)} (rocket half ${f(BODY)}), ` +
      `station ${f(stats.station)}, ring ${f(stats.ring)}, rock gap ${f(stats.rock)}, ` +
      `camera ${f(stats.camera)}, own camera (within 60 deg of its axis) ${f(stats.homeCamera)}, standing post ${f(stats.standing)}, ` +
      `heading ${f(stats.heading)} degrees`,
  );
});

for (const w of WORLDS.slice(1)) {
  test(`ambient paths hold under ${w.name}`, () => {
    const into = fresh();
    ambient(w).forEach((p, seed) => check(p, `${w.name} seed ${seed}`, w, into));
  });
}

test("a return path loops out from its own pad and back to it in 12 to 22 seconds", () => {
  const c = new THREE.Vector3();
  const p = new THREE.Vector3();
  const into = fresh();
  let n = 0;
  for (const w of WORLDS) {
    for (const id of ids) {
      for (const seed of w === world ? [1, 2, 3] : [1]) {
        for (const t0 of [0, 53, 410]) {
          const path = returnPath(id, seed, t0, ctxOf(w));
          const label = `${w.name} ${id} seed ${seed} t0 ${t0}`;
          assert.ok(path.seconds >= 12 && path.seconds <= 22, `${label}: ${path.seconds}`);
          const g = w.growth(id);
          assert.ok(
            pointAt(path, 0, p).distanceTo(
              padInto(id, path.homePad, t0, w.speed, g, new THREE.Vector3()),
            ) < 1e-6,
            `${label} start`,
          );
          assert.ok(
            pointAt(path, 1, p).distanceTo(
              padInto(id, path.homePad, t0 + path.seconds, w.speed, g, new THREE.Vector3()),
            ) < 1e-6,
            `${label} end`,
          );
          let reach = 0;
          for (let i = 0; i <= 100; i++) {
            pointAt(path, i / 100, p);
            rockCentreWorld(id, t0 + (i / 100) * path.seconds, w.speed, g, c);
            reach = Math.max(reach, p.distanceTo(c) - rockRadius(id, g));
          }
          assert.ok(reach >= 15 && reach <= 30, `${label}: reach ${reach.toFixed(1)}`);
          // With every asteroid at its largest (1.3) the bounding spheres (8.4 x 1.3 = 10.9) leave no
          // room for Flight School's loop at one start phase (t0 0) to reach 15 out and also keep
          // 2.0 from the Library's sphere (the pad faces it; the cone allows 19 degrees): there it
          // keeps 1.0 (the real rocks are well inside their spheres).
          const tight = w.name === "growth 1.3" && id === "career" && t0 === 0;
          check(path, label, w, into, tight ? 1.0 : LOOK.traffic.rockClear);
          n++;
        }
      }
    }
  }
  console.log(
    `${n} return paths: rock gap ${into.rock.toFixed(2)}, camera ${into.camera.toFixed(2)}, ` +
      `own camera ${into.homeCamera.toFixed(2)}, heading ${into.heading.toFixed(2)} degrees`,
  );
});

test("pointAt and headingAt write into out and allocate nothing", () => {
  const path = paths[3]!;
  const out = new THREE.Vector3();
  const r = pointAt(path, 0.4, out);
  assert.equal(r, out);
  assert.equal(headingAt(path, 0.4, out), out);
  assert.ok(Math.abs(out.length() - 1) < 1e-9);
  // The heading is the curve's direction: a small step along it agrees.
  const a = pointAt(path, 0.5, new THREE.Vector3());
  const b = pointAt(path, 0.5001, new THREE.Vector3());
  const h = headingAt(path, 0.5, new THREE.Vector3());
  assert.ok(b.sub(a).normalize().dot(h) > 0.9999);
  // With --expose-gc: the heap grows by under 16 bytes a call. The engine boxes the double `u`
  // when it passes it to a function that is not inlined (one number, 8 to 16 bytes); a Vector3
  // or an array made per call would be several times that.
  const gc = (globalThis as { gc?: () => void }).gc;
  if (gc) {
    for (let i = 0; i < 20000; i++) pointAt(path, (i % 100) / 100, out);
    gc();
    const before = process.memoryUsage().heapUsed;
    const calls = 200000;
    for (let i = 0; i < calls; i++) {
      pointAt(path, (i % 100) / 100, out);
      headingAt(path, (i % 100) / 100, out);
    }
    const perCall = (process.memoryUsage().heapUsed - before) / (2 * calls);
    assert.ok(perCall < 16, `${perCall.toFixed(1)} bytes a call`);
  }
});

test("the orbit stays in step with the asteroid it is checked against", () => {
  // Guards the test's own assumption: rockCentreWorld follows orbitPosition.
  const [x, , z] = orbitPosition(ASTEROIDS[0]!.angleDeg, 10, SPEED);
  const c = rockCentreWorld(ASTEROIDS[0]!.id as AsteroidId, 10, SPEED, 1);
  assert.ok(Math.hypot(c.x - x, c.z - z) < 8);
});

// ---------------------------------------------------------------- the real rock and the pad's own axis

const ray = new THREE.Raycaster();
const rockMaterial = new THREE.MeshBasicMaterial({ side: THREE.DoubleSide });
const geoCache = new Map<string, THREE.BufferGeometry>();
/** The asteroid's real rock mesh in the world at time t (the same chain the scene builds). */
function rockMeshAt(id: AsteroidId, t: number, speed: number, growth: number): THREE.Mesh {
  const i = ASTEROIDS.findIndex((a) => a.id === id);
  if (!geoCache.has(id)) geoCache.set(id, rockGeometry(rockSeed(i), ASTEROIDS[i]!.tint));
  const group = new THREE.Group();
  const spin = new THREE.Group();
  const grown = new THREE.Group();
  const body = new THREE.Group();
  group.add(spin);
  spin.add(grown);
  grown.add(body);
  grown.position.y = DECK_Y;
  body.position.y = -DECK_Y;
  const [x, y, z] = orbitPosition(ASTEROIDS[i]!.angleDeg, t, speed);
  group.position.set(x, y, z);
  spin.rotation.y = t * spinRate(i);
  grown.scale.setScalar(growth);
  const mesh = new THREE.Mesh(geoCache.get(id)!, rockMaterial);
  mesh.scale.setScalar(ROCK_SCALE);
  body.add(mesh);
  group.updateMatrixWorld(true);
  return mesh;
}

/** How deep inside the real rock a world point is, along the line from the rock's middle (negative: outside). */
function depthInRock(id: AsteroidId, p: THREE.Vector3, t: number, w: (typeof WORLDS)[number]) {
  const mesh = rockMeshAt(id, t, w.speed, w.growth(id));
  const middle = mesh.getWorldPosition(new THREE.Vector3());
  const dir = p.clone().sub(middle);
  const d = dir.length();
  ray.set(middle, dir.normalize());
  ray.far = 200;
  const hits = ray.intersectObject(mesh);
  return hits.length ? hits[hits.length - 1]!.distance - d : -Infinity;
}

/** Every path that starts or ends on an asteroid's pad, under one world. */
function homePaths(w: (typeof WORLDS)[number]): [string, TrafficPath][] {
  const out: [string, TrafficPath][] = [];
  ambient(w).forEach((p, seed) => {
    if (p.home) out.push([`${w.name} seed ${seed}`, p]);
  });
  ids.forEach((id, i) => {
    for (const t0 of [0, 97.5]) {
      for (const seed of [1, 6, 10]) {
        const p = returnPath(id, seed, t0 + i, ctxOf(w));
        out.push([`${w.name} return ${id} seed ${seed} t0 ${t0 + i}`, p]);
      }
    }
  });
  return out;
}

test("no path enters the real rock of the asteroid it leaves or lands on", () => {
  const p = new THREE.Vector3();
  let deepest = -Infinity;
  let outside = Infinity;
  for (const [label, path] of homePaths(world)) {
    for (let i = 1; i <= 99; i++) {
      pointAt(path, i / 100, p);
      const t = path.t0 + (i / 100) * path.seconds;
      const depth = depthInRock(path.home!, p, t, world);
      deepest = Math.max(deepest, depth);
      outside = Math.min(outside, i / 100 < 0.16 || i / 100 > 0.84 ? Infinity : -depth);
      // Off and on the rocket's centre is outside the rock; clear of the pad it keeps most of
      // rockClear (the line to the rock's middle is longer than the way straight out).
      const clear = i / 100 < 0.16 || i / 100 > 0.84 ? 0 : 0.75 * LOOK.traffic.rockClear;
      assert.ok(
        -depth >= clear,
        `${label} u=${i / 100} is ${(-depth).toFixed(2)} outside the rock, wanted ${clear}`,
      );
    }
  }
  console.log(
    `deepest sample vs the real rock: ${deepest.toFixed(2)} (negative is outside); least distance out once clear of the pad ${outside.toFixed(2)}`,
  );
});

/** The direction a parked rocket points: straight out of its pad. */
function padUp(path: TrafficPath, end: "start" | "end", w: (typeof WORLDS)[number]) {
  const out = new THREE.Vector3(0, 1, 0);
  if (!path.home) return out;
  const t = end === "start" ? path.t0 : path.t0 + path.seconds;
  if (end === "end" && path.dest) return padNormalInto(path.dest, path.destPad ?? 0, t, out);
  return padNormalInto(path.home, path.homePad, t, out);
}

test("a rocket takes off and lands within 20 degrees of straight out of its pad", () => {
  const h = new THREE.Vector3();
  let worst = 0;
  const all: [string, TrafficPath][] = [
    ...paths.map((p, i): [string, TrafficPath] => [`seed ${i}`, p]),
    ...homePaths(world),
  ];
  for (const [label, path] of all) {
    const pe = padEnds(path.kind);
    const ends: ("start" | "end")[] = [
      ...(pe.start ? ["start" as const] : []),
      ...(pe.end ? ["end" as const] : []),
    ];
    for (const end of ends) {
      headingAt(path, end === "start" ? 0 : 1, h);
      if (end === "end") h.negate();
      const deg = angle(h, padUp(path, end, world));
      worst = Math.max(worst, deg);
      assert.ok(deg <= 20, `${label} ${end}: ${deg.toFixed(1)} degrees off the pad's up`);
    }
  }
  console.log(`worst take-off or landing angle: ${worst.toFixed(1)} degrees`);
});

// ---------------------------------------------------------------- pads and the desk view

const fresh3 = () => new THREE.Vector3();
/** The rocket's centre over the first seconds of a return flight, in world space. */
function climb(
  id: AsteroidId,
  path: TrafficPath,
  w: (typeof WORLDS)[number],
  secs: number,
  step = 0.1,
) {
  const L = ROCKET_STYLES[id].length;
  const g = w.growth(id);
  const env: PoseEnv = {
    padLive: (_e, t, out) => padInto(id, path.homePad, t, w.speed, g, out),
    padUp: (_e, t, out) => padNormalInto(id, path.homePad, t, out),
  };
  const st: PoseState = { flipSet: false, flipAxis: fresh3() };
  const tmp = poseTmp();
  const out = { p: fresh3(), h: fresh3(), heat: 0, phase: "flight" as const };
  const list: { elapsed: number; p: THREE.Vector3 }[] = [];
  for (let e = 0; e <= secs; e += step) {
    flightPose(path, e, path.t0 + e, L, true, false, env, st, tmp, out);
    list.push({ elapsed: e, p: out.p.clone() });
  }
  return list;
}

test("after its engine-lit pause a rocket climbs in the desk camera's picture for at least 2 seconds, at every window shape", () => {
  const hold = LOOK.traffic.holdSec;
  for (const w of WORLDS) {
    for (const id of ids) {
      for (const t0 of [0, 97.5]) {
        const path = returnPath(id, 1, t0, ctxOf(w));
        const list = climb(id, path, w, hold + 6);
        for (const aspect of [16 / 10, 16 / 9, 21 / 9]) {
          const deck = fresh3();
          let seen = 0;
          for (const { elapsed, p } of list) {
            worldToDeckInto(id, p, path.t0 + elapsed, w.speed, deck);
            if (!inDeskPicture(deck, aspect)) break;
            seen = elapsed;
          }
          // Only the time after the pause counts: the idle on the pad is not a climb.
          assert.ok(
            seen - hold >= 2,
            `${w.name} ${id} t0 ${t0} aspect ${aspect.toFixed(2)}: climbs in view ${(seen - hold).toFixed(1)} s`,
          );
        }
      }
    }
  }
});

/** Flight poses of a home path as drawn, `step` seconds apart: the rocket's centre and nose direction at each. */
function posesOf(path: TrafficPath, w: (typeof WORLDS)[number], length: number, step = 0.25) {
  const id = path.home!;
  const g = w.growth(id);
  const env: PoseEnv = {
    padLive: (_e, t, out) => padInto(id, path.homePad, t, w.speed, g, out),
    padUp: (_e, t, out) => padNormalInto(id, path.homePad, t, out),
  };
  const st: PoseState = { flipSet: false, flipAxis: fresh3() };
  const tmp = poseTmp();
  const out = { p: fresh3(), h: fresh3(), heat: 0, phase: "flight" as const };
  const { start: hasStart, end: hasEnd } = padEnds(path.kind);
  const list: { elapsed: number; p: THREE.Vector3; h: THREE.Vector3 }[] = [];
  for (let e = 0; e <= path.seconds; e += step) {
    st.flipSet = false;
    flightPose(path, e, path.t0 + e, length, hasStart, hasEnd, env, st, tmp, out);
    list.push({ elapsed: e, p: out.p.clone(), h: out.h.clone() });
  }
  return list;
}

const lengthOf = (path: TrafficPath) =>
  path.kind === "return"
    ? ROCKET_STYLES[path.home!].length
    : Math.max(...AMBIENT_STYLES.map((s) => s.length));
const profileOf = (path: TrafficPath) =>
  LOOK.traffic.paths.rocketProfile[path.kind === "return" ? path.home! : "ambient"];

test("the poses the path checks use are the poses drawn, over the whole flight", () => {
  let n = 0;
  for (const w of WORLDS) {
    for (const [label, path] of homePaths(w)) {
      const length = lengthOf(path);
      const run = homePoseRunner(path, ctxOf(w), length);
      const drawn = posesOf(path, w, length);
      for (const d of drawn) {
        const o = run(d.elapsed);
        assert.ok(o.p.distanceTo(d.p) < 1e-9, `${label} t=${d.elapsed}: position differs`);
        assert.ok(o.h.distanceTo(d.h) < 1e-9, `${label} t=${d.elapsed}: heading differs`);
        n++;
      }
    }
  }
  assert.ok(n > 1000, `${n} poses compared`);
});

test("a return flight cruises and lands at the pace it had before the slow start was added (cdcacb4)", () => {
  const T = LOOK.traffic;
  const lag = T.startEaseSec / 2;
  for (const w of WORLDS.slice(0, 2)) {
    for (const id of ids) {
      for (const seed of [1, 6]) {
        const path = returnPath(id, seed, 3, ctxOf(w));
        const total = path.seconds;
        const length = ROCKET_STYLES[id].length;
        const env: PoseEnv = {
          padLive: (_e, t, out) => padInto(id, path.homePad, t, w.speed, w.growth(id), out),
          padUp: (_e, t, out) => padNormalInto(id, path.homePad, t, out),
        };
        const st: PoseState = { flipSet: false, flipAxis: fresh3() };
        const tmp = poseTmp();
        const out = { p: fresh3(), h: fresh3(), heat: 0, phase: "flight" as const };
        const at = (e: number) => {
          st.flipSet = false;
          flightPose(path, e, path.t0 + e, length, true, true, env, st, tmp, out);
          return out.p.clone();
        };
        // The pre-slow-start function is the same one for a path that is not an own take-off:
        // the curve eased over (seconds - holdSec), from the end of the pause.
        const kind = path.kind;
        const old = (e: number) => {
          const was = path.seconds;
          path.kind = "outbound";
          path.seconds = was - lag;
          try {
            st.flipSet = false;
            flightPose(path, e, path.t0 + e, length, true, true, env, st, tmp, out);
          } finally {
            path.kind = kind;
            path.seconds = was;
          }
          return out.p.clone();
        };
        // Distance covered in a 1.5 s window: cruise (middle) and the landing approach (3 to 1.5 s out).
        const run = (f: (e: number) => THREE.Vector3, from: number) =>
          f(from).distanceTo(f(from + 1.5));
        const midNow = run(at, total / 2 - 0.75);
        const midOld = run(old, total / 2 - 0.75 - lag);
        assert.ok(
          Math.abs(midNow / midOld - 1) < 0.02,
          `${id} seed ${seed} cruise ${midNow.toFixed(3)} vs ${midOld.toFixed(3)}`,
        );
        const landNow = run(at, total - 3);
        const landOld = run(old, total - 3 - lag);
        assert.ok(
          Math.abs(landNow / landOld - 1) < 0.02,
          `${id} seed ${seed} landing ${landNow.toFixed(3)} vs ${landOld.toFixed(3)}`,
        );
      }
    }
  }
});

test("a rocket as drawn, along its whole length, never stands between the desk camera and the robot, the desk or the screen", () => {
  const sights = DESK_SIGHTS.map(fresh3);
  const cam = fresh3();
  const q = fresh3();
  for (const w of WORLDS.slice(0, 2)) {
    for (const [label, path] of homePaths(w)) {
      const id = path.home!;
      const length = lengthOf(path);
      const profile = profileOf(path);
      for (const { elapsed, p, h } of posesOf(path, w, length)) {
        const t = path.t0 + elapsed;
        deskSightsInto(id, t, w.speed, sights);
        deckWorldInto(id, DESK_SPOT.camera, t, w.speed, cam);
        profile.forEach((r, k) => {
          q.copy(h)
            .multiplyScalar((k / (profile.length - 1) - 0.5) * length)
            .add(p);
          assert.equal(
            hidesDesk(cam, sights, q, r),
            false,
            `${label} t=${elapsed.toFixed(2)} station ${k}`,
          );
        });
        // And the camera gap holds at every point of its own flight, take-off included.
        assert.ok(
          p.distanceTo(cam) >= LOOK.traffic.cameraGap,
          `${label} t=${elapsed.toFixed(2)}: ${p.distanceTo(cam).toFixed(2)} from its camera`,
        );
      }
    }
  }
});

test("the desk-hiding check is not blind: a rocket put in front of the camera hides the desk, and a long rocket's nose is checked", () => {
  const w = WORLDS[0]!;
  const path = returnPath("jobs", 1, 0, ctxOf(w));
  const sights = DESK_SIGHTS.map(fresh3);
  const cam = fresh3();
  deskSightsInto("jobs", path.t0, w.speed, sights);
  deckWorldInto("jobs", DESK_SPOT.camera, path.t0, w.speed, cam);
  const mid = cam.clone().lerp(sights[sights.length - 1]!, 0.5);
  assert.equal(hidesDesk(cam, sights, mid, 0.3), true, "a rocket on the sight line");
  // The nose, far along a long rocket, is on the line though its centre is not.
  const centre = mid.clone().add(new THREE.Vector3(0, 0, 4));
  assert.equal(hidesDesk(cam, sights, centre, 0.3), false);
  const nose = centre.clone().sub(new THREE.Vector3(0, 0, 4));
  assert.equal(hidesDesk(cam, sights, nose, 0.3), true);
  assert.ok(measure(path, ctxOf(w)).hides === 0, "a real return path hides nothing");
});

test("a rocket's real pose clears its pad's platform, tower, cradle, deck, mouth, struts and chains from lift-off to touchdown", () => {
  let checked = 0;
  let hangars = 0;
  for (const w of WORLDS) {
    for (const [label, path] of homePaths(w)) {
      assert.equal(padHits(path, ctxOf(w)), 0, label);
      checked++;
      if (path.homePad > 0) hangars++;
    }
  }
  assert.ok(checked > 40, `${checked} paths checked`);
  assert.ok(hangars >= 4, `${hangars} paths use the Post Office's hangars`);
});

test("the pad test is not blind: a rocket wider than its pad's clearance, or longer than its body, is caught", () => {
  const path = returnPath("career", 1, 0, ctx);
  const own = LOOK.traffic.paths.rocketProfile.career;
  assert.equal(padHits(path, ctx, own), 0);
  // A rocket much wider than its pad's tower clearance touches the gantry.
  assert.ok(
    padHits(
      path,
      ctx,
      own.map((r) => r * 2.2),
    ) > 0,
    "a wide rocket should hit the tower",
  );
  // And one that is wide all along touches it high up, where the real, slim body does not.
  const reach = LOOK.traffic.paths.rocketRadius.career;
  assert.ok(
    padHits(
      path,
      ctx,
      own.map(() => reach * 1.9),
    ) > 0,
    "a wide body should hit the tower",
  );
  // The Post Office's hangars catch a wide rocket too (the struts, chains, cradle or mouth).
  const hangar = homePaths(world).find(([, p]) => p.homePad > 0)![1];
  assert.equal(padHits(hangar, ctx), 0);
  assert.ok(
    padHits(
      hangar,
      ctx,
      LOOK.traffic.paths.rocketProfile.ambient.map((r) => r * 2.5),
    ) > 0,
    "a wide rocket should hit the hangar",
  );
});

test("the pad check and the rock check leave no part of a flight between them", () => {
  for (const w of WORLDS) {
    for (const [label, path] of homePaths(w)) {
      assert.ok(
        padCheckSpan(path) >= 2 * END * path.seconds,
        `${label}: pad window ${padCheckSpan(path).toFixed(1)} s, rock check starts at ${(2 * END * path.seconds).toFixed(1)} s`,
      );
    }
  }
  // A long flight (the longest ambient path) is covered too, which a fixed 4.5 s was not.
  const long = { seconds: 70 } as TrafficPath;
  assert.ok(padCheckSpan(long) >= 2 * END * 70);
});

test("a rocket on a hangar's cradle points along the cradle's axis and leaves within 20 degrees of it", () => {
  let checked = 0;
  for (const w of WORLDS) {
    for (const [label, path] of homePaths(w)) {
      if (path.homePad === 0 || path.kind === "inbound") continue;
      const axis = padNormalInto(path.home!, path.homePad, path.t0, new THREE.Vector3());
      const list = posesOf(path, w, lengthOf(path), 0.1);
      // On the cradle (during the pause) it is the axis itself.
      assert.ok(
        list[0]!.h.angleTo(axis) < 1e-6,
        `${label}: at rest ${(list[0]!.h.angleTo(axis) * 57.3).toFixed(2)} deg`,
      );
      // And through the pause and the first half second of the climb its heading stays within the tests' 20 degrees of the (turning) axis,
      for (const { elapsed, h } of list) {
        if (elapsed > LOOK.traffic.holdSec + 0.5) break;
        const live = padNormalInto(
          path.home!,
          path.homePad,
          path.t0 + elapsed,
          new THREE.Vector3(),
        );
        assert.ok(
          h.angleTo(live) * 57.3 <= 20,
          `${label} t=${elapsed.toFixed(1)}: ${(h.angleTo(live) * 57.3).toFixed(1)} deg`,
        );
      }
      checked++;
    }
  }
  assert.ok(checked >= 4, `${checked} hangar take-offs`);
});

test("startAt keeps the take-off in view after a redraw", () => {
  const path = returnPath("jobs", 3, 5, ctx);
  startAt(path, 200);
  const list = climb("jobs", path, world, 4);
  const deck = fresh3();
  worldToDeckInto("jobs", list[10]!.p, path.t0 + list[10]!.elapsed, world.speed, deck);
  assert.ok(inDeskPicture(deck, 16 / 9));
});

test("padEnds: one rule for which ends of a flight have a pad, for every kind", () => {
  const kinds: Record<PathKind, { start: boolean; end: boolean }> = {
    outbound: { start: true, end: false },
    inbound: { start: false, end: true },
    return: { start: true, end: true },
    data: { start: true, end: true },
    visit: { start: true, end: true },
    leave: { start: true, end: true },
  };
  for (const [kind, want] of Object.entries(kinds)) {
    assert.deepEqual(padEnds(kind as PathKind), want, kind);
  }
});

// ---------------------------------------------------------------- visits

const BAYED = ids.filter((id) => id !== "mail");
/** Every asteroid to every other asteroid that has a bay: 36 pairs. */
const PAIRS: [AsteroidId, AsteroidId][] = ids.flatMap((a) =>
  BAYED.filter((b) => b !== a).map((b): [AsteroidId, AsteroidId] => [a, b]),
);

test("there are 36 visit pairs: every asteroid to every other that has a bay", () => {
  assert.equal(PAIRS.length, 36);
});

const visits = (w: (typeof WORLDS)[number], pairs = PAIRS, t0s = [0]) =>
  pairs.flatMap(([a, b], i): [string, TrafficPath][] =>
    t0s.flatMap((t0): [string, TrafficPath][] => {
      const c = ctxOf(w);
      const t = t0 + i * 3;
      return [
        [`${w.name} ${a}>${b} t0 ${t}`, visitPath(a, b, 1 + (i % 3), t, c)],
        [`${w.name} ${b}>${a} (leave) t0 ${t}`, leavePath(b, a, 1 + (i % 3), t, c)],
      ];
    }),
  );

test("a visit leaves its own pad and lands in the other asteroid's bay; the way home is the reverse", () => {
  const p = new THREE.Vector3();
  for (const w of [world]) {
    for (const [label, path] of visits(w)) {
      const leaving = path.kind === "leave";
      assert.ok(path.kind === "visit" || leaving, label);
      const [from, to] = [path.home!, path.dest!];
      assert.notEqual(from, to);
      const [fromPad, toPad] = leaving ? [1, 0] : [0, 1];
      assert.equal(path.homePad, fromPad, label);
      assert.equal(path.destPad, toPad, label);
      assert.ok(
        pointAt(path, 0, p).distanceTo(
          padInto(from, fromPad, path.t0, w.speed, w.growth(from), new THREE.Vector3()),
        ) < 1e-6,
        `${label} start`,
      );
      assert.ok(
        pointAt(path, 1, p).distanceTo(
          padInto(to, toPad, path.t0 + path.seconds, w.speed, w.growth(to), new THREE.Vector3()),
        ) < 1e-6,
        `${label} end`,
      );
      assert.deepEqual(padEnds(path.kind), { start: true, end: true });
    }
  }
});

test("visit paths keep every clearance the home paths keep: station, rocks, posts, cameras, turns", () => {
  const into = fresh();
  let n = 0;
  for (const w of [world, WORLDS[2]!]) {
    const pairs = w === world ? PAIRS : PAIRS.filter((_, i) => i % 3 === 0);
    for (const [label, path] of visits(w, pairs)) {
      check(path, label, w, into, 1.0);
      n++;
    }
  }
  console.log(
    `${n} visit paths: rock gap ${into.rock.toFixed(2)}, camera ${into.camera.toFixed(2)}, heading ${into.heading.toFixed(2)}`,
  );
});

test("a visit's real pose clears both pads, its own rocket's outline at take-off and in the bay at touchdown, and hides no desk", () => {
  for (const [label, path] of visits(world)) {
    assert.equal(padHits(path, ctxOf(world)), 0, label);
    const m = measure(path, ctxOf(world));
    assert.equal(m.hides, 0, `${label} hides a desk`);
  }
});

test("a visit takes off and lands within 20 degrees of straight out of its pad and bay", () => {
  const h = new THREE.Vector3();
  for (const [label, path] of visits(world)) {
    headingAt(path, 0, h);
    assert.ok(angle(h, padUp(path, "start", world)) <= 20, `${label} start`);
    headingAt(path, 1, h).negate();
    assert.ok(angle(h, padUp(path, "end", world)) <= 20, `${label} end`);
  }
});

test("a visit from the own pad keeps the eased climb; leaving a bay starts at the usual pace; both hold 1.6 s", () => {
  const a = visitPath("jobs", "gym", 1, 0, ctx);
  const b = leavePath("gym", "jobs", 1, 0, ctx);
  const hold = LOOK.traffic.holdSec;
  assert.equal(hold, 1.6);
  assert.ok(climbClock(a, hold + 2, true) < liftTime(hold + 2, true), "eased");
  assert.equal(climbClock(b, hold + 2, true), liftTime(hold + 2, true));
  assert.equal(liftTime(hold - 0.1, true), 0, "idle on the pad");
});

test("after its engine-lit pause a visiting rocket climbs in its own desk picture for at least 2 seconds", () => {
  const hold = LOOK.traffic.holdSec;
  for (const id of ids) {
    const to = BAYED.find((b) => b !== id)!;
    const path = visitPath(id, to, 1, 0, ctx);
    const list = climb(id, path, world, hold + 6);
    for (const aspect of [16 / 10, 16 / 9, 21 / 9]) {
      const deck = fresh3();
      let seen = 0;
      for (const { elapsed, p } of list) {
        worldToDeckInto(id, p, path.t0 + elapsed, world.speed, deck);
        if (!inDeskPicture(deck, aspect)) break;
        seen = elapsed;
      }
      assert.ok(
        seen - hold >= 2,
        `${id} aspect ${aspect.toFixed(2)}: ${(seen - hold).toFixed(1)} s`,
      );
    }
  }
});

test("a visit's flight time is its arc at cruise speed (at least visitSeconds[0]) plus the eased start's lag, the same rule as a return", () => {
  for (const [from, to] of [
    ["jobs", "library"],
    ["gym", "projects"],
    ["career", "relationships"],
  ] as const) {
    const path = visitPath(from, to, 1, 0, ctx);
    let len = 0;
    const p = new THREE.Vector3();
    const q = new THREE.Vector3();
    pointAt(path, 0, p);
    for (let i = 1; i <= 400; i++) {
      pointAt(path, i / 400, q);
      len += q.distanceTo(p);
      p.copy(q);
    }
    const cruise = path.seconds - T_LAG;
    const [lo, hi] = LOOK.traffic.paths.visitSeconds;
    assert.ok(cruise >= lo - 1e-6 && cruise <= hi + 1e-6, `${from}>${to}: cruise ${cruise}`);
    const want = Math.min(hi, Math.max(lo, len / LOOK.traffic.speed));
    assert.ok(Math.abs(want - cruise) / cruise < 0.08, `${from}>${to}: ${len} over ${cruise}`);
  }
});
const T_LAG = LOOK.traffic.startEaseSec / 2;
