// Tests for the asteroid rock's shape, veins and colours. Run: npm test.
import assert from "node:assert/strict";
import { test } from "node:test";

import * as THREE from "three";

import { DECK_CENTRE_Y, DECK_R, ROCK_SCALE } from "../src/belt/growth/deck.ts";
import { rockGeometry } from "../src/belt/space/rock.ts";
import { arraysToGeometry, geometryToArrays } from "../src/belt/space/stored.ts";

const TINTS = ["#41c9d6", "#ffb547", "#ff5d6c", "#ff7a45", "#ff7ab8", "#9b7bff", "#55d39a"];
const seedOf = (i: number) => i * 3.7 + 1.3; // as asteroids.ts does
const SHIPYARD = 3;
const DECK = DECK_R / ROCK_SCALE; // deck radius in unit-rock space

// The old rock's bounding boxes, recorded before the shape change:
// [minX, minY, minZ, maxX, maxY, maxZ] per asteroid, and the height of its flat top.
const OLD_BOX = [
  [-1.5015, -0.8786, -1.2515, 1.4748, 0.4342, 1.3362],
  [-1.4999, -0.9464, -1.2916, 1.4904, 0.4426, 1.2099],
  [-1.3507, -0.914, -1.2352, 1.4102, 0.4424, 1.2148],
  [-1.369, -0.9314, -1.2806, 1.4023, 0.4416, 1.2881],
  [-1.4177, -0.9693, -1.1858, 1.3828, 0.4437, 1.2448],
  [-1.4043, -0.8829, -1.3465, 1.4978, 0.4433, 1.3208],
  [-1.4598, -0.8224, -1.234, 1.4465, 0.444, 1.1852],
];

const rocks = TINTS.map((t, i) => rockGeometry(seedOf(i), t));

/** Vertices of the upper surface (not the underside) as [x, y, z]. */
function upper(g: THREE.BufferGeometry): [number, number, number][] {
  const p = g.attributes.position;
  const out: [number, number, number][] = [];
  for (let i = 0; i < p.count; i++)
    if (p.getY(i) > 0.15) out.push([p.getX(i), p.getY(i), p.getZ(i)]);
  return out;
}

test("the top inside the deck circle is flat within 0.01, at the deck bottom", () => {
  rocks.forEach((g, i) => {
    const ys = upper(g)
      .filter(([x, , z]) => Math.hypot(x, z) <= DECK)
      .map((v) => v[1]);
    assert.ok(ys.length > 100, `rock ${i} has vertices on the deck circle`);
    assert.ok(Math.max(...ys) - Math.min(...ys) < 0.01, `rock ${i} flat`);
    // The flat circle meets the deck's bottom (the deck is 0.32 thick), so its windowed side shows.
    const bottom = (DECK_CENTRE_Y - 0.16) / ROCK_SCALE;
    assert.ok(Math.abs(Math.min(...ys) - bottom) < 0.01, `rock ${i} height`);
    assert.ok(
      Math.max(...ys) < bottom + 1e-6 && Math.max(...ys) > bottom - 0.01,
      `rock ${i} flush`,
    );
  });
});

test("outside the deck circle the top falls away smoothly (no step, no crease)", () => {
  // deckBlend falls 0.125 per 0.05 radii at its steepest; the cap (the flat top at
  // the deck bottom, lowered by DOME_DROP 0.3 of its height) drops gently over it,
  // so a ring-to-ring limit of 1.0 and a step limit of 0.14 per 0.05 cell leave
  // room for the fine terrain only.
  const CELL = 0.05;
  rocks.forEach((g, i) => {
    const cells = new Map<string, number>();
    for (const [x, y, z] of upper(g)) {
      const k = `${Math.round(x / CELL)}:${Math.round(z / CELL)}`;
      cells.set(k, Math.max(cells.get(k) ?? -9, y));
    }
    let worst = 0;
    for (const [k, y] of cells) {
      const [a, b] = k.split(":").map(Number);
      for (const [da, db] of [
        [1, 0],
        [0, 1],
      ]) {
        const n = cells.get(`${a + da}:${b + db}`);
        if (n === undefined) continue;
        if (Math.hypot(a * CELL, b * CELL) < DECK * 0.5) continue;
        if (Math.hypot(a * CELL, b * CELL) > 1.0) continue; // the shoulder and dome; past it is the rock's flank
        worst = Math.max(worst, Math.abs(n - y));
      }
    }
    assert.ok(worst < 0.14, `rock ${i} neighbour step ${worst.toFixed(3)}`);

    // Mean top height per ring: slope between rings stays under 1.0.
    const ring = new Map<number, { s: number; n: number }>();
    for (const [x, y, z] of upper(g)) {
      const r = Math.hypot(x, z);
      if (r > 1.0) continue;
      const k = Math.floor(r / CELL);
      const e = ring.get(k) ?? { s: 0, n: 0 };
      e.s += y;
      e.n++;
      ring.set(k, e);
    }
    const mean = (k: number) => ring.get(k)!.s / ring.get(k)!.n;
    let slope = 0;
    for (let k = 0; k < 19; k++) slope = Math.max(slope, Math.abs(mean(k + 1) - mean(k)) / CELL);
    assert.ok(slope < 1.0, `rock ${i} shoulder slope ${slope.toFixed(2)}`);
    // And it really does round off: the dome has dropped well below the deck by the rim.
    const drop = mean(0) - mean(18);
    // A gentler dome (DOME_DROP 0.3) from a lower flat top, so a smaller fall than before.
    assert.ok(drop > 0.05, `rock ${i} falls away ${drop.toFixed(3)}`);
  });
});

test("vein attribute: 0..1, 1 to 12 percent strong, none on the deck circle", () => {
  rocks.forEach((g, i) => {
    const v = g.getAttribute("vein");
    assert.ok(v, `rock ${i} has vein`);
    assert.equal(v.count, g.attributes.position.count);
    let strong = 0;
    for (let k = 0; k < v.count; k++) {
      const a = v.getX(k);
      assert.ok(a >= 0 && a <= 1, `vein ${a} in range`);
      if (a > 0.5) strong++;
      const x = g.attributes.position.getX(k);
      const y = g.attributes.position.getY(k);
      const z = g.attributes.position.getZ(k);
      if (y > 0.15 && Math.hypot(x, z) <= DECK) assert.equal(a, 0, "no vein on the deck circle");
    }
    const share = strong / v.count;
    assert.ok(share >= 0.01 && share <= 0.12, `rock ${i} strong share ${share.toFixed(3)}`);
  });
});

test("colours are finite; the Shipyard rock is vivid orange, not dark brown", () => {
  rocks.forEach((g, i) => {
    const c = g.getAttribute("color");
    for (let k = 0; k < c.array.length; k++)
      assert.ok(Number.isFinite(c.array[k]), `rock ${i} colour`);
  });
  const c = rocks[SHIPYARD].getAttribute("color");
  const avg = new THREE.Color(0, 0, 0);
  for (let k = 0; k < c.count; k++)
    ((avg.r += c.getX(k)), (avg.g += c.getY(k)), (avg.b += c.getZ(k)));
  avg.multiplyScalar(1 / c.count);
  const hsl = { h: 0, s: 0, l: 0 };
  avg.getHSL(hsl, THREE.SRGBColorSpace); // as it looks, not in linear light
  const hue = hsl.h * 360;
  assert.ok(hue >= 18 && hue <= 35, `hue ${hue.toFixed(0)} orange, not rust or red`);
  assert.ok(hsl.l >= 0.42, `lightness ${hsl.l.toFixed(2)} not dark brown`);
  assert.ok(hsl.s >= 0.7, `saturation ${hsl.s.toFixed(2)} vivid`);
});

test("the bounding box stays within 10 percent of the old rock's", () => {
  rocks.forEach((g, i) => {
    g.computeBoundingBox();
    const b = g.boundingBox!;
    const now = [b.min.x, b.min.y, b.min.z, b.max.x, b.max.y, b.max.z];
    now.forEach((v, k) => {
      // maxY: the flat top now sits at the deck's bottom (about 15 percent lower) so the deck's windows show.
      if (k === 4) return;
      const old = OLD_BOX[i][k];
      assert.ok(Math.abs(v - old) <= Math.abs(old) * 0.1, `rock ${i} edge ${k}: ${v} vs ${old}`);
    });
  });
});

test("the stored round trip keeps the vein attribute", () => {
  const g = rocks[SHIPYARD];
  const back = arraysToGeometry(geometryToArrays(g));
  const a = g.getAttribute("vein");
  const b = back.getAttribute("vein");
  assert.ok(b, "restored rock has vein");
  assert.equal(b.count, a.count);
  for (let k = 0; k < a.count; k += 37) assert.equal(b.getX(k), a.getX(k));
});

test("geometryToArrays copes with geometry that has no vein attribute", () => {
  const g = rocks[SHIPYARD].clone();
  g.deleteAttribute("vein");
  const a = geometryToArrays(g);
  assert.equal(a.vein.length, g.attributes.position.count);
  assert.ok(a.vein.every((x) => x === 0));
});
