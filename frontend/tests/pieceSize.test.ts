// The Opportunity Office's upgrades are drawn at the upgrade size (look.ts), except the
// two deck-anchored pieces; no other building's pieces change. Run: npm test.
import assert from "node:assert/strict";
import { test } from "node:test";
import * as THREE from "three";

import { DISH_HEIGHT, DISH_SPOT } from "../src/belt/growth/jobsPieces.ts";
import { LADDERS } from "../src/belt/growth/ladders.ts";
import {
  createPiece,
  holdsLandmarkOnDeck,
  JOBS_ANCHORED,
  pieceSizeOf,
} from "../src/belt/growth/pieces.ts";
import {
  LOWER_WIDTH,
  LOWER_Y,
  lowerInner,
  PAD_AT,
  parkedShuttle,
} from "../src/belt/growth/sharedPieces.ts";
import { LOOK } from "../src/belt/look.ts";
import { groundOf, stubKit } from "./growthStub.ts";

const SIZE = LOOK.growth.pieceSize;
const boxOf = (g: THREE.Object3D) => new THREE.Box3().setFromObject(g).getSize(new THREE.Vector3());

test("every Opportunity Office piece is at the upgrade size except the deck-anchored ones", () => {
  assert.deepEqual([...JOBS_ANCHORED].sort(), ["deckEdgeLights", "deckRing2"]);
  const ids = LADDERS.jobs.flatMap((step) => step.pieces);
  assert.ok(ids.length >= 14);
  for (const id of ids) {
    const expected = JOBS_ANCHORED.has(id) ? 1 : SIZE;
    assert.equal(pieceSizeOf(id, "jobs"), expected, id);
    assert.equal(pieceSizeOf(id, "planner"), 1, `${id} is full size for other buildings`);
  }
});

const WRAPS = new Set(["minedSeams", "outrigger", "twoLevelDeck", "walkwayBridges"]);

test("each built Opportunity Office piece is the upgrade size (built geometry, not just the table)", () => {
  const { kit } = stubKit();
  const ground = groundOf("jobs");
  for (const id of new Set(LADDERS.jobs.flatMap((step) => step.pieces))) {
    const full = boxOf(createPiece(id, "#ffffff", kit, ground).group);
    const fitted = boxOf(createPiece(id, "#ffffff", kit, ground, "jobs").group);
    const ratios = [fitted.x / full.x, fitted.y / full.y, fitted.z / full.z];
    if (JOBS_ANCHORED.has(id)) {
      assert.ok(
        ratios.every((r) => Math.abs(r - 1) < 1e-6),
        `${id} keeps its size`,
      );
    } else if (WRAPS.has(id)) {
      // These wrap the rock, so their reach is set by the rock; their own model builds them smaller.
      assert.ok(Math.min(...ratios) < 0.999 && Math.max(...ratios) <= 1, `${id} ${ratios}`);
    } else {
      assert.ok(
        ratios.every((r) => Math.abs(r - SIZE) < 0.02),
        `${id} is ${SIZE} of full: ${ratios}`,
      );
    }
  }
});

test("the signal rings rise from just above the grown dish head, on the dish's axis, shrunk once", () => {
  const { kit } = stubKit();
  const rings = createPiece("signalRings", "#ffffff", kit, groundOf("jobs"), "jobs").group;
  rings.updateMatrixWorld(true);
  const spot = new THREE.Vector3();
  let lowest = Infinity;
  rings.traverse((o) => {
    if (!(o as THREE.Mesh).isMesh) return;
    o.getWorldPosition(spot);
    lowest = Math.min(lowest, spot.y - DISH_SPOT.y);
    assert.ok(Math.hypot(spot.x - DISH_SPOT.x, spot.z - DISH_SPOT.z) < 1e-6, "on the dish axis");
  });
  assert.ok(
    lowest > DISH_HEIGHT[4],
    `rings start ${lowest}, the tier-10 dish head is ${DISH_HEIGHT[4]}`,
  );
  assert.ok(lowest < DISH_HEIGHT[4] + 0.3, `rings start close above the head, not ${lowest}`);
});

test("the Post Office has no upgrade ladder, so none of its pieces is fitted", () => {
  assert.equal(pieceSizeOf("litCrater", "mail"), 1);
});

test("a station module's berthed shuttle is not shrunk", () => {
  const { kit } = stubKit();
  const raw = boxOf(parkedShuttle("#ffffff", kit).group);
  for (const building of ["planner", "finance", "career", undefined]) {
    const made = boxOf(createPiece("parkedShuttle", "#ffffff", kit, undefined, building).group);
    assert.ok(made.distanceTo(raw) < 1e-6, `${building}`);
  }
  const jobs = boxOf(createPiece("parkedShuttle", "#ffffff", kit, groundOf("jobs"), "jobs").group);
  assert.ok(Math.abs(jobs.x / raw.x - SIZE) < 1e-6, "jobs' shuttle is 0.9");
});

test("a fitted jobs piece is the upgrade size, in the same place", () => {
  const { kit } = stubKit();
  const ground = groundOf("jobs");
  for (const id of ["litCrater", "habitatDome", "miningRig", "deepSpaceArray"] as const) {
    const full = createPiece(id, "#ffffff", kit, ground);
    const fitted = createPiece(id, "#ffffff", kit, ground, "jobs");
    const [a, b] = [boxOf(full.group), boxOf(fitted.group)];
    assert.ok(Math.abs(b.x / a.x - SIZE) < 0.02, `${id} width ${b.x / a.x}`);
    assert.ok(Math.abs(b.y / a.y - SIZE) < 0.02, `${id} height ${b.y / a.y}`);
    const [ca, cb] = [full.group, fitted.group].map((g) =>
      new THREE.Box3().setFromObject(g).getCenter(new THREE.Vector3()),
    );
    assert.ok(Math.hypot(ca!.x - cb!.x, ca!.z - cb!.z) < 0.4, `${id} stays put`);
  }
});

test("the grown dishes are at the upgrade size too", () => {
  assert.ok(Math.abs(DISH_HEIGHT[2] - 1.9 * SIZE) < 1e-9);
  assert.ok(Math.abs(DISH_HEIGHT[4] - 2.55 * SIZE) < 1e-9);
});

test("only Flight School's landmark is held on the fixed deck, from the fit table's own data", () => {
  assert.equal(holdsLandmarkOnDeck("career"), true);
  assert.equal(holdsLandmarkOnDeck("jobs"), false);
  assert.equal(holdsLandmarkOnDeck("planner"), false);
});

/** Every vertex of the shown meshes under `root`, in the root's own frame. */
function allVertices(root: THREE.Object3D, see: (p: THREE.Vector3, y: number) => void) {
  root.updateWorldMatrix(true, true);
  const p = new THREE.Vector3();
  root.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh) return;
    const at = mesh.geometry.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < at.count; i++) {
      p.fromBufferAttribute(at, i).applyMatrix4(mesh.matrixWorld);
      see(p, p.y);
    }
  });
}

test("the deep-space array's beam aims at the station from where the emitter really is", () => {
  const { kit } = stubKit();
  const holder = new THREE.Group();
  holder.position.set(3, 0, -2); // not at the world's middle, so the aim has to be exact
  const piece = createPiece("deepSpaceArray", "#ffffff", kit, groundOf("jobs"), "jobs");
  holder.add(piece.group);
  piece.group.updateWorldMatrix(true, true);
  piece.aim!();
  let aimed: THREE.Object3D | undefined;
  piece.group.traverse((o) => {
    if (!aimed && o.userData.reaches && o.children.length > 0) aimed = o;
  });
  aimed!.updateWorldMatrix(true, false);
  const core = new THREE.Vector3().setFromMatrixPosition(aimed!.matrixWorld);
  const along = new THREE.Vector3(0, 1, 0)
    .transformDirection(aimed!.matrixWorld)
    .setY(0)
    .normalize();
  const wanted = new THREE.Vector3(-core.x, 0, -core.z).normalize();
  assert.ok(along.distanceTo(wanted) < 1e-3, `beam ${along.toArray()} vs ${wanted.toArray()}`);
});

test("the wrap pieces' shrunk dimensions are the upgrade size of full, where they expose one", () => {
  const { kit } = stubKit();
  const ground = groundOf("jobs");
  const build = (id: "twoLevelDeck" | "outrigger" | "walkwayBridges", fitted: boolean) =>
    createPiece(id, "#ffffff", kit, ground, fitted ? "jobs" : undefined).group;
  // twoLevelDeck: the slab's top face runs from lowerInner out by LOWER_WIDTH.
  const slab = (g: THREE.Object3D) => {
    let [lo, hi] = [Infinity, 0];
    allVertices(g, (p, y) => {
      if (Math.abs(y - LOWER_Y) > 1e-6) return;
      const r = Math.hypot(p.x, p.z);
      if (r < lowerInner(ground) - 0.01) return; // a strut's end reaches in under the slab
      [lo, hi] = [Math.min(lo, r), Math.max(hi, r)];
    });
    return hi - lo;
  };
  assert.ok(
    Math.abs(slab(build("twoLevelDeck", false)) - LOWER_WIDTH) < 1e-6,
    `full width ${slab(build("twoLevelDeck", false))}`,
  );
  assert.ok(Math.abs(slab(build("twoLevelDeck", true)) - LOWER_WIDTH * SIZE) < 1e-6, "0.9 width");
  assert.ok(lowerInner(ground) > 0);
  // outrigger: the landing pad's radius about PAD_AT.
  const pad = (g: THREE.Object3D) => {
    let r = 0;
    allVertices(g, (p, y) => {
      if (y < 0.07 || y > 0.2) return; // the pad's rim, above the truss and deck strip
      const d = Math.hypot(p.x - PAD_AT.x, p.z - PAD_AT.z);
      if (d < 2) r = Math.max(r, d);
    });
    return r;
  };
  const [padFull, padFit] = [pad(build("outrigger", false)), pad(build("outrigger", true))];
  assert.ok(Math.abs(padFit / padFull - SIZE) < 0.01, `${padFit} of ${padFull}`);
  // walkwayBridges: how far the bridges reach in over the lower deck, past its inner edge.
  const into = (g: THREE.Object3D) => {
    let r = 0;
    allVertices(g, (p, y) => {
      if (y <= LOWER_Y + 0.12) r = Math.max(r, Math.hypot(p.x, p.z));
    });
    return r - lowerInner(ground);
  };
  const [full, fit] = [into(build("walkwayBridges", false)), into(build("walkwayBridges", true))];
  assert.ok(fit < full && fit > full * 0.7, `${fit} of ${full}`);
});

test("the two-level deck's chase lamps shrink with the deck", () => {
  const { kit } = stubKit();
  const ground = groundOf("jobs");
  const lampRadius = (g: THREE.Object3D) => {
    let r = 0;
    g.traverse((o) => {
      const geometry = (o as THREE.Mesh).geometry;
      if (geometry instanceof THREE.SphereGeometry) r = geometry.parameters.radius;
    });
    return r;
  };
  const full = lampRadius(createPiece("twoLevelDeck", "#ffffff", kit, ground).group);
  const fitted = lampRadius(createPiece("twoLevelDeck", "#ffffff", kit, ground, "jobs").group);
  assert.ok(full > 0, "the deck has chase lamps");
  assert.ok(Math.abs(fitted / full - SIZE) < 1e-9, `${fitted} of ${full}`);
});
