// The Vault's hovering hologram sits where the level-30 gold dome stands, so it must
// be hidden whenever the dome is on show. Run: npm test.
import assert from "node:assert/strict";
import { test } from "node:test";
import * as THREE from "three";

import { shown } from "./growthStub.ts";
import { makeStation } from "./moduleStub.ts";

function hologramShownAt(tier: number): boolean {
  const { station, growth } = makeStation();
  growth.finance.setTier(tier);
  station.update(0);
  const holo = station.moduleAnchors.finance.getObjectByName("vault-hologram") as THREE.Object3D;
  assert.ok(holo, "the hologram exists");
  return shown(holo);
}

test("the hologram shows at Vault tiers 0 to 2", () => {
  for (const tier of [0, 1, 2]) assert.equal(hologramShownAt(tier), true, `tier ${tier}`);
});

test("the hologram is hidden once the gold dome is on show (tier 3 and up)", () => {
  for (const tier of [3, 4, 7, 10]) assert.equal(hologramShownAt(tier), false, `tier ${tier}`);
});

test("it comes back when the tier goes back down", () => {
  const { station, growth } = makeStation();
  const holo = station.moduleAnchors.finance.getObjectByName("vault-hologram")!;
  growth.finance.setTier(5);
  station.update(0);
  assert.equal(shown(holo), false);
  growth.finance.setTier(1);
  station.update(0);
  assert.equal(shown(holo), true);
});
