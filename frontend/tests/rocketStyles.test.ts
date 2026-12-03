// Tests for the rocket styles. Run: npm test.
import assert from "node:assert/strict";
import { test } from "node:test";

import { ASTEROIDS } from "../src/belt/space/orbit.ts";
import { LOOK } from "../src/belt/look.ts";
import { AMBIENT_STYLES, DATA_STYLE, ROCKET_STYLES } from "../src/belt/traffic/rocketStyles.ts";

const asteroids = ASTEROIDS.map((a) => a.id);

test("every asteroid has a style, tinted like the asteroid", () => {
  assert.equal(Object.keys(ROCKET_STYLES).length, 7);
  for (const a of ASTEROIDS) {
    const style = (ROCKET_STYLES as Record<string, typeof DATA_STYLE | undefined>)[a.id];
    assert.ok(style, a.id);
    assert.equal(style.tint, a.tint);
  }
});

test("no two asteroid styles are equal", () => {
  const seen = new Set(asteroids.map((id) => JSON.stringify((ROCKET_STYLES as never)[id])));
  assert.equal(seen.size, asteroids.length);
});

test("every length reads smaller than the 3.5 notification shuttle", () => {
  const all = [...Object.values(ROCKET_STYLES), ...AMBIENT_STYLES, DATA_STYLE];
  for (const s of all) assert.ok(s.length >= 1.2 && s.length <= 2.6, String(s.length));
});

test("there are at least four ambient styles, all different", () => {
  assert.ok(AMBIENT_STYLES.length >= 4);
  assert.equal(new Set(AMBIENT_STYLES.map((s) => JSON.stringify(s))).size, AMBIENT_STYLES.length);
});

test("the data rocket is cyan and unlike every other style", () => {
  assert.equal(DATA_STYLE.tint, LOOK.traffic.dataColor);
  const others = [...Object.values(ROCKET_STYLES), ...AMBIENT_STYLES].map((s) => JSON.stringify(s));
  assert.ok(!others.includes(JSON.stringify(DATA_STYLE)));
});
