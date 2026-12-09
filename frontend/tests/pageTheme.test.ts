// Tests for each computer page's accent, aurora and bar tone. Run: npm test.
import assert from "node:assert/strict";
import { test } from "node:test";

import { pageTheme } from "../src/desktop/pageTheme.ts";

const ALL = ["planner", "finance", "jobs", "career", "mail", "relationships", "projects", "gym", "library"] as const;

test("every building has a hex accent that is never pure white", () => {
  for (const id of ALL) {
    const t = pageTheme(id);
    assert.match(t.accent, /^#[0-9a-f]{6}$/i, id);
    assert.notEqual(t.accent.toLowerCase(), "#ffffff", id);
  }
});
test("the aurora is built from the building's accent", () => {
  for (const id of ALL) assert.ok(pageTheme(id).aurora.includes(pageTheme(id).accent), id);
});
test("the built buildings look different from each other", () => {
  assert.equal(new Set(["planner", "finance", "jobs", "career"].map((id) => pageTheme(id as never).accent)).size, 4);
});
test("Mission Control keeps its readable blue accent", () => assert.equal(pageTheme("planner").accent, "#9db8ff"));
test("the Vault's bars are gold and everyone else's blue", () => {
  assert.equal(pageTheme("finance").bar, "gold");
  for (const id of ALL.filter((i) => i !== "finance")) assert.equal(pageTheme(id).bar, "blue", id);
});
