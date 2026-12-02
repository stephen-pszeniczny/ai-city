// Tests for the nested corner radius rule. Run: npm test.
import assert from "node:assert/strict";
import { test } from "node:test";

import { innerRadius, outerRadius } from "../src/ui/radius.ts";

test("outer radius is inner radius plus padding", () => {
  assert.equal(outerRadius(8, 4), 12);
});

test("inner radius is outer radius minus padding", () => {
  assert.equal(innerRadius(12, 4), 8);
});

test("inner radius never goes below zero", () => {
  assert.equal(innerRadius(2, 4), 0);
});

test("negative padding is rejected", () => {
  assert.throws(() => innerRadius(12, -1), RangeError);
  assert.throws(() => outerRadius(8, -1), RangeError);
});
