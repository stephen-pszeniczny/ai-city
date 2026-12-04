// Tests for the data rocket's paths: Flight School to the Opportunity Office, and the way out of
// the belt afterwards. Run: npm test.
import assert from "node:assert/strict";
import { test } from "node:test";
import * as THREE from "three";

import type { BuildingId } from "../src/api.ts";
import { LOOK } from "../src/belt/look.ts";
import { deckWorldInto, featureColumns, padInto } from "../src/belt/traffic/padPoints.ts";
import { padEnds } from "../src/belt/traffic/rocketPose.ts";
import { dataOutPath, dataPath } from "../src/belt/traffic/dataPaths.ts";
import { padEndsOf } from "../src/belt/traffic/rocketPose.ts";
import { VAULT_DOCK, VAULT_PORT, intrudes } from "../src/belt/stationKeepOut.ts";
import { findLeaver } from "../src/belt/traffic/dataLeaver.ts";
import { hoverText } from "../src/belt/traffic/trafficHover.ts";
import {
  headingAt,
  measure,
  padHits,
  pointAt,
  type PathContext,
} from "../src/belt/traffic/trafficPaths.ts";

const worlds: { speed: number; growth: (id: string) => number }[] = [
  { speed: 0.02, growth: (id) => (id === "mail" ? 1.3 : id === "career" ? 1.15 : 1) },
  { speed: 0.02, growth: () => 1 },
  { speed: 0.02, growth: () => 1.3 },
  { speed: 0.004, growth: () => 1.1 },
];
const ctxOf = (w: (typeof worlds)[number]): PathContext => ({
  speed: w.speed,
  growthOf: w.growth,
  cameras: [],
});
const seeds = [1, 2, 3, 4, 5, 6];
const starts = [0, 41, 97.5, 250, 611];

test("career>jobs runs from Flight School's visitor bay to the Opportunity Office's visitor bay, both ends live", () => {
  for (const w of worlds) {
    for (const [i, seed] of seeds.entries()) {
      const t0 = starts[i % starts.length]!;
      const path = dataPath("career>jobs", seed, ctxOf(w), t0);
      assert.equal(path.kind, "data");
      assert.equal(path.home, "career");
      assert.equal(path.homePad, 1);
      assert.equal(path.dest, "jobs");
      assert.equal(path.destPad, 1);
      assert.deepEqual(padEnds(path.kind), { start: true, end: true });
      const p = new THREE.Vector3();
      const a = padInto("career", 1, path.t0, w.speed, w.growth("career"), new THREE.Vector3());
      const end = padInto(
        "jobs",
        1,
        path.t0 + path.seconds,
        w.speed,
        w.growth("jobs"),
        new THREE.Vector3(),
      );
      assert.ok(pointAt(path, 0, p).distanceTo(a) < 1e-6, "starts on Flight School's bay");
      assert.ok(
        pointAt(path, 1, p).distanceTo(end) < 1e-6,
        "lands on the Opportunity Office's bay at u = 1",
      );
    }
  }
});

test("career>jobs keeps every clearance rule: rocks, station, cameras, pads, desks", () => {
  for (const w of worlds) {
    for (const [i, seed] of seeds.entries()) {
      const c = ctxOf(w);
      const path = dataPath("career>jobs", seed, c, starts[i % starts.length]!);
      const m = measure(path, c);
      assert.equal(m.violation, 0, `seed ${seed}: violation ${m.violation}`);
      assert.equal(padHits(path, c), 0, `seed ${seed}: pad hits`);
      assert.equal(m.hides, 0, `seed ${seed}: hides a desk`);
    }
  }
});

test("jobs>finance runs from the Opportunity Office's visitor bay to the Vault's dock port, ending at VAULT_DOCK", () => {
  for (const w of worlds) {
    for (const [i, seed] of seeds.entries()) {
      const t0 = starts[i % starts.length]!;
      const path = dataPath("jobs>finance", seed, ctxOf(w), t0);
      assert.equal(path.kind, "data");
      assert.equal(path.home, "jobs");
      assert.equal(path.homePad, 1);
      assert.equal(path.dest, undefined, "the far end is a point, not a bay");
      assert.deepEqual(padEndsOf(path), { start: true, end: false });
      const p = new THREE.Vector3();
      const a = padInto("jobs", 1, path.t0, w.speed, w.growth("jobs"), new THREE.Vector3());
      assert.ok(pointAt(path, 0, p).distanceTo(a) < 1e-6, "starts on the Opportunity Office's bay");
      assert.ok(pointAt(path, 1, p).distanceTo(VAULT_DOCK) < 1e-6, "ends at VAULT_DOCK at u = 1");
      const h = headingAt(path, 1, new THREE.Vector3());
      assert.ok(h.dot(VAULT_PORT.axis) > 0.9999, `seed ${seed}: arrives along the port's axis`);
    }
  }
});

test("jobs>finance keeps every clearance rule: rocks, station, cameras, pads, desks", () => {
  for (const w of worlds) {
    for (const [i, seed] of seeds.entries()) {
      const c = ctxOf(w);
      const path = dataPath("jobs>finance", seed, c, starts[i % starts.length]!);
      const m = measure(path, c);
      assert.equal(m.violation, 0, `seed ${seed}: violation ${m.violation}`);
      assert.equal(padHits(path, c), 0, `seed ${seed}: pad hits`);
      assert.equal(m.hides, 0, `seed ${seed}: hides a desk`);
    }
  }
});

test("VAULT_DOCK is on the Vault's side of the station and outside every keep-out box", () => {
  assert.ok(VAULT_DOCK.x > 6.5 && VAULT_DOCK.x < 15, "over the Vault module, not Mission Control");
  const half = 1.7;
  const box = new THREE.Box3(
    new THREE.Vector3(VAULT_DOCK.x - half, VAULT_DOCK.y - half, VAULT_DOCK.z - half),
    new THREE.Vector3(VAULT_DOCK.x + half, VAULT_DOCK.y + half, VAULT_DOCK.z + half),
  );
  assert.equal(intrudes(box), null);
  assert.equal(
    intrudes(new THREE.Box3().setFromCenterAndSize(VAULT_DOCK, new THREE.Vector3())),
    null,
  );
});

test("an unknown route is refused, not drawn wrong", () => {
  assert.throws(() => dataPath("nowhere>nowhere" as never, 1, ctxOf(worlds[1]!)));
});

test("the hover text on its way to the Vault uses the display name", () => {
  const names = { finance: "The Vault" } as unknown as Record<BuildingId, string>;
  assert.equal(hoverText({ kind: "building", id: "finance", home: false }, names), "To The Vault");
});

test("the hover text on its way to the Opportunity Office", () => {
  const names = { jobs: "Opportunity Office" } as unknown as Record<BuildingId, string>;
  assert.equal(
    hoverText({ kind: "building", id: "jobs", home: false }, names),
    "To Opportunity Office",
  );
});

test("the way out leaves the Opportunity Office's bay and ends far out, with clearances kept", () => {
  for (const w of worlds) {
    for (const [i, seed] of seeds.entries()) {
      const c = ctxOf(w);
      const path = dataOutPath("jobs", seed, starts[i % starts.length]!, c);
      assert.equal(path.kind, "outbound");
      assert.equal(path.home, "jobs");
      assert.equal(path.homePad, 1);
      assert.deepEqual(padEnds(path.kind), { start: true, end: false });
      const m = measure(path, c);
      assert.equal(m.violation, 0, `seed ${seed}: violation ${m.violation}`);
      assert.equal(padHits(path, c), 0, `seed ${seed}: pad hits`);
      assert.ok(pointAt(path, 1, new THREE.Vector3()).length() > 30, "ends far out");
    }
  }
  assert.equal(hoverText({ kind: "outbound" }, {} as Record<BuildingId, string>), "Outbound");
});

test("the data rocket's look values live in LOOK.traffic", () => {
  const T = LOOK.traffic;
  assert.equal(typeof T.dataHaloOpacity.day, "number");
  assert.equal(typeof T.dataHaloOpacity.night, "number");
  for (const k of ["dataPulseHz", "dataPulseDepth", "dataHaloScale", "dataTrailMix"] as const)
    assert.equal(typeof T[k], "number", k);
});

test("the leaving rocket is found by its bay, or while it has only just come down; never a second one", () => {
  const mk = (over: Record<string, unknown> = {}) => ({
    on: true,
    resting: true,
    stays: true,
    style: { glow: true },
    rest: { id: "jobs" as string | null },
    end: { id: "jobs" as string | null },
    ...over,
  });
  const parked = mk({});
  const other = mk({ rest: { id: "gym" } });
  const plain = mk({ style: { glow: false } });
  assert.equal(findLeaver([other, plain, parked], "jobs"), parked);
  // Not resting yet (came down this very frame): still the same mesh.
  const landing = mk({ resting: false, rest: { id: null } });
  assert.equal(findLeaver([other, landing], "jobs"), landing);
  // None at all: null, so the caller makes a new one and no stale mesh is left parked.
  assert.equal(findLeaver([other, plain, mk({ on: false })], "jobs"), null);
});

test("a flight that docks keeps clear of its start bay's surface features, as a two-ended one does", () => {
  // The Vault flight has no destination asteroid, so the feature check must run for it on `docks` alone.
  const w = worlds[1]!;
  const c = ctxOf(w);
  const path = dataPath("jobs>finance", 1, c, 0);
  assert.equal(path.docks, true);
  assert.equal(path.dest, undefined);
  assert.equal(measure(path, c).violation, 0);
  const f = featureColumns("jobs")[0]!;
  const inside = deckWorldInto(
    "jobs",
    { x: f.x, y: (f.y0 + f.y1) / 2, z: f.z },
    path.t0,
    c.speed,
    new THREE.Vector3(),
  );
  const through = { ...path, from: () => inside };
  assert.ok(
    measure(through, c).violation > 0,
    "a start inside a bay feature must count against the path",
  );
});
