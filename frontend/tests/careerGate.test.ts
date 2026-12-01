// What Flight School's gate shows. Run: npm test.
import assert from "node:assert/strict";
import { test } from "node:test";

import { gateView } from "../src/career/gateView.ts";

test("with no mode yet: opening while asking, the error note if asking failed", () => {
  for (const unlocked of [false, true]) {
    assert.equal(gateView({ status: "pending", data: undefined }, unlocked), "opening");
    assert.equal(gateView({ status: "error", data: undefined }, unlocked), "error");
  }
});

test("a failed refetch keeps the screen up on the last known mode", () => {
  assert.equal(gateView({ status: "error", data: "sample" }, false), "open");
  assert.equal(gateView({ status: "error", data: "personal" }, true), "open");
});

test("Personal without a key is locked, even when the latest refetch failed", () => {
  assert.equal(gateView({ status: "success", data: "personal" }, false), "locked");
  assert.equal(gateView({ status: "error", data: "personal" }, false), "locked");
});

test("Sample needs no key, and Personal opens with one", () => {
  assert.equal(gateView({ status: "success", data: "sample" }, false), "open");
  assert.equal(gateView({ status: "success", data: "personal" }, true), "open");
});
