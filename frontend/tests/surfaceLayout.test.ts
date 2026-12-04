// Tests for where each asteroid's surface features and landing pads stand, against the
// real built rock, the desk view, the landmark, the worksite and the highest growth tier.
// Run: npm test.
import assert from "node:assert/strict";
import { test } from "node:test";
import * as THREE from "three";

import { DECK_R, DECK_Y, ROCK_SCALE } from "../src/belt/growth/deck.ts";
import { rockGround } from "../src/belt/growth/ground.ts";
import { createLandmark } from "../src/belt/landmarks.ts";
import { asteroidApproach, type Pose } from "../src/belt/flightPath.ts";
import { LOOK } from "../src/belt/look.ts";
import { ASTEROIDS } from "../src/belt/space/orbit.ts";
import { rockGeometry } from "../src/belt/space/rock.ts";
import { featureLayout, SIDE_Y, type FeatureSpot } from "../src/belt/surfaceLayout.ts";
import { DESK_SPOT } from "../src/interior/workspace.ts";
import {
  DESK_ASPECTS,
  DESK_RECTS,
  cylinderRect,
  near,
  rectOf,
  viewPlace,
} from "../src/belt/traffic/deskView.ts";
import { BAY_SIZE, hangarSeat, padFootprint, padGeometry } from "../src/belt/traffic/launchPads.ts";
import { ROCKET_STYLES } from "../src/belt/traffic/rocketStyles.ts";
import { solidOf } from "./collide.ts";
import { make, shown, stubKit } from "./growthStub.ts";

type Id = (typeof ASTEROIDS)[number]["id"];
const IDS = ASTEROIDS.map((a) => a.id);
const GROWN: Id[] = ["jobs", "career"];

const all = (id: Id): FeatureSpot[] => {
  const { features, pad } = featureLayout(id);
  return [...features, pad];
};
const radians = (d: number) => (d * Math.PI) / 180;
const at = (s: FeatureSpot) => ({
  x: s.radialOffset * Math.cos(radians(s.angleDeg)),
  z: s.radialOffset * Math.sin(radians(s.angleDeg)),
});

/** The real rock of each asteroid, built as asteroids.ts builds it (seed and tint by ring order). */
const grounds = new Map<Id, ReturnType<typeof rockGround>>();
function groundOf(id: Id) {
  let g = grounds.get(id);
  if (!g) {
    const i = ASTEROIDS.findIndex((a) => a.id === id);
    g = rockGround(rockGeometry(i * 3.7 + 1.3, ASTEROIDS[i]!.tint), ROCK_SCALE, DECK_Y);
    grounds.set(id, g);
  }
  return g;
}

/** A spot's height: on the rock for top spots, SIDE_Y for the flank. */
const heightOf = (id: Id, s: FeatureSpot) => {
  const p = at(s);
  return s.onSide ? SIDE_Y : groundOf(id).top(p.x, p.z);
};

test("featureLayout is deterministic and covers all seven asteroids", () => {
  assert.equal(IDS.length, 7);
  for (const id of IDS) {
    assert.deepEqual(featureLayout(id), featureLayout(id));
    assert.ok(featureLayout(id).features.length >= 2, id);
    assert.ok(featureLayout(id).pad, id);
  }
  assert.throws(() => featureLayout("planner"));
});

test("no number in any layout is NaN or infinite, and sizes are positive", () => {
  for (const id of IDS) {
    for (const s of all(id)) {
      for (const v of [s.angleDeg, s.radialOffset, s.yaw, s.size, s.height])
        assert.ok(Number.isFinite(v));
      assert.ok(s.size > 0 && s.height > 0 && s.kind.length > 0, `${id} ${s.kind}`);
    }
  }
});

test("every feature and pad is outside the deck circle plus a margin of 0.5", () => {
  for (const id of IDS) {
    for (const s of all(id)) {
      assert.ok(s.radialOffset - s.size >= DECK_R + 0.5, `${id} ${s.kind} at ${s.radialOffset}`);
    }
  }
});

test("top spots sit on the rock's rounded surface, side spots on its flank", () => {
  for (const id of IDS) {
    const g = groundOf(id);
    for (const s of all(id)) {
      const p = at(s);
      const az = radians(s.angleDeg);
      if (s.onSide) {
        // On the flank: centre within 0.35 of the rock's reach at SIDE_Y, and that height is
        // well below the shoulder (at least 1.0 under the rock's top at the same azimuth).
        // (A launch hangar picks its own level on the flank: its mouth is at radialOffset there.)
        const shoulder = g.top(4.5 * Math.cos(az), 4.5 * Math.sin(az));
        if (s.kind === "pad") {
          const pos = new THREE.Vector3();
          hangarSeat(g, az, pos, new THREE.Quaternion());
          assert.ok(
            Math.abs(Math.hypot(pos.x, pos.z) - s.radialOffset) <= 0.35,
            `${id} ${s.kind} mouth at ${Math.hypot(pos.x, pos.z).toFixed(2)}`,
          );
          assert.ok(pos.y <= shoulder - 1.0, `${id} ${s.kind} shoulder ${shoulder}`);
          continue;
        }
        const reach = g.radius(az, SIDE_Y);
        assert.ok(Math.abs(s.radialOffset - reach) <= 0.35, `${id} ${s.kind} reach ${reach}`);
        assert.ok(SIDE_Y <= shoulder - 1.0, `${id} ${s.kind} shoulder ${shoulder}`);
      } else {
        // Rock under the whole footprint, and no cliff or drop under it (flat within 0.6).
        const tops = [[0, 0]]
          .concat([0, 1, 2, 3, 4, 5, 6, 7].map((k) => [Math.cos(k * 0.7854), Math.sin(k * 0.7854)]))
          .map(([c, n]) => g.top(p.x + c! * s.size, p.z + n! * s.size));
        assert.ok(Math.min(...tops) > -1.3, `${id} ${s.kind} min top ${Math.min(...tops)}`);
        assert.ok(Math.max(...tops) - Math.min(...tops) < 0.6, `${id} ${s.kind} uneven`);
      }
    }
  }
});

test("no feature is in the robot's desk view cone (the launch pads are the exception, below)", () => {
  // The desk camera looks from DESK_SPOT.camera at the screen. Its vertical field of view is
  // 55 degrees, so a 16:9 window sees 42.8 degrees either side and a 21:9 one 50.5; the cone is
  // 55 degrees either side plus the angle the footprint itself fills. Checked at the rest size and at
  // the biggest growth size (the desk keeps its size while the rock and features grow).
  const cam = DESK_SPOT.camera;
  const look = Math.atan2(DESK_SPOT.screen.z - cam.z, DESK_SPOT.screen.x - cam.x);
  for (const id of IDS) {
    for (const k of [1, LOOK.growth.maxAsteroidScale]) {
      for (const s of featureLayout(id).features) {
        const p = at(s);
        const [dx, dz] = [p.x * k - cam.x, p.z * k - cam.z];
        const d = Math.hypot(dx, dz);
        const turn = Math.atan2(dz, dx) - look;
        const off = Math.abs(Math.atan2(Math.sin(turn), Math.cos(turn)));
        assert.ok(off > radians(55) + Math.asin(Math.min(1, (s.size * k) / d)), `${id} ${s.kind}`);
      }
    }
  }
});

/**
 * Worksite: centre and radius (deck units) covering createWorksite's parts (rig at -0.9, 0.4; scaffold 1.5 by 1.3 at 0.8, -0.3) at scale 0.7.
 * Placed as asteroids.ts places it: the bearing of (-1.3, -2.4), 0.27 inside the deck's edge; the farthest corner is 1.23 from the centre.
 */
const WORKSITE_AT = new THREE.Vector2(-1.3, -2.4).setLength(DECK_R - 0.27);
const WORKSITE = { x: WORKSITE_AT.x, z: WORKSITE_AT.y, r: 1.25 };

/** The landmark's horizontal footprint: triangles of its parts that reach down near the ground. */
type Tri = { t: THREE.Triangle; lo: number; hi: number };
const flat = new THREE.Triangle();
const probe = new THREE.Vector3();
const nearest = new THREE.Vector3();
/** Horizontal distance from (x, z) to a triangle (flattened), when its height range touches [y0, y1]. */
function gap(tri: Tri, x: number, z: number, y0: number, y1: number): number {
  if (tri.hi < y0 || tri.lo > y1) return Infinity;
  flat.a.set(tri.t.a.x, 0, tri.t.a.z);
  flat.b.set(tri.t.b.x, 0, tri.t.b.z);
  flat.c.set(tri.t.c.x, 0, tri.t.c.z);
  probe.set(x, 0, z);
  flat.closestPointToPoint(probe, nearest);
  return nearest.distanceTo(probe);
}

/** Solid triangles of what is shown under `roots`, in deck coordinates (undoing the growth scale). */
function trianglesOf(roots: THREE.Object3D[], scale: number): Tri[] {
  const out: Tri[] = [];
  for (const root of roots) {
    root.traverse((o) => {
      const mesh = o as THREE.Mesh;
      if (!mesh.isMesh || !shown(mesh)) return;
      if ((mesh.material as THREE.Material).blending === THREE.AdditiveBlending) return; // light
      for (const { t } of solidOf(mesh).triangles) {
        const q = new THREE.Triangle(
          t.a.clone().divideScalar(scale),
          t.b.clone().divideScalar(scale),
          t.c.clone().divideScalar(scale),
        );
        out.push({ t: q, lo: Math.min(q.a.y, q.b.y, q.c.y), hi: Math.max(q.a.y, q.b.y, q.c.y) });
      }
    });
  }
  return out;
}

/** The landmark's parts at every tier (it changes stage), and every growth piece at the top tier. */
function growthOf(id: Id) {
  const landmark: Tri[] = [];
  for (let tier = 0; tier <= 10; tier++) {
    const a = make(id as "jobs" | "career");
    a.growth.setTier(tier);
    a.growth.update(0);
    a.world.updateMatrixWorld(true);
    landmark.push(...trianglesOf([a.growth.landmark()], a.body.scale.x));
  }
  const top = make(id as "jobs" | "career");
  top.growth.setTier(10);
  top.growth.update(0);
  top.world.updateMatrixWorld(true);
  const pieces = trianglesOf([...top.growth.pieces.children], top.body.scale.x);
  return { landmark, pieces };
}

test("none is within 1.0 of the landmark's footprint or the construction worksite", () => {
  const { kit } = stubKit();
  for (const id of IDS) {
    // Built asteroids: the real landmark at every stage. The rest: the hologram over the centre.
    // The hologram is drawn LOOK.hologramHeight above the deck, so it is tested there, and its
    // 1.0 clearance counts at any height (it floats over whatever stands below it).
    const hologram = createLandmark(id as never, "#ffffff", kit).group;
    hologram.position.y = LOOK.hologramHeight;
    hologram.updateMatrixWorld(true);
    const built = GROWN.includes(id);
    const tris = built ? growthOf(id).landmark : trianglesOf([hologram], 1);
    for (const s of all(id)) {
      const p = at(s);
      const y = heightOf(id, s);
      // Whatever stands from just under the ground up to a head's height above it.
      for (const tri of tris) {
        const [lo, hi] = built ? [y - 0.3, y + s.height] : [-Infinity, Infinity];
        assert.ok(gap(tri, p.x, p.z, lo, hi) >= s.size + 1.0, `${id} ${s.kind} landmark`);
      }
      const apart = Math.hypot(p.x - WORKSITE.x, p.z - WORKSITE.z);
      assert.ok(apart >= WORKSITE.r + 1.0 + s.size, `${id} ${s.kind} worksite`);
    }
  }
});

/** Belt camera spots all round an asteroid, in deck coordinates (as in growthClearance). */
function beltSpots(): Pose[] {
  const out: Pose[] = [];
  for (const elevation of [5, 20, 35, 60]) {
    for (let degrees = 0; degrees < 360; degrees += 15) {
      const [e, a] = [radians(elevation), radians(degrees)];
      out.push({
        position: new THREE.Vector3(
          45 * Math.cos(e) * Math.cos(a),
          45 * Math.sin(e) - DECK_Y,
          45 * Math.cos(e) * Math.sin(a),
        ),
        target: new THREE.Vector3(0, -DECK_Y, 38),
      });
    }
  }
  return out;
}

/** How near the flight to the desk comes to each feature's capped shape, at one growth scale. */
function closestApproach(id: Id, k: number): { spot: string; gap: number } {
  const goal: Pose = { position: DESK_SPOT.camera.clone(), target: DESK_SPOT.screen.clone() };
  // Each feature is a cylinder: its footprint, from a little under its base to its height cap.
  // (A side spot is modelled upright from SIDE_Y; the builder really tilts it along the flank normal.)
  const shapes = all(id).map((s) => {
    const p = at(s);
    const base = heightOf(id, s);
    return {
      s,
      x: p.x * k,
      z: p.z * k,
      r: s.size * k,
      lo: (base - 0.3) * k,
      hi: (base + s.height) * k,
    };
  });
  let worst = { spot: "none", gap: Infinity };
  for (const from of beltSpots()) {
    const turn = {};
    for (let i = 0; i <= 100; i++) {
      // The swing round the asteroid is checked too, from half way to the desk.
      const at = asteroidApproach(from, goal, 0.5 + i / 200, turn).position;
      for (const c of shapes) {
        const across = Math.max(0, Math.hypot(at.x - c.x, at.z - c.z) - c.r);
        const up = Math.max(0, at.y - c.hi, c.lo - at.y);
        const d = Math.hypot(across, up);
        if (d < worst.gap) worst = { spot: `${id} ${c.s.kind}`, gap: d };
      }
    }
  }
  return worst;
}

test("the flight to the desk stays 0.5 clear of every feature, at its capped height", () => {
  for (const id of IDS) {
    for (const k of [1, LOOK.growth.maxAsteroidScale]) {
      const w = closestApproach(id, k);
      assert.ok(w.gap >= 0.5, `${w.spot} at scale ${k}: ${w.gap.toFixed(2)}`);
    }
  }
});

test("at the highest level-up tier none collides with any growth piece", () => {
  for (const id of GROWN) {
    const { pieces } = growthOf(id);
    for (const s of all(id)) {
      const p = at(s);
      const y = heightOf(id, s);
      // The feature fills a cylinder: its footprint, from a little under the ground to its height cap.
      for (const tri of pieces) {
        assert.ok(gap(tri, p.x, p.z, y - 0.3, y + s.height) >= s.size, `${id} ${s.kind}`);
      }
    }
  }
});

test("no two features on an asteroid overlap", () => {
  for (const id of IDS) {
    const spots = all(id);
    for (let i = 0; i < spots.length; i++) {
      for (let k = i + 1; k < spots.length; k++) {
        const [a, b] = [spots[i]!, spots[k]!];
        const [pa, pb] = [at(a), at(b)];
        const apart = Math.hypot(pa.x - pb.x, pa.z - pb.z);
        const dy = Math.abs(heightOf(id, a) - heightOf(id, b));
        // Spots on different levels (a top spot and a flank spot) can share a bearing.
        assert.ok(apart > a.size + b.size || dy > 1.0, `${id} ${a.kind} / ${b.kind}`);
      }
    }
  }
});

test("the Post Office has two launch hangars on its flank; every other pad is a platform on the rim", () => {
  const bays = all("mail").filter((s) => s.kind === "pad");
  assert.equal(bays.length, 2);
  assert.ok(bays.every((s) => s.onSide));
  for (const id of IDS) assert.equal(featureLayout(id).pad.onSide, false, id);
  for (const id of IDS) assert.equal(padGeometry(featureLayout(id).pad).kind, "platform", id);
  assert.equal(padGeometry(bays[0]!).kind, "hangar");
});

test("the seven layouts are pairwise different in kinds and in angles", () => {
  const kinds = (id: Id) =>
    all(id)
      .map((s) => s.kind)
      .sort()
      .join();
  const angles = (id: Id) =>
    all(id)
      .map((s) => Math.round(s.angleDeg))
      .sort((a, b) => a - b)
      .join();
  for (let i = 0; i < IDS.length; i++) {
    for (let k = i + 1; k < IDS.length; k++) {
      assert.notEqual(kinds(IDS[i]!), kinds(IDS[k]!), `${IDS[i]} / ${IDS[k]} kinds`);
      assert.notEqual(angles(IDS[i]!), angles(IDS[k]!), `${IDS[i]} / ${IDS[k]} angles`);
    }
  }
});

test("surface features are on by default", () => {
  assert.deepEqual(LOOK.asteroids.features, {
    enabled: true,
    lights: 1,
    motion: 1,
    glow: 1.9,
    lampSize: 1.5,
    fill: 1.3,
  });
});

// ---------------------------------------------------------------- the launch pads and the desk view

/** A pad's standing surface in deck coordinates (the rock under its spot plus its own height). */
const padTop = (id: Id) => {
  const pad = featureLayout(id).pad;
  const p = at(pad);
  return { p, y: groundOf(id).top(p.x, p.z) + padGeometry(pad).top };
};

test("a pad's footprint covers its deck and tower, and its height cap its tower", () => {
  for (const id of IDS) {
    const pad = featureLayout(id).pad;
    assert.ok(pad.size >= padFootprint(pad.kind) - 1e-6, `${id}: size ${pad.size}`);
    const g = padGeometry(pad);
    for (const t of g.towers) assert.ok(pad.height >= t.h + 0.2, `${id}: height ${pad.height}`);
  }
});

/** Where the whole rocket on its pad lands on the picture: its real outline (legs out) at seven stations, deck to nose. */
const rocketRect = (id: Id) => {
  const { p, y } = padTop(id);
  const profile = LOOK.traffic.paths.rocketProfile[id];
  const length = ROCKET_STYLES[id].length;
  const pts: { x: number; y: number; z: number }[] = [];
  profile.forEach((r, k) => {
    for (let q = 0; q < 16; q++) {
      const a = (q / 16) * Math.PI * 2;
      pts.push({
        x: p.x + Math.cos(a) * r,
        y: y + (k / (profile.length - 1)) * length,
        z: p.z + Math.sin(a) * r,
      });
    }
  });
  return rectOf(pts);
};

test("each asteroid's own launch pad is in the desk view, beyond the deck rim and below the deck top", () => {
  for (const id of IDS) {
    const pad = featureLayout(id).pad;
    const { p, y } = padTop(id);
    // Beyond the rim: outside the deck circle by the pad's own footprint plus a margin.
    assert.ok(Math.hypot(p.x, p.z) - pad.size >= DECK_R + 0.5, `${id}: not beyond the rim`);
    // Below the deck top (y = 0 in deck coordinates), the platform's deck and rim lights.
    assert.ok(y < -0.02, `${id}: the pad's top is ${y.toFixed(2)}, not below the deck top`);
    // The whole rocket standing on it (legs out, rest size) is inside the picture at every window shape.
    const rocket = rocketRect(id);
    for (const aspect of DESK_ASPECTS) {
      assert.ok(
        rocket.x0 >= -aspect / 2 &&
          rocket.x1 <= aspect / 2 &&
          rocket.y0 >= -0.5 &&
          rocket.y1 <= 0.5,
        `${id}: rocket rect x[${rocket.x0.toFixed(2)},${rocket.x1.toFixed(2)}] y[${rocket.y0.toFixed(2)},${rocket.y1.toFixed(2)}] leaves the picture at aspect ${aspect.toFixed(2)}`,
      );
    }
  }
});

test("each pad's standing surface is at least 0.1 below the deck top (lower, not just farther)", () => {
  for (const id of IDS) {
    const { y } = padTop(id);
    assert.ok(y <= -0.1, `${id}: pad top ${y.toFixed(2)}`);
  }
});

test("a launch pad never overlaps the robot, the desk or the main screen on the desk picture", () => {
  for (const id of IDS) {
    const pad = featureLayout(id).pad;
    const { p, y } = padTop(id);
    const g = padGeometry(pad);
    // Everything of the pad: down to its legs' feet, up to its tower's top.
    const rect = cylinderRect(p.x, p.z, pad.size, y - g.top - 0.4, y - g.top + pad.height);
    for (const [name, r] of Object.entries(DESK_RECTS)) {
      assert.equal(near(rect, r, 0.02), false, `${id} pad overlaps the ${name}`);
    }
    for (const [name, r] of Object.entries(DESK_RECTS)) {
      assert.equal(near(rocketRect(id), r, 0.02), false, `${id} rocket overlaps the ${name}`);
    }
    // And it stands behind the desk: further from the camera than the deck's centre.
    const cam = DESK_SPOT.camera;
    assert.ok(Math.hypot(p.x - cam.x, p.z - cam.z) > Math.hypot(cam.x, cam.z) + DECK_R * 0.5, id);
  }
});

// ---------------------------------------------------------------- the visitor bays

const BAYED = IDS.filter((id) => id !== "mail");
const BAY = LOOK.traffic.visitorBay;
/** The widest rocket that can stand in a bay: its reach, and the tallest one's length. */
const REACH = Math.max(...Object.values(LOOK.traffic.paths.rocketRadius));
const TALL = Math.max(...Object.values(ROCKET_STYLES).map((s) => s.length));
const bayOf = (id: Id): FeatureSpot => {
  const b = (featureLayout(id) as { bay?: FeatureSpot }).bay;
  assert.ok(b, `${id} has no visitor bay`);
  return b;
};
/** A bay's seat and where its parked rocket's tail rests, in deck coordinates. */
function seatOfBay(id: Id) {
  const spot = bayOf(id);
  const pos = new THREE.Vector3();
  const quat = new THREE.Quaternion();
  hangarSeat(groundOf(id), radians(spot.angleDeg), pos, quat, BAY_SIZE);
  const g = padGeometry(spot);
  const rest = new THREE.Vector3(...g.rest).applyQuaternion(quat).add(pos);
  return { spot, pos, quat, rest };
}

test("every asteroid but the Post Office has exactly one visitor bay on its flank; the Post Office has none beyond its two hangars", () => {
  for (const id of BAYED) {
    const b = bayOf(id);
    assert.equal(b.kind, "visitorBay", id);
    assert.equal(b.onSide, true, id);
    assert.ok(b.size >= padFootprint("visitorBay", true) - 1e-6, `${id} footprint`);
    assert.equal(padGeometry(b).kind, "hangar");
    assert.equal(
      featureLayout(id).features.filter((s) => s.kind === "visitorBay").length,
      0,
      "the bay is not one of the features",
    );
  }
  assert.equal((featureLayout("mail") as { bay?: FeatureSpot }).bay, undefined);
  assert.equal(featureLayout("mail").features.filter((s) => s.kind === "pad").length, 2);
});

test("a bay is smaller than the Post Office hangar", () => {
  const H = LOOK.traffic.hangar;
  assert.ok(BAY.size.deckR < H.deckR && BAY.size.mouthH < H.mouthH && BAY.size.depth < H.depth);
  const area = (s: { deckR: number; depth: number }) =>
    (Math.PI / 2) * s.deckR ** 2 + 2 * s.deckR * s.depth;
  assert.ok(area(BAY.size) < 0.8 * area(H));
});

test("a bay's mouth is on the flank, below the shoulder, behind the robot (190 to 350 degrees)", () => {
  for (const id of BAYED) {
    const { spot, pos } = seatOfBay(id);
    const g = groundOf(id);
    const az = radians(spot.angleDeg);
    const shoulder = g.top(4.5 * Math.cos(az), 4.5 * Math.sin(az));
    assert.ok(Math.abs(Math.hypot(pos.x, pos.z) - spot.radialOffset) <= 0.35, `${id} mouth radius`);
    assert.ok(pos.y <= shoulder - 1.0, `${id} shoulder`);
    assert.ok(spot.angleDeg >= 190 && spot.angleDeg <= 350, `${id} at ${spot.angleDeg}`);
  }
});

/** The bay's footprint with its hangar and its parked rocket, as cylinders in deck coordinates scaled by growth k. */
function bayShapes(id: Id, k: number) {
  const { spot, pos, rest } = seatOfBay(id);
  return [
    // The deck, room and supports.
    { x: pos.x * k, z: pos.z * k, r: spot.size * k, y0: (pos.y - 1.6) * k, y1: (pos.y + 1.4) * k },
    // The widest, tallest rocket standing in it.
    { x: rest.x * k, z: rest.z * k, r: REACH * k, y0: rest.y * k, y1: (rest.y + TALL) * k },
  ];
}

/** The desk picture's rectangle round the part of a cylinder that is in front of the camera, or null. */
function frontRect(c: { x: number; z: number; r: number; y0: number; y1: number }) {
  const r = { x0: Infinity, x1: -Infinity, y0: Infinity, y1: -Infinity };
  const q: [number, number] = [0, 0];
  let any = false;
  for (let m = 0; m < 16; m++)
    for (const y of [c.y0, c.y1]) {
      const a = (m / 16) * Math.PI * 2;
      if (!viewPlace({ x: c.x + Math.cos(a) * c.r, y, z: c.z + Math.sin(a) * c.r }, q)) continue;
      any = true;
      r.x0 = Math.min(r.x0, q[0]);
      r.x1 = Math.max(r.x1, q[0]);
      r.y0 = Math.min(r.y0, q[1]);
      r.y1 = Math.max(r.y1, q[1]);
    }
  return any ? r : null;
}

test("a bay never touches the robot, the desk or the main screen on the desk picture, at growth 1 to 1.3", () => {
  for (const id of BAYED) {
    for (const k of [1, LOOK.growth.maxAsteroidScale]) {
      for (const c of bayShapes(id, k)) {
        // Only what is in front of the desk camera lands on its picture (behind it, nothing is seen).
        const rect = frontRect(c);
        if (!rect) continue;
        for (const [name, r] of Object.entries(DESK_RECTS)) {
          assert.equal(near(rect, r, 0.02), false, `${id} bay at ${k} overlaps the ${name}`);
        }
      }
    }
  }
});

test("a bay stands outside the desk camera's view cone at growth 1 to 1.3", () => {
  const cam = DESK_SPOT.camera;
  const look = Math.atan2(DESK_SPOT.screen.z - cam.z, DESK_SPOT.screen.x - cam.x);
  for (const id of BAYED) {
    for (const k of [1, LOOK.growth.maxAsteroidScale]) {
      for (const c of bayShapes(id, k)) {
        const [dx, dz] = [c.x - cam.x, c.z - cam.z];
        const turn = Math.atan2(dz, dx) - look;
        const off = Math.abs(Math.atan2(Math.sin(turn), Math.cos(turn)));
        assert.ok(
          off > radians(55) + Math.asin(Math.min(1, c.r / Math.hypot(dx, dz))),
          `${id} ${k}`,
        );
      }
    }
  }
});

test("a parked visitor is at least cameraGap from both desk cameras of its asteroid, at growth 1 to 1.3", () => {
  for (const id of BAYED) {
    for (const k of [1, LOOK.growth.maxAsteroidScale]) {
      const { rest } = seatOfBay(id);
      const at = rest.clone().multiplyScalar(k);
      for (const cam of [DESK_SPOT.camera, DESK_SPOT.screenCamera]) {
        assert.ok(at.distanceTo(cam) >= LOOK.traffic.cameraGap, `${id} at ${k}`);
      }
    }
  }
});

test("a bay clears the asteroid's own pad and its rocket, and every surface feature", () => {
  for (const id of BAYED) {
    const { spot, pos, rest } = seatOfBay(id);
    const pad = featureLayout(id).pad;
    const p = at(pad);
    const own = Math.hypot(pos.x - p.x, pos.z - p.z);
    assert.ok(
      own >= spot.size + pad.size,
      `${id}: bay footprint touches its own pad (${own.toFixed(2)})`,
    );
    assert.ok(
      Math.hypot(rest.x - p.x, rest.z - p.z) >= 2 * REACH + 0.3,
      `${id}: the visitor's rocket would touch the home rocket`,
    );
    for (const f of featureLayout(id).features) {
      const q = at(f);
      assert.ok(
        Math.hypot(pos.x - q.x, pos.z - q.z) > spot.size + f.size ||
          Math.abs(pos.y - heightOf(id, f)) > 1.0,
        `${id}: bay footprint / ${f.kind}`,
      );
      // The parked rocket's column, from its tail up, clear of the feature's footprint.
      assert.ok(
        Math.hypot(rest.x - q.x, rest.z - q.z) >= REACH + f.size + 0.15,
        `${id}: a parked visitor would touch the ${f.kind}`,
      );
    }
  }
});

test("a bay clears the landmark's footprint and the construction worksite", () => {
  for (const id of BAYED) {
    const { spot, pos } = seatOfBay(id);
    const apart = Math.hypot(pos.x - WORKSITE.x, pos.z - WORKSITE.z);
    assert.ok(apart >= WORKSITE.r + 1.0 + spot.size, `${id} worksite`);
    assert.ok(Math.hypot(pos.x, pos.z) - spot.size >= DECK_R + 0.5, `${id} deck rim`);
  }
});

test("the flight to the desk stays 0.5 clear of every bay's cylinder, at growth 1 and 1.3", () => {
  const goal: Pose = { position: DESK_SPOT.camera.clone(), target: DESK_SPOT.screen.clone() };
  for (const id of BAYED) {
    for (const k of [1, LOOK.growth.maxAsteroidScale]) {
      const shapes = bayShapes(id, k);
      for (const from of beltSpots()) {
        const turn = {};
        for (let i = 0; i <= 100; i++) {
          const p = asteroidApproach(from, goal, 0.5 + i / 200, turn).position;
          for (const c of shapes) {
            const across = Math.max(0, Math.hypot(p.x - c.x, p.z - c.z) - c.r);
            const up = Math.max(0, p.y - c.y1, c.y0 - p.y);
            assert.ok(Math.hypot(across, up) >= 0.5, `${id} at ${k}`);
          }
        }
      }
    }
  }
});

test("the bays differ in bearing from one asteroid to the next", () => {
  const angles = BAYED.map((id) => Math.round(bayOf(id).angleDeg));
  assert.ok(new Set(angles).size >= 4, angles.join());
});
