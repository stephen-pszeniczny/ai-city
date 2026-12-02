// Tests for Earth's pure surface functions (land, coasts, city lights, clouds).
import assert from "node:assert/strict";
import { test } from "node:test";

import {
  cityLight,
  cloudDensity,
  dayColor,
  terrain,
  textureWidth,
} from "../src/belt/space/earthSurface.ts";

function grid(step: number) {
  const pts: { lat: number; lon: number; t: ReturnType<typeof terrain> }[] = [];
  for (let lat = -90; lat <= 90; lat += step) {
    for (let lon = -180; lon <= 180; lon += step) pts.push({ lat, lon, t: terrain(lat, lon) });
  }
  return pts;
}

test("terrain and cityLight are deterministic", () => {
  for (const [lat, lon] of [
    [10, 20],
    [-45.5, 133.25],
    [60, -120],
  ] as const) {
    assert.deepEqual(terrain(lat, lon), terrain(lat, lon));
    assert.equal(cityLight(lat, lon, terrain(lat, lon)), cityLight(lat, lon, terrain(lat, lon)));
    assert.equal(cloudDensity(lat, lon, 5), cloudDensity(lat, lon, 5));
  }
});

test("land share is between 25 and 40 percent", () => {
  const pts = grid(2);
  const share = pts.filter((p) => p.t.land).length / pts.length;
  assert.ok(share > 0.25 && share < 0.4, `land share ${share}`);
});

test("cityLight is 0 over ocean and ice, and lights at least 3 percent of land", () => {
  const pts = grid(2);
  let land = 0;
  let lit = 0;
  for (const p of pts) {
    const c = cityLight(p.lat, p.lon, p.t);
    assert.ok(c >= 0 && c <= 1, `cityLight ${c}`);
    if (!p.t.land || p.t.ice) assert.equal(c, 0, `lit ocean/ice at ${p.lat},${p.lon}`);
    else {
      land++;
      if (c > 0) lit++;
    }
  }
  assert.ok(lit / land >= 0.03, `lit share ${lit / land}`);
});

test("shallow water is near coasts and zero far from land", () => {
  const pts = grid(2);
  const at = new Map(pts.map((p) => [`${p.lat},${p.lon}`, p]));
  let nearCoast = 0;
  let nearCoastShallow = 0;
  for (const p of pts) {
    if (p.t.land) assert.equal(p.t.shallow, 0);
    assert.ok(p.t.shallow >= 0 && p.t.shallow <= 1);
    if (p.t.land) continue;
    const next = at.get(`${p.lat},${p.lon + 2}`);
    if (next?.t.land && !next.t.ice) {
      nearCoast++;
      if (p.t.shallow > 0) nearCoastShallow++;
    }
    let far = true;
    for (let dl = -20; dl <= 20 && far; dl += 2) {
      for (let dn = -20; dn <= 20; dn += 2) {
        const q = at.get(`${p.lat + dl},${p.lon + dn}`);
        if (q?.t.land) {
          far = false;
          break;
        }
      }
    }
    if (far) assert.equal(p.t.shallow, 0, `shallow far from land at ${p.lat},${p.lon}`);
  }
  assert.ok(nearCoast > 20, "there are coasts");
  assert.ok(nearCoastShallow / nearCoast > 0.9, `${nearCoastShallow}/${nearCoast}`);
});

test("elevation is finite and the poles are ice", () => {
  for (const p of grid(5)) assert.ok(Number.isFinite(p.t.elevation));
  for (const lon of [-180, -90, 0, 90, 180]) {
    assert.equal(terrain(90, lon).ice, true);
    assert.equal(terrain(-90, lon).ice, true);
  }
});

test("cloud density stays between 0 and 1 and drifts with time", () => {
  let moved = false;
  for (const p of grid(6)) {
    for (const t of [0, 100, 1e5]) {
      const c = cloudDensity(p.lat, p.lon, t);
      assert.ok(c >= 0 && c <= 1, `cloud ${c}`);
    }
    if (cloudDensity(p.lat, p.lon, 0) !== cloudDensity(p.lat, p.lon, 1000)) moved = true;
  }
  assert.ok(moved);
});

test("all outputs are finite at the extremes", () => {
  for (const lat of [-90, 90]) {
    for (const lon of [-180, 180]) {
      const t = terrain(lat, lon);
      assert.ok(Number.isFinite(t.elevation) && Number.isFinite(t.shallow));
      assert.ok(Number.isFinite(cityLight(lat, lon, t)));
      assert.ok(Number.isFinite(cloudDensity(lat, lon, 0)));
      assert.ok(dayColor(lat, lon, t).every(Number.isFinite));
    }
  }
});

test("day colours are valid and the texture width keeps a 2:1 friendly size", () => {
  for (const p of grid(10)) {
    for (const v of dayColor(p.lat, p.lon, p.t)) assert.ok(v >= 0 && v <= 255);
  }
  assert.equal(textureWidth(1, 1), 1536);
  assert.equal(textureWidth(1, 0.6) % 64, 0);
  assert.ok(textureWidth(1, 0.6) < 1536);
  assert.ok(textureWidth(0.01, 0.6) >= 512);
});
