// Rockets never take a click: a ray through a rocket in front of an asteroid hits only the
// asteroid, so the click helper still gets the building. Run: npm test.
import assert from "node:assert/strict";
import { test } from "node:test";
import * as THREE from "three";

import type { Kit } from "../src/belt/materials.ts";
import { buildRocket } from "../src/belt/traffic/rocketKit.ts";
import { AMBIENT_STYLES, DATA_STYLE, ROCKET_STYLES } from "../src/belt/traffic/rocketStyles.ts";
import { createTrails } from "../src/belt/traffic/trails.ts";

const kit = {
  keep: <T extends { dispose(): void }>(x: T) => x,
  mats: { steel: new THREE.MeshStandardMaterial() },
  glow: () => new THREE.MeshBasicMaterial(),
} as unknown as Kit;

function scene() {
  const asteroid = new THREE.Mesh(
    new THREE.SphereGeometry(4, 16, 12),
    new THREE.MeshBasicMaterial(),
  );
  asteroid.userData.buildingId = "jobs";
  asteroid.position.set(0, 0, -30);
  const root = new THREE.Group();
  root.add(asteroid);
  return { asteroid, root };
}

const through = (root: THREE.Object3D) => {
  root.updateMatrixWorld(true);
  const rc = new THREE.Raycaster(new THREE.Vector3(0, 0, 10), new THREE.Vector3(0, 0, -1));
  return rc.intersectObject(root, true);
};

test("a ray through any rocket style, nose or tail first, hits only the asteroid behind it", () => {
  const styles = [...Object.values(ROCKET_STYLES), ...AMBIENT_STYLES, DATA_STYLE];
  for (const style of styles) {
    const { asteroid, root } = scene();
    const rocket = buildRocket(style, kit);
    rocket.position.set(0, 0, -5); // between the ray's start and the asteroid
    root.add(rocket);
    for (const turn of [0, Math.PI / 2, Math.PI]) {
      rocket.rotation.set(0, turn, 0);
      const hits = through(root);
      assert.ok(hits.length > 0, "the asteroid is still hit");
      assert.ok(
        hits.every((h) => h.object === asteroid),
        `${style.body}: only the asteroid`,
      );
      assert.equal(hits[0]!.object.userData.buildingId, "jobs");
    }
  }
});

test("the trail mesh takes no clicks either, even with a live puff on the ray", () => {
  const { asteroid, root } = scene();
  const trails = createTrails(32, kit);
  trails.emit({ x: 0, y: 0, z: -5 }, { x: 0, y: 0, z: 1 }, 1);
  trails.update(0.1);
  root.add(trails.mesh);
  const hits = through(root);
  assert.ok(hits.length > 0 && hits.every((h) => h.object === asteroid));
  trails.dispose();
});

test("control: a rocket mesh whose raycast is put back is hit first (so the test above bites)", () => {
  const { asteroid, root } = scene();
  const rocket = buildRocket(DATA_STYLE, kit);
  rocket.position.set(0, 0, -5);
  root.add(rocket);
  rocket.traverse((o) => {
    if ((o as THREE.Mesh).isMesh) (o as THREE.Mesh).raycast = THREE.Mesh.prototype.raycast;
  });
  const hits = through(root);
  assert.ok(hits.length > 1, "something besides the asteroid is hit");
  assert.notEqual(hits[0]!.object, asteroid, "the rocket is nearer than the asteroid");
});
