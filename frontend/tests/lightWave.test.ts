// Tests for the city-light wave: when each light switches on as night arrives. Run: npm test.
import assert from "node:assert/strict";
import { test } from "node:test";

import { LOOK } from "../src/belt/look.ts";
import { EARTH_SURFACE_FRAGMENT } from "../src/belt/space/earthShader.ts";
import { lightOnAt } from "../src/belt/space/lightWave.ts";

const wave = LOOK.earth.lightWave;

test("every light is on by full night", () => {
  for (const j of [0, 0.5, 1])
    for (const b of [0, 0.5, 1]) assert.ok(lightOnAt(j, b, wave) + wave.edge <= 1);
});
test("lights are spread out, not all at once", () => {
  assert.ok(lightOnAt(1, 0.2, wave) - lightOnAt(0, 0.2, wave) >= 0.4);
});
test("bright cities come on earlier than dim ones with the same jitter", () => {
  assert.ok(lightOnAt(0.5, 1, wave) < lightOnAt(0.5, 0.1, wave));
});
test("never below zero (no light on in full day)", () => {
  assert.ok(lightOnAt(0, 1, wave) > 0);
});
test("the shader uses the same rule", () => {
  for (const u of ["waveSpread", "megacityLead", "waveEdge", "waveFloor", "waveCell"])
    assert.match(EARTH_SURFACE_FRAGMENT, new RegExp(`uniform float ${u}`));
  assert.match(EARTH_SURFACE_FRAGMENT, /uniform vec2 lightMapSize/);
  assert.ok(EARTH_SURFACE_FRAGMENT.includes("waveFloor + jitter * waveSpread - bright * megacityLead"));
  assert.ok(EARTH_SURFACE_FRAGMENT.includes("waveFloor, 1.0 - waveEdge"));
  assert.ok(EARTH_SURFACE_FRAGMENT.includes("smoothstep(onAt, onAt + waveEdge, 1.0 - dayAmt)"));
});
