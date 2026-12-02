// The Opportunity Office's upgrades are drawn at the upgrade size (look.ts), except the
// two deck-anchored pieces; no other building's pieces change. Run: npm test.
import assert from "node:assert/strict";
import { test } from "node:test";
import * as THREE from "three";

import { DISH_HEIGHT } from "../src/belt/growth/jobsPieces.ts";
import { LADDERS } from "../src/belt/growth/ladders.ts";
import { createPiece, JOBS_ANCHORED, pieceSizeOf } from "../src/belt/growth/pieces.ts";
import { parkedShuttle } from "../src/belt/growth/sharedPieces.ts";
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
    assert.equal(pieceSizeOf(id, "career"), 1, `${id} is full size for other buildings`);
  }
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
