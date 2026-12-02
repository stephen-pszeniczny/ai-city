// Tests for the day/night lighting rule. Run: npm test.
import assert from "node:assert/strict";
import { test } from "node:test";

import { LOOK } from "../src/belt/look.ts";
import { lightingAt, mixHex, totalLight } from "../src/belt/space/lighting.ts";

const L = LOOK.dayNight;

test("day lighting is the current day look", () => {
  assert.deepEqual(lightingAt(0, L), {
    sunIntensity: 3.4,
    sunColour: 0xfff1dc,
    fillIntensity: 0.55,
    earthshineIntensity: 0.75,
  });
});

test("night uses the look settings", () => {
  const n = lightingAt(1, L);
  assert.equal(n.sunIntensity, L.nightSunStrength);
  assert.equal(n.fillIntensity, L.nightFillStrength);
  assert.equal(n.earthshineIntensity, L.earthshineNightStrength);
  assert.equal(n.sunColour, 0x9fb6ff);
});

test("night is clamped and NaN counts as day", () => {
  assert.deepEqual(lightingAt(2, L), lightingAt(1, L));
  assert.deepEqual(lightingAt(-1, L), lightingAt(0, L));
  assert.deepEqual(lightingAt(NaN, L), lightingAt(0, L));
});

test("night is darker than day but never hides detail", () => {
  const day = totalLight(lightingAt(0, L));
  const night = totalLight(lightingAt(1, L));
  assert.ok(night < day);
  assert.ok(night >= L.minNightReadability * day);
});

test("no intensity is ever negative", () => {
  for (let i = 0; i <= 10; i++) {
    const l = lightingAt(i / 10, L);
    assert.ok(l.sunIntensity >= 0 && l.fillIntensity >= 0 && l.earthshineIntensity >= 0);
  }
});

test("mixHex blends channel by channel", () => {
  assert.equal(mixHex(0x000000, 0xffffff, 0.5), 0x808080);
});
