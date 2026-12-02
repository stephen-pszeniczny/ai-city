// Flight School's upgrades: the deck-edge pieces and the landmark stay on the fixed deck while the
// rock grows, every other piece is drawn at the upgrade size, and the ground pieces have room.
// Run: npm test.
import assert from "node:assert/strict";
import { test } from "node:test";
import * as THREE from "three";

import { DECK_R } from "../src/belt/growth/deck.ts";
import { LANDMARK_SPOT } from "../src/belt/growth/jobsPieces.ts";
import { SHIP_REST } from "../src/belt/growth/landmarkStages.ts";
import { LADDERS } from "../src/belt/growth/ladders.ts";
import { createPiece } from "../src/belt/growth/pieces.ts";
import {
  LOWER_WIDTH,
  lowerInner,
  REACH_DEGREES,
  twoLevelDeck,
} from "../src/belt/growth/sharedPieces.ts";
import { LOOK } from "../src/belt/look.ts";
import { groundOf, make, shown, stubKit } from "./growthStub.ts";

const SIZE = LOOK.growth.pieceSize;
const TIERS = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10];
const v = new THREE.Vector3();

/** Every shown, solid vertex under `root`, in world coordinates. */
function vertices(root: THREE.Object3D, see: (p: THREE.Vector3) => void) {
  root.updateWorldMatrix(true, true);
  root.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh || !shown(o) || o.userData.reaches) return;
    const p = mesh.geometry.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < p.count; i++) see(v.fromBufferAttribute(p, i).applyMatrix4(o.matrixWorld));
  });
}

const widest = (root: THREE.Object3D) => {
  let r = 0;
  vertices(root, (p) => (r = Math.max(r, Math.hypot(p.x, p.z))));
  return r;
};

const pieceOf = (a: ReturnType<typeof make>, name: string) =>
  a.growth.pieces.children.find((c) => c.name === name)!;

test("the runway lights stay on the fixed deck's edge at every tier, and while the rock is growing", () => {
  const a = make("career");
  a.growth.setTier(1);
  a.world.updateMatrixWorld(true);
  const first = widest(pieceOf(a, "runwayLights"));
  assert.ok(first <= DECK_R + 0.35, `lights reach ${first}`);
  for (const tier of TIERS) {
    a.growth.setTier(tier);
    a.world.updateMatrixWorld(true);
    assert.ok(Math.abs(widest(pieceOf(a, "runwayLights")) - first) < 1e-6, `tier ${tier}`);
  }
  // Mid level-up the asteroid's size changes without a tier change.
  a.growth.setScale(1.1);
  a.body.scale.setScalar(1.1);
  a.world.updateMatrixWorld(true);
  assert.ok(Math.abs(widest(pieceOf(a, "runwayLights")) - first) < 1e-6, "mid level-up");
});

test("the runway lights' rows lie on the deck, not past its edge", () => {
  const { kit } = stubKit();
  const lights = createPiece("runwayLights", "#ffffff", kit, groundOf("career"), "career").group;
  let far = 0;
  vertices(lights, (p) => (far = Math.max(far, Math.hypot(p.x, p.z))));
  assert.ok(far < DECK_R + 0.3, `lights reach ${far}`);
});

test("the runway strip starts at the deck's edge at every tier", () => {
  const a = make("career");
  const along = new THREE.Vector3(
    Math.cos((REACH_DEGREES * Math.PI) / 180),
    0,
    Math.sin((REACH_DEGREES * Math.PI) / 180),
  );
  for (const tier of TIERS.filter((t) => t >= 2)) {
    a.growth.setTier(tier);
    a.world.updateMatrixWorld(true);
    let start = Infinity;
    vertices(pieceOf(a, "runwayStrip"), (p) => (start = Math.min(start, p.dot(along))));
    assert.ok(Math.abs(start - (DECK_R + 0.2)) < 0.05, `tier ${tier}: starts ${start}`);
  }
});

test("the landmark stands at the same place on the deck at every tier, while the rock grows", () => {
  const a = make("career");
  const centre = new THREE.Vector3();
  const centreOf = () => {
    a.world.updateMatrixWorld(true);
    return new THREE.Box3().setFromObject(a.growth.landmark()).getCenter(centre).clone();
  };
  a.growth.setTier(0);
  const first = centreOf();
  assert.ok(Math.hypot(first.x - LANDMARK_SPOT.x, first.z - LANDMARK_SPOT.z) < 0.3);
  for (const tier of TIERS) {
    a.growth.setTier(tier);
    const now = centreOf();
    assert.ok(
      Math.hypot(now.x - LANDMARK_SPOT.x, now.z - LANDMARK_SPOT.z) < 0.3,
      `tier ${tier}: landmark centre ${now.x.toFixed(2)}, ${now.z.toFixed(2)}`,
    );
  }
  // Same stage, so the same place exactly: tiers 6 and 8 are the third stage; 0 and 2 the first.
  for (const [lo, hi] of [
    [0, 2],
    [3, 5],
    [6, 9],
  ] as const) {
    a.growth.setTier(lo);
    const was = centreOf();
    a.growth.setTier(hi);
    const then = centreOf();
    assert.ok(Math.hypot(was.x - then.x, was.z - then.z) < 1e-6, `tiers ${lo} and ${hi}`);
  }
  a.growth.setTier(10);
  const before = centreOf();
  a.growth.setScale(1.05);
  a.body.scale.setScalar(1.05);
  const during = centreOf();
  assert.ok(Math.hypot(before.x - during.x, before.z - during.z) < 1e-6, "mid level-up");
});

test("the flying ship starts from the pad ship's place and is the pad ship's size", () => {
  const a = make("career");
  a.growth.setTier(10);
  a.growth.update(8); // the first launch starts here
  a.world.updateMatrixWorld(true);
  const pad = a.growth.landmark().getObjectByName("ship")!;
  let flyer: THREE.Object3D | undefined;
  pieceOf(a, "shipLaunch").traverse((o) => (flyer ??= o.userData.reaches ? o : undefined));
  const hull = flyer!.children[0]!; // the ship, without its trail
  const [p, f] = [pad, hull].map((o) => o.getWorldPosition(new THREE.Vector3()));
  assert.ok(Math.hypot(p!.x - f!.x, p!.z - f!.z) < 0.01, "same ground place");
  assert.ok(Math.abs(p!.y - f!.y) < 0.2, `height ${p!.y} against ${f!.y}`);
  // The hull group carries the ship's size (a bounding box would change as the pad ship turns).
  const scaleOf = (o: THREE.Object3D) => o.children[0]!.getWorldScale(new THREE.Vector3()).x;
  assert.ok(Math.abs(scaleOf(pad) / scaleOf(hull) - 1) < 1e-6, "same size");
});

test("the ships are the upgrade size", () => {
  assert.ok(Math.abs(SHIP_REST[2].size - 1.35 * SIZE) < 1e-9);
  assert.ok(Math.abs(SHIP_REST[3].size - 1.8 * SIZE) < 1e-9);
  assert.ok(Math.abs(SHIP_REST[4].size - 2.15 * SIZE) < 1e-9);
});

test("the control tower stands in the middle of the narrower lower deck", () => {
  const { kit } = stubKit();
  const ground = groundOf("career");
  const tower = createPiece("controlTower", "#ffffff", kit, ground, "career").group;
  const deck = twoLevelDeck("#ffffff", kit, ground, SIZE).group;
  const box = new THREE.Box3().setFromObject(tower).getCenter(new THREE.Vector3());
  const middle = lowerInner(ground) + (LOWER_WIDTH * SIZE) / 2;
  assert.ok(Math.abs(Math.hypot(box.x, box.z) - middle) < 0.02, `${Math.hypot(box.x, box.z)}`);
  assert.ok(new THREE.Box3().setFromObject(deck).max.x > 0);
});

test("the fuel farm's feed pipe ends at the deck's edge from the tier it arrives to the top", () => {
  const a = make("career");
  for (const tier of [7, 8, 9, 10]) {
    a.growth.setTier(tier);
    a.world.updateMatrixWorld(true);
    let nearest = Infinity;
    vertices(pieceOf(a, "fuelFarm"), (p) => (nearest = Math.min(nearest, Math.hypot(p.x, p.z))));
    assert.ok(
      nearest > DECK_R - 0.2 && nearest < DECK_R + 0.4,
      `tier ${tier}: the pipe ends ${nearest.toFixed(2)} from the middle`,
    );
  }
});

/** Plan-view gap between two ground pieces, from sampled vertices up to a head's height. */
const gapBetween = (a: THREE.Object3D, b: THREE.Object3D): number => {
  const sample = (root: THREE.Object3D) => {
    const out: THREE.Vector2[] = [];
    let n = 0;
    vertices(root, (p) => {
      if (p.y < 2.5 && n++ % 3 === 0) out.push(new THREE.Vector2(p.x, p.z));
    });
    return out;
  };
  const [pa, pb] = [sample(a), sample(b)];
  let best = Infinity;
  for (const p of pa) for (const q of pb) best = Math.min(best, p.distanceTo(q));
  return best;
};

test("the ground pieces and the landmark leave rock between them at the top tier", () => {
  const a = make("career");
  a.growth.setTier(10);
  a.growth.update(0);
  a.world.updateMatrixWorld(true);
  const ground = ["hangarDome", "launchTower", "fuelFarm", "gantryArm", "runwayStrip"];
  const things: [string, THREE.Object3D][] = [
    ...ground.map((n) => [n, pieceOf(a, n)] as [string, THREE.Object3D]),
    ["landmark", a.growth.landmark()],
  ];
  for (let i = 0; i < things.length; i++) {
    for (let k = i + 1; k < things.length; k++) {
      const gap = gapBetween(things[i]![1], things[k]![1]);
      assert.ok(gap >= 0.6, `${things[i]![0]} and ${things[k]![0]} are ${gap.toFixed(2)} apart`);
    }
  }
});

test("Flight School's ladder pieces are drawn at the upgrade size, but the deck-anchored ones", () => {
  const { kit } = stubKit();
  const ground = groundOf("career");
  const anchored = new Set(["runwayLights", "runwayStrip", "shipLaunch"]);
  // These wrap the rock or are set by their own model, so only "smaller, never bigger" holds.
  const own = new Set(["twoLevelDeck", "fuelFarm"]);
  const box = (g: THREE.Object3D) => new THREE.Box3().setFromObject(g).getSize(new THREE.Vector3());
  for (const id of new Set(LADDERS.career.flatMap((step) => step.pieces))) {
    const full = box(createPiece(id, "#ffffff", kit, ground).group);
    const fitted = box(createPiece(id, "#ffffff", kit, ground, "career").group);
    const ratios = [fitted.x / full.x, fitted.y / full.y, fitted.z / full.z];
    if (anchored.has(id)) {
      assert.ok(
        ratios.every((r) => Math.abs(r - 1) < 1e-6),
        `${id} keeps its size ${ratios}`,
      );
    } else if (own.has(id)) {
      assert.ok(Math.min(...ratios) < 0.999 && Math.max(...ratios) <= 1 + 1e-9, `${id} ${ratios}`);
    } else {
      assert.ok(
        ratios.every((r) => Math.abs(r - SIZE) < 0.02),
        `${id} is ${SIZE} of full: ${ratios}`,
      );
    }
  }
});
