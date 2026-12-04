// Tests for the station keep-out zones. Run: npm test.
import assert from "node:assert/strict";
import { test } from "node:test";
import * as THREE from "three";

import { STATION_KEEP_OUT, VAULT_DOCK, VAULT_PORT, intrudes } from "../src/belt/stationKeepOut.ts";

const boxAt = (x: number, y: number, z: number, half = 0.2) =>
  new THREE.Box3(
    new THREE.Vector3(x - half, y - half, z - half),
    new THREE.Vector3(x + half, y + half, z + half),
  );

test("a small box far from the corridor is clear", () => {
  assert.equal(intrudes(boxAt(15, 5, -10)), null);
});

test("a box on the hatch axis at z 8 hits the hatch corridor", () => {
  assert.equal(intrudes(boxAt(0, 0.2, 8))?.name, "hatch corridor");
});

test("a box at x 3, z 8 is clear", () => {
  assert.equal(intrudes(boxAt(3, 0.2, 8)), null);
});

test("a box over the dock point intrudes", () => {
  assert.notEqual(intrudes(boxAt(0, 1.7, 5.2, 0.1)), null);
});

test("an empty box returns null and never throws", () => {
  const empty = new THREE.Box3();
  assert.equal(intrudes(empty), null);
  const inverted = new THREE.Box3(new THREE.Vector3(1, 1, 1), new THREE.Vector3(-1, -1, -1));
  assert.equal(intrudes(inverted), null);
});

test("a box in the hub's inside path hits the inside path zone", () => {
  assert.equal(intrudes(boxAt(0, 1.0, 0))?.name, "hub inside path");
});

test("every zone is a valid box", () => {
  assert.ok(STATION_KEEP_OUT.length >= 3);
  for (const z of STATION_KEEP_OUT) {
    assert.ok(z.name.length > 0);
    assert.ok(z.box.min.x < z.box.max.x, z.name);
    assert.ok(z.box.min.y < z.box.max.y, z.name);
    assert.ok(z.box.min.z < z.box.max.z, z.name);
  }
});

test("custom zones are honoured", () => {
  const zones = [{ name: "only", box: boxAt(50, 0, 0, 1) }];
  assert.equal(intrudes(boxAt(50, 0, 0), zones)?.name, "only");
  assert.equal(intrudes(boxAt(0, 0.2, 8), zones), null);
});

test("the Vault's dock point and port sit on the Vault's hull side and outside every keep-out box", () => {
  assert.ok(VAULT_DOCK.x > 6.5, "on the Vault side, not Mission Control's");
  assert.equal(intrudes(boxAt(VAULT_DOCK.x, VAULT_DOCK.y, VAULT_DOCK.z, 1.7)), null);
  const end = VAULT_PORT.mouth.clone().addScaledVector(VAULT_PORT.axis, VAULT_PORT.length);
  for (const at of [VAULT_PORT.mouth, end])
    assert.equal(intrudes(boxAt(at.x, at.y, at.z, VAULT_PORT.bore + 0.3)), null);
  // The dock is in front of the mouth, on the port's axis, with the port's axis pointing into the hull.
  const off = VAULT_DOCK.clone().sub(VAULT_PORT.mouth);
  assert.ok(off.dot(VAULT_PORT.axis) < 0, "in front of the mouth");
  assert.ok(
    off.clone().addScaledVector(VAULT_PORT.axis, -off.dot(VAULT_PORT.axis)).length() < 1e-9,
  );
});
