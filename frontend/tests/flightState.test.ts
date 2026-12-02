// Tests for the flight-state store: notifying listeners, and the screen guard.
// Run: npm test.
import assert from "node:assert/strict";
import { test } from "node:test";

import { blocksScreenOpen, flightState } from "../src/belt/flightState.ts";

test("subscribers hear a flight start and end once each, and can unsubscribe", () => {
  flightState.end();
  let calls = 0;
  const off = flightState.subscribe(() => calls++);
  flightState.start();
  flightState.start(); // already flying: no change
  assert.equal(calls, 1);
  flightState.end();
  assert.equal(calls, 2);
  flightState.end();
  assert.equal(calls, 2);
  off();
  flightState.start();
  assert.equal(calls, 2);
  flightState.end();
});

test("the computer screen can't be opened mid-flight, but other views can", () => {
  assert.equal(blocksScreenOpen({ flying: true, to: { level: "screen" } }), true);
  assert.equal(blocksScreenOpen({ flying: false, to: { level: "screen" } }), false);
  assert.equal(blocksScreenOpen({ flying: true, to: { level: "building" } }), false);
  assert.equal(blocksScreenOpen({ flying: true, to: { level: "belt" } }), false);
});
