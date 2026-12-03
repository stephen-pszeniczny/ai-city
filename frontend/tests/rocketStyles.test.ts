// Tests for the rocket styles. Run: npm test.
import assert from "node:assert/strict";
import { test } from "node:test";

import { ASTEROIDS } from "../src/belt/space/orbit.ts";
import { LOOK } from "../src/belt/look.ts";
import {
  AMBIENT_STYLES,
  DATA_STYLE,
  ROCKET_STYLES,
  silhouetteKey,
} from "../src/belt/traffic/rocketStyles.ts";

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
  for (const s of all) assert.ok(s.length >= 1.5 && s.length <= 3.2, String(s.length));
});

// The lengths before the 1.25 scale (owner: rockets about a quarter bigger). Capped near 3.2
// so the biggest stays well under the shuttle.
const OLD_LENGTH = {
  jobs: 2.4,
  mail: 1.4,
  gym: 2.2,
  projects: 2.6,
  relationships: 1.6,
  career: 1.9,
  library: 2.0,
} as const;
test("every asteroid rocket is 1.25 times its old length (capped at 3.2)", () => {
  for (const [id, old] of Object.entries(OLD_LENGTH)) {
    const want = Math.min(old * 1.25, 3.2);
    const got = (ROCKET_STYLES as Record<string, { length: number }>)[id]!.length;
    assert.ok(Math.abs(got - want) < 0.01, `${id} ${got} vs ${want}`);
  }
});
test("the ambient and data rockets grew 1.25 times too", () => {
  const old = [1.8, 1.3, 1.5, 2.1];
  AMBIENT_STYLES.forEach((s, i) => assert.ok(Math.abs(s.length - old[i]! * 1.25) < 0.01));
  assert.ok(Math.abs(DATA_STYLE.length - 1.7 * 1.25) < 0.01);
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

test("no two asteroid styles share a silhouette", () => {
  const keys = Object.values(ROCKET_STYLES).map(silhouetteKey);
  assert.equal(new Set(keys).size, keys.length, keys.join(", "));
});

test("only the data rocket glows", () => {
  assert.equal(DATA_STYLE.glow, true);
  for (const s of [...Object.values(ROCKET_STYLES), ...AMBIENT_STYLES]) assert.equal(s.glow, false);
});
