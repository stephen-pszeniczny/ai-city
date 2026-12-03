// Tests for the rocket hover helpers: which rocket a ray crosses, and what the label says.
// Run: npm test.
import assert from "node:assert/strict";
import { test } from "node:test";

import type { BuildingId } from "../src/api.ts";
import type { Destination } from "../src/belt/traffic/trafficSchedule.ts";
import { hoverText, pickRocket } from "../src/belt/traffic/trafficHover.ts";

const v = (x: number, y: number, z: number) => ({ x, y, z });
const ray = { origin: v(0, 0, 0), dir: v(0, 0, 1) };

test("pickRocket gives the nearest sphere the ray crosses", () => {
  const flights = [
    { id: 1, at: v(0, 0, 30), radius: 1 },
    { id: 2, at: v(0.5, 0, 10), radius: 1 },
    { id: 3, at: v(0, 0, 20), radius: 1 },
  ];
  assert.equal(pickRocket(ray, flights), 2);
});

test("pickRocket gives null when the ray crosses none, or they are all behind it", () => {
  const flights = [
    { id: 1, at: v(5, 0, 10), radius: 1 },
    { id: 2, at: v(0, 0, -10), radius: 1 },
  ];
  assert.equal(pickRocket(ray, flights), null);
  assert.equal(pickRocket(ray, []), null);
});

test("pickRocket counts a grazing ray, and a ray starting inside a sphere", () => {
  assert.equal(pickRocket(ray, [{ id: 7, at: v(0.99, 0, 10), radius: 1 }]), 7);
  assert.equal(pickRocket(ray, [{ id: 8, at: v(0, 0.2, 0.1), radius: 1 }]), 8);
  assert.equal(pickRocket(ray, [{ id: 9, at: v(1.01, 0, 10), radius: 1 }]), null);
});

const names = { jobs: "Career Hub", mail: "Post Office" } as unknown as Record<BuildingId, string>;
const building = (id: string, home: boolean): Destination => ({
  kind: "building",
  id: id as BuildingId,
  home,
});

test("hoverText says only where the rocket is going", () => {
  assert.equal(hoverText(building("jobs", false), names), "To Career Hub");
  assert.equal(hoverText(building("mail", true), names), "Home to Post Office");
  assert.equal(hoverText({ kind: "outbound" }, names), "Outbound");
  assert.equal(hoverText({ kind: "station" }, names), "To the station");
});

test("hoverText says nothing for a building whose name has not loaded", () => {
  assert.equal(hoverText(building("gym", false), names), "");
  assert.equal(hoverText(building("gym", true), {} as Record<BuildingId, string>), "");
});
