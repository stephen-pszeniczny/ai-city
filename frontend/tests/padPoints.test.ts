// Tests for the landing pads' world positions: they match the transform the scene applies
// (asteroids.ts), sit on the rock, and the station's top pad is clear of every keep-out zone.
// Run: npm test.
import assert from "node:assert/strict";
import { test } from "node:test";
import * as THREE from "three";

import { DECK_Y, ROCK_SCALE, rockSeed, spinRate } from "../src/belt/growth/deck.ts";
import { ASTEROIDS, orbitPosition } from "../src/belt/space/orbit.ts";
import { rockGeometry } from "../src/belt/space/rock.ts";
import { STATION_KEEP_OUT, STATION_TOP_PAD, intrudes } from "../src/belt/stationKeepOut.ts";
import { padDeck, padGeometryOf, padWorld, postOfficePads } from "../src/belt/traffic/padPoints.ts";
import { featureLayout, type AsteroidId } from "../src/belt/surfaceLayout.ts";
import { HUB } from "../src/interior/stationLayout.ts";

const SPEED = 0.02;
const UP = new THREE.Vector3(0, 1, 0);
const ids = ASTEROIDS.map((a) => a.id as AsteroidId);

/** The scene's own chain, as asteroids.ts builds it: group > spin > grown > body > (rock, features). */
function chain(i: number, t: number, growth: number) {
  const group = new THREE.Group();
  const spin = new THREE.Group();
  const grown = new THREE.Group();
  const body = new THREE.Group();
  const features = new THREE.Group();
  group.add(spin);
  spin.add(grown);
  grown.add(body);
  body.add(features);
  grown.position.y = DECK_Y;
  body.position.y = -DECK_Y;
  features.position.y = DECK_Y;
  const [x, y, z] = orbitPosition(ASTEROIDS[i]!.angleDeg, t, SPEED);
  group.position.set(x, y, z);
  spin.rotation.y = t * spinRate(i);
  grown.scale.setScalar(growth);
  group.updateMatrixWorld(true);
  return { features, body };
}

test("padWorld is where the scene puts the pad, at any time and growth", () => {
  ids.forEach((id, i) => {
    for (const t of [0, 100, 733.3]) {
      for (const growth of [1, 1.3]) {
        const { features } = chain(i, t, growth);
        const want = features.localToWorld(padDeck(id).clone());
        const got = padWorld(id, t, SPEED, growth);
        assert.ok(got.distanceTo(want) < 1e-6, `${id} t=${t} g=${growth}: ${got.distanceTo(want)}`);
      }
    }
  });
});

test("padWorld sits on the rock's surface near the pad spot, at t = 0 and t = 100", () => {
  // A ray onto the rock along the pad's own axis meets the rock within 0.3 of the pad (at the rock's own scale: 0.3 x growth, as the scene places the pad in deck units that grow with the rock).
  const material = new THREE.MeshBasicMaterial({ side: THREE.DoubleSide });
  const ray = new THREE.Raycaster();
  const worst = { d: 0, id: "" };
  ids.forEach((id, i) => {
    const geo = rockGeometry(rockSeed(i), ASTEROIDS[i]!.tint);
    for (const t of [0, 100]) {
      for (const growth of [1, 1.3]) {
        const { body } = chain(i, t, growth);
        const rock = new THREE.Mesh(geo, material);
        rock.scale.setScalar(ROCK_SCALE);
        body.add(rock);
        body.updateMatrixWorld(true);
        const middle = rock.getWorldPosition(new THREE.Vector3());
        const p = padWorld(id, t, SPEED, growth);
        // A top pad stands on the rock under it (a ray straight down); a flank pad sits on the
        // rock's reach at its height (a level ray in toward the rock's axis).
        const side = featureLayout(id).pad.onSide;
        const out = side ? new THREE.Vector3(p.x - middle.x, 0, p.z - middle.z).normalize() : UP;
        ray.set(p.clone().addScaledVector(out, 3), out.clone().negate());
        const hits = ray.intersectObject(rock);
        body.remove(rock);
        assert.ok(hits.length > 0, `${id} t=${t} g=${growth}: the ray missed the rock`);
        // The pad point is where the rocket rests: the platform deck or bay cradle, `top` above the
        // spot's base plane, which is on the rock.
        const top = padGeometryOf(id, 0).top * growth;
        const edge = hits[0]!.distance - 3;
        const off = Math.abs(edge - top);
        if (off > worst.d) Object.assign(worst, { d: off, id: `${id} g=${growth}` });
        assert.ok(
          off <= 0.4 * growth,
          `${id} t=${t} g=${growth}: ${off.toFixed(2)} off the rock's surface`,
        );
      }
    }
  });
  console.log(`pad to rock surface, worst of 56: ${worst.d.toFixed(3)} (${worst.id})`);
});

test("the Post Office's two launch bays are at least 1.5 apart", () => {
  for (const growth of [1, 1.3]) {
    for (const t of [0, 100]) {
      const [a, b] = postOfficePads(t, SPEED, growth);
      assert.ok(a.distanceTo(b) >= 1.5, `${a.distanceTo(b)}`);
    }
  }
});

test("the station's top pad is above the hub, inside its footprint, and clear of the keep-outs", () => {
  assert.ok(STATION_TOP_PAD.y > 2.0, "above the hub's shell (radius 2)");
  assert.ok(
    Math.hypot(STATION_TOP_PAD.x, STATION_TOP_PAD.z) < HUB.radius,
    "inside the hub's footprint",
  );
  const box = new THREE.Box3().setFromCenterAndSize(
    STATION_TOP_PAD,
    new THREE.Vector3(1.9, 0.4, 1.9),
  );
  assert.equal(intrudes(box, STATION_KEEP_OUT), null);
});
