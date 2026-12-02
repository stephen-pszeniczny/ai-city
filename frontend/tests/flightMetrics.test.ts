// Tests for the flight smoothness metrics. Run: npm test.
import assert from "node:assert/strict";
import { test } from "node:test";
import * as THREE from "three";

import type { Pose } from "../src/belt/flightPath.ts";
import { pathMetrics } from "../src/belt/flightMetrics.ts";

const pose = (x: number, yaw = 0): Pose => ({
  position: new THREE.Vector3(x, 0, 0),
  target: new THREE.Vector3(x + Math.cos(yaw), 0, Math.sin(yaw)),
});
const close = (a: number, b: number, tol: number) =>
  assert.ok(Math.abs(a - b) <= tol, `${a} not within ${tol} of ${b}`);
const ZEROS = {
  duration: 0,
  maxSpeed: 0,
  maxSpeedChange: 0,
  maxTurnRate: 0,
  maxTurnRateChange: 0,
  stopSeconds: 0,
};

test("straight constant-speed path", () => {
  const m = pathMetrics((t) => pose((t / 5) * 10), 5);
  close(m.maxSpeed, 2, 1e-6);
  close(m.maxSpeedChange, 0, 1e-6);
  close(m.maxTurnRate, 0, 1e-6);
  assert.equal(m.duration, 5);
});

test("a pause in the middle counts as stop seconds", () => {
  const m = pathMetrics((t) => pose(t < 2 ? t : t < 3 ? 2 : t - 1), 5);
  close(m.stopSeconds, 1, 0.05);
});

test("a steady yaw gives a steady turn rate", () => {
  const m = pathMetrics((t) => pose(0, t), 3);
  close(m.maxTurnRate, 1, 1e-3);
  close(m.maxTurnRateChange, 0, 1e-2);
});

test("a jump from still to 4 units/s is a speed change of about 240", () => {
  const m = pathMetrics((t) => pose(t < 1 ? 0 : (t - 1) * 4), 2);
  close(m.maxSpeedChange, 240, 1);
});

test("zero or invalid duration or fps returns zeros, never NaN", () => {
  const s = (t: number) => pose(t);
  assert.deepEqual(pathMetrics(s, 0), ZEROS);
  assert.deepEqual(pathMetrics(s, -1), ZEROS);
  assert.deepEqual(pathMetrics(s, Number.NaN), ZEROS);
  assert.deepEqual(pathMetrics(s, 3, 0), { ...ZEROS, duration: 3 });
  assert.deepEqual(pathMetrics(s, 3, Number.NaN), { ...ZEROS, duration: 3 });
});

test("non-finite samples are ignored", () => {
  const m = pathMetrics((t) => (t > 1 && t < 1.5 ? pose(Number.NaN) : pose(t * 2)), 3);
  for (const v of Object.values(m)) assert.ok(Number.isFinite(v));
  close(m.maxSpeed, 2, 1e-6);
  const all = pathMetrics(() => pose(Number.NaN), 3);
  assert.equal(all.maxSpeed, 0);
  assert.equal(all.maxTurnRate, 0);
});

test("a single-sample path returns zeros", () => {
  const m = pathMetrics((t) => pose(t), 0.001);
  assert.equal(m.maxSpeed, 0);
  assert.equal(m.maxSpeedChange, 0);
  assert.equal(m.maxTurnRate, 0);
  assert.equal(m.stopSeconds, 0);
});

test("a duration that is not a whole number of frames reads no false spike at the end", () => {
  // 2.51 s at 60 samples a second ends with a short last step (150.6 frames).
  const m = pathMetrics((t) => pose((t / 2.51) * 10), 2.51);
  close(m.maxSpeed, 10 / 2.51, 1e-6);
  close(m.maxSpeedChange, 0, 1e-6);
  const yaw = pathMetrics((t) => pose(0, t), 2.51);
  close(yaw.maxTurnRate, 1, 1e-3);
  close(yaw.maxTurnRateChange, 0, 1e-2);
});

test("a window measures only that stretch: a spike outside it is ignored", () => {
  // Still for 1 s, then 4 units/s: the jump at t = 1 is the only speed change.
  const path = (t: number) => pose(t < 1 ? 0 : (t - 1) * 4);
  const after = pathMetrics(path, 3, 60, { from: 1.5, to: 3 });
  close(after.maxSpeed, 4, 1e-6);
  close(after.maxSpeedChange, 0, 1e-6);
  close(after.stopSeconds, 0, 1e-9);
  const before = pathMetrics(path, 3, 60, { from: 0, to: 0.9 });
  close(before.maxSpeed, 0, 1e-9);
  close(before.stopSeconds, 0.9, 0.02);
  const across = pathMetrics(path, 3, 60, { from: 0.5, to: 1.5 });
  close(across.maxSpeedChange, 240, 1);
});

test("an empty or inverted window returns zeros", () => {
  const path = (t: number) => pose(t < 1 ? 0 : (t - 1) * 4);
  for (const w of [
    { from: 2, to: 2 },
    { from: 2, to: 1 },
    { from: 5, to: 6 },
    { from: Number.NaN, to: 2 },
  ]) {
    const m = pathMetrics(path, 3, 60, w);
    for (const [k, v] of Object.entries(m)) assert.equal(v, 0, `${k} for ${JSON.stringify(w)}`);
  }
});
