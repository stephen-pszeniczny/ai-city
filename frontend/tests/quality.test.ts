// Tests for the quality setting. Run: npm test.
import assert from "node:assert/strict";
import { test } from "node:test";

import { QUALITY_PRESETS, qualityPreset, resolveQuality } from "../src/belt/quality.ts";

test("resolveQuality keeps balanced", () => {
  assert.equal(resolveQuality("balanced"), "balanced");
});

test("resolveQuality falls back to high", () => {
  for (const v of ["ultra", undefined, null, 42]) {
    assert.equal(resolveQuality(v), "high");
  }
});

test("presets have the agreed pixel ratios", () => {
  assert.equal(qualityPreset("high").dprMax, 2);
  assert.equal(qualityPreset("balanced").dprMax, 1.5);
});

test("balanced scales effects and particles down", () => {
  const high = qualityPreset("high");
  const balanced = qualityPreset("balanced");
  assert.ok(balanced.effectScale < high.effectScale);
  assert.ok(balanced.particleScale < high.particleScale);
});

test("every preset value is finite and positive", () => {
  for (const preset of Object.values(QUALITY_PRESETS)) {
    for (const n of Object.values(preset)) {
      assert.ok(Number.isFinite(n) && n > 0);
    }
  }
});
