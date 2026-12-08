// Tests for the robots' job paths, against the real rock, the real surface layout, the desk,
// the desk-view camera line, the hologram and worksite of an unbuilt asteroid, and the real
// level-up pieces at every tier. Run: npm test.
//
// Frames: paths are in deck coordinates, which grow with the rock. The deck plate, desk, chair,
// sign and desk camera keep their size, so at growth scale k a path point p stands where the
// fixed deck has p * k; the level-up pieces come back from the scene divided by k (pieceTriangles).
import assert from "node:assert/strict";
import { test } from "node:test";
import * as THREE from "three";

import { BUILT } from "../src/belt/built.ts";
import { DECK_R } from "../src/belt/growth/deck.ts";
import { createLandmark } from "../src/belt/landmarks.ts";
import { LOOK } from "../src/belt/look.ts";
import { detour, JOBS, jobPath, walkTop, type JobPath } from "../src/belt/robotJobs.ts";
import { featureLayout, type AsteroidId, type FeatureSpot } from "../src/belt/surfaceLayout.ts";
import { BAY_SIZE, hangarSeat } from "../src/belt/traffic/launchPads.ts";
import { padRock } from "../src/belt/traffic/padPoints.ts";
import { CURVED_DESK } from "../src/interior/deskLayout.ts";
import {
  DESK_SPOT,
  PROJECTOR_LENS,
  SIGN_AT,
  SIGN_SCALE,
  WORK_AT,
  WORK_SCALE,
  deckToWork,
  workToDeck,
} from "../src/interior/workspace.ts";
import { groundOf, make, stubKit } from "./growthStub.ts";
import { gap, trianglesOf, type Tri } from "./pieceTriangles.ts";

const R = LOOK.robotJobs.bodyRadius;
const EPS = 1e-6;
const radians = (d: number) => (d * Math.PI) / 180;
const centreOf = (s: FeatureSpot) => ({
  x: s.radialOffset * Math.cos(radians(s.angleDeg)),
  z: s.radialOffset * Math.sin(radians(s.angleDeg)),
});

/** Every job of every asteroid that has jobs, with its path on the real rock. */
type Run = { id: AsteroidId; job: number; path: JobPath };
const RUNS: Run[] = (Object.keys(JOBS) as AsteroidId[]).flatMap((id) =>
  JOBS[id]!.map((_, job) => ({
    id,
    job,
    path: jobPath(id, job, groundOf(id)),
  })),
);
const name = (r: Run) => `${r.id} job ${r.job}`;

/**
 * A built asteroid's own level-up pieces and landmark at every tier, and the growth scales its
 * deck sees: those, and rest size. An unbuilt one has none (its hologram, worksite and sign are
 * checked below) and stays at rest size.
 */
const TIERS = Array.from({ length: 11 }, (_, t) => t);
const grown = new Map<AsteroidId, { tier: number; k: number; tris: Tri[] }[]>();
function builtOf(id: AsteroidId) {
  let tiers = grown.get(id);
  if (!tiers) {
    tiers = (BUILT.has(id) ? TIERS : []).map((tier) => {
      const a = make(id);
      a.growth.setTier(tier);
      a.growth.update(0);
      a.world.updateMatrixWorld(true);
      const k = a.body.scale.x;
      return { tier, k, tris: trianglesOf([...a.growth.pieces.children, a.growth.landmark()], k) };
    });
    grown.set(id, tiers);
  }
  return tiers;
}
const scalesOf = (id: AsteroidId) => [1, ...builtOf(id).map((b) => b.k)];

test("the Opportunity Office has its two jobs, at the dish and the dome", () => {
  const { features } = featureLayout("jobs");
  const kinds = JOBS.jobs!.map((job) => job.map((s) => features[s.feature]!.kind));
  assert.deepEqual(kinds, [["scanDish"], ["observatoryDome"]]);
  assert.throws(() => jobPath("mail", 2, groundOf("mail")));
  assert.throws(() => jobPath("jobs", 2, groundOf("jobs")));
});

test("every asteroid has two jobs", () => {
  const ids: AsteroidId[] = [
    "jobs",
    "mail",
    "gym",
    "projects",
    "relationships",
    "career",
    "library",
  ];
  for (const id of ids) assert.equal(JOBS[id]?.length, 2, id);
});

test("job paths start and end at the chair", () => {
  for (const r of RUNS) {
    const { points, stops } = r.path;
    for (const p of [points[0]!, points[points.length - 1]!]) {
      assert.ok(Math.hypot(p.x - WORK_AT.x, p.z - WORK_AT.z) < EPS, name(r));
    }
    assert.equal(stops.length, JOBS[r.id]![r.job]!.length, name(r));
    stops.forEach((s, i) => {
      assert.ok(s.at > 0 && s.at < 1, `${name(r)} stop ${i} at ${s.at}`);
      if (i > 0) assert.ok(s.at > stops[i - 1]!.at, name(r));
    });
  }
});

/** The desk top: a ring sector, in work units. Its side monitors stand on it, inside it. */
function deskGap(q: THREE.Vector3): number {
  const { innerR, depth, sweepDeg, centreZ } = CURVED_DESK;
  const outer = innerR + depth;
  const half = radians(sweepDeg / 2);
  const [x, z] = [q.x, q.z - centreZ];
  const rho = Math.hypot(x, z);
  const turn = Math.atan2(x, z);
  if (Math.abs(turn) <= half && rho >= innerR && rho <= outer) return 0;
  const toSegment = (a: THREE.Vector2, b: THREE.Vector2) => {
    const ab = b.clone().sub(a);
    const t = THREE.MathUtils.clamp(new THREE.Vector2(x, z).sub(a).dot(ab) / ab.lengthSq(), 0, 1);
    return a.clone().addScaledVector(ab, t).distanceTo(new THREE.Vector2(x, z));
  };
  const edge = (s: number, r: number) =>
    new THREE.Vector2(r * Math.sin(s * half), r * Math.cos(s * half));
  const arcs = Math.abs(turn) <= half ? [Math.abs(rho - innerR), Math.abs(rho - outer)] : [];
  return Math.min(
    ...arcs,
    toSegment(edge(1, innerR), edge(1, outer)),
    toSegment(edge(-1, innerR), edge(-1, outer)),
    ...[innerR, outer].flatMap((r) =>
      [edge(1, r), edge(-1, r)].map((e) => e.distanceTo(new THREE.Vector2(x, z))),
    ),
  );
}

test("job paths never enter a feature, the pad, the visitor bay or the desk", () => {
  for (const r of RUNS) {
    const layout = featureLayout(r.id);
    // A stop that glides over its feature (a runway, the hoops) may cross that feature only.
    const over = new Set(
      JOBS[r.id]![r.job]!.filter((st) => st.over).map((st) => layout.features[st.feature]),
    );
    const spots = [...layout.features, layout.pad]
      .filter((s) => !over.has(s))
      .map((s) => ({ s, c: centreOf(s) }));
    // The bay (if it has one; the Post Office doesn't) at its real seat on the flank, as the traffic builds it.
    const bay = layout.bay;
    const seat = new THREE.Vector3();
    if (bay)
      hangarSeat(groundOf(r.id), radians(bay.angleDeg), seat, new THREE.Quaternion(), BAY_SIZE);
    const at = new THREE.Vector3();
    for (const p of r.path.points) {
      for (const { s, c } of spots) {
        const d = Math.hypot(p.x - c.x, p.z - c.z);
        assert.ok(d >= s.size + R - EPS, `${name(r)} ${s.kind} ${d.toFixed(2)}`);
      }
      if (bay) {
        const d = Math.hypot(p.x - seat.x, p.z - seat.z);
        assert.ok(d >= bay.size + R, `${name(r)} bay ${d.toFixed(2)}`);
      }
      for (const k of scalesOf(r.id)) {
        const g = deskGap(deckToWork(at.copy(p).multiplyScalar(k)));
        assert.ok(
          g * WORK_SCALE >= R,
          `${name(r)} desk at scale ${k}: ${(g * WORK_SCALE).toFixed(2)}`,
        );
      }
    }
  }
});

test("job paths stay above the rock and below hover + 0.3", () => {
  const { hover } = LOOK.robotJobs;
  for (const r of RUNS) {
    const ground = groundOf(r.id);
    for (const p of r.path.points) {
      const top = ground.top(p.x, p.z);
      assert.ok(p.y - R >= top, `${name(r)} into the rock at ${p.x.toFixed(2)}, ${p.z.toFixed(2)}`);
      // Over the deck plate (it keeps its size, so it reaches farthest at rest size).
      if (Math.hypot(p.x, p.z) <= DECK_R) assert.ok(p.y - R >= 0, `${name(r)} into the deck`);
      const floor = walkTop(ground, p.x, p.z);
      assert.ok(p.y >= floor + hover - EPS, `${name(r)} low`);
      assert.ok(
        p.y <= floor + hover + 0.3 + EPS,
        `${name(r)} high at ${p.x.toFixed(2)}, ${p.z.toFixed(2)}`,
      );
    }
  }
});

/** Distance from a point to a segment, in 3D. */
function toSegment(p: THREE.Vector3, a: THREE.Vector3, b: THREE.Vector3): number {
  return new THREE.Line3(a, b).closestPointToPoint(p, true, new THREE.Vector3()).distanceTo(p);
}

test("job paths stay out of the desk-view camera line", () => {
  const at = new THREE.Vector3();
  for (const r of RUNS) {
    for (const k of scalesOf(r.id)) {
      for (const p of r.path.points) {
        const d = toSegment(at.copy(p).multiplyScalar(k), DESK_SPOT.camera, DESK_SPOT.screen) - R;
        assert.ok(d >= 0.4, `${name(r)} at scale ${k}: ${d.toFixed(2)}`);
      }
    }
  }
});

/** The robot's sphere against solid triangles: horizontal gap at the heights it fills. */
function clears(tris: Tri[], p: THREE.Vector3): string | null {
  for (const tri of tris) {
    const t = tri.t;
    if (Math.min(t.a.x, t.b.x, t.c.x) > p.x + R || Math.max(t.a.x, t.b.x, t.c.x) < p.x - R)
      continue;
    if (Math.min(t.a.z, t.b.z, t.c.z) > p.z + R || Math.max(t.a.z, t.b.z, t.c.z) < p.z - R)
      continue;
    const g = gap(tri, p.x, p.z, p.y - R, p.y + R);
    if (g < R) return `${g.toFixed(2)} at ${p.x.toFixed(2)}, ${p.y.toFixed(2)}, ${p.z.toFixed(2)}`;
  }
  return null;
}

test("job paths clear level-up pieces at every tier", () => {
  for (const r of RUNS) {
    for (const { tier, tris } of builtOf(r.id)) {
      for (const p of r.path.points) {
        const hit = clears(tris, p);
        assert.equal(hit, null, `${name(r)} tier ${tier}: ${hit}`);
      }
    }
  }
});

test("job paths clear an unbuilt asteroid's hologram, beam, worksite and sign", () => {
  // The worksite (rig and scaffold) as surfaceLayout.test models it: a 1.25 circle where
  // asteroids.ts places it (construction.ts needs a canvas, so it isn't built here).
  const spot = new THREE.Vector2(-1.3, -2.4).setLength(DECK_R - 0.27);
  // The beam: a cone from the projector lens (0.02 across) up to the hologram (0.8 across).
  const lens = workToDeck(PROJECTOR_LENS);
  const top = new THREE.Vector3(0, LOOK.hologramHeight, 0);
  const beam = new THREE.Line3(lens, top);
  // The sign: its board (2.6 wide, construction.ts) turns to face the camera, so its reach is a circle.
  const signReach = 1.3 * SIGN_SCALE;
  const near = new THREE.Vector3();
  const { kit } = stubKit();
  for (const r of RUNS) {
    // The asteroid's own landmark, projected LOOK.hologramHeight above the deck.
    const hologram = createLandmark(r.id, "#ffffff", kit).group;
    hologram.position.y = LOOK.hologramHeight;
    hologram.updateMatrixWorld(true);
    const tris = trianglesOf([hologram], 1);
    for (const p of r.path.points) {
      assert.equal(clears(tris, p), null, `${name(r)} hologram`);
      assert.ok(Math.hypot(p.x - spot.x, p.z - spot.y) >= 1.25 + R, `${name(r)} worksite`);
      const t = beam.closestPointToPointParameter(p, true);
      beam.at(t, near);
      assert.ok(near.distanceTo(p) - (0.02 + 0.78 * t) >= R, `${name(r)} beam`);
      assert.ok(Math.hypot(p.x - SIGN_AT.x, p.z - SIGN_AT.z) >= signReach + R, `${name(r)} sign`);
    }
  }
});

/** The widest rocket's radius, and how far a lift-off or landing runs straight along the pad's axis (generous). */
const ROCKET_R = Math.max(...Object.values(LOOK.traffic.paths.rocketRadius));
const LANE = 12;

test("job paths clear every pad's and bay's parked rocket and its take-off and landing lane", () => {
  // Rockets stand on the seat the traffic uses and lift off (and settle) along its axis, so the
  // lane is a cylinder from the rest point up that axis, as wide as the widest rocket.
  for (const r of RUNS) {
    for (const [which, pad] of padRock(r.id).pads.entries()) {
      const lane = new THREE.Line3(pad.pos, pad.pos.clone().addScaledVector(pad.normal, LANE));
      for (const p of r.path.points) {
        const d = toSegment(p, lane.start, lane.end);
        assert.ok(d >= ROCKET_R + R, `${name(r)} pad ${which}: ${d.toFixed(2)}`);
      }
    }
  }
});

/** The point a fraction of the way along the path, by length. */
function pointAt(points: THREE.Vector3[], at: number): THREE.Vector3 {
  const run = [0];
  for (let i = 1; i < points.length; i++)
    run.push(run[i - 1]! + points[i]!.distanceTo(points[i - 1]!));
  const want = at * run[run.length - 1]!;
  const i = Math.max(
    1,
    run.findIndex((v) => v >= want),
  );
  const f = (want - run[i - 1]!) / (run[i]! - run[i - 1]! || 1);
  return points[i - 1]!.clone().lerp(points[i]!, f);
}

test("every stop faces its feature (or on past one it glided over), standing off its edge", () => {
  const { standOff } = LOOK.robotJobs;
  for (const r of RUNS) {
    const { features } = featureLayout(r.id);
    r.path.stops.forEach((stop, i) => {
      const s = features[JOBS[r.id]![r.job]![i]!.feature]!;
      const onward = JOBS[r.id]![r.job]![i]!.over; // faces on past a feature it glided over
      const c = centreOf(s);
      const p = pointAt(r.path.points, stop.at);
      const d = Math.hypot(c.x - p.x, c.z - p.z);
      assert.ok(
        Math.abs(d - (s.size + standOff)) < 0.01,
        `${name(r)} stands ${d.toFixed(3)} from ${s.kind}`,
      );
      const bearing = onward ? Math.atan2(p.x - c.x, p.z - c.z) : Math.atan2(c.x - p.x, c.z - p.z); // a +z-front model turned by yaw
      const off = Math.atan2(Math.sin(stop.facing - bearing), Math.cos(stop.facing - bearing));
      assert.ok(Math.abs(off) <= 0.2, `${name(r)} faces ${off.toFixed(2)} off ${s.kind}`);
    });
  }
});

test("job paths move smoothly: no gaps between samples and no height jumps", () => {
  for (const r of RUNS) {
    const { points } = r.path;
    for (let i = 1; i < points.length; i++) {
      assert.ok(points[i]!.distanceTo(points[i - 1]!) < 0.1, `${name(r)} gap at ${i}`);
      assert.ok(Math.abs(points[i]!.y - points[i - 1]!.y) < 0.05, `${name(r)} height jump at ${i}`);
    }
  }
});

test("detour routes a line round a circle in its way, at the circle's tangent", () => {
  const line = [new THREE.Vector2(-3, 0.1), new THREE.Vector2(3, 0.1)];
  const out = detour(line, [{ x: 0, z: 0, r: 1 }]);
  assert.ok(out.length > 2);
  for (let i = 0; i < out.length - 1; i++) {
    const seg = new THREE.Line3(
      new THREE.Vector3(out[i]!.x, 0, out[i]!.y),
      new THREE.Vector3(out[i + 1]!.x, 0, out[i + 1]!.y),
    );
    const d = seg.closestPointToPoint(new THREE.Vector3(), true, new THREE.Vector3()).length();
    assert.ok(d >= 1, `segment ${i} passes ${d.toFixed(2)} from the centre`);
  }
  // It goes round on the side the line was passing.
  assert.ok(out.slice(1, -1).every((p) => p.y > 0));
  // A line already clear is left as it is.
  assert.deepEqual(detour(line, [{ x: 0, z: 5, r: 1 }]), line);
  // A line that ends inside a circle can't go round it, so it is left as it is too.
  const into = [new THREE.Vector2(-3, 0), new THREE.Vector2(0, 0.2)];
  assert.deepEqual(detour(into, [{ x: 0, z: 0, r: 1 }]), into);
});
