// Tests for which apps each building's desktop offers. Run: npm test.
import assert from "node:assert/strict";
import { test } from "node:test";

import { appsFor } from "../src/desktop/apps.ts";
import { ICON_NAMES } from "../src/ui/iconNames.ts";

const ALL = [
  "planner",
  "finance",
  "jobs",
  "career",
  "mail",
  "relationships",
  "projects",
  "gym",
  "library",
] as const;

test("Mission Control: To-do, Daily plan, Sunday check-in and Grocery list are ready; Projects comes later", () => {
  assert.deepEqual(
    appsFor("planner").map((a) => [a.id, a.name, a.ready]),
    [
      ["todo", "To-do", true],
      ["plan", "Daily plan", true],
      ["checkin", "Sunday check-in", true],
      ["grocery", "Grocery list", true],
      ["projects", "Projects", false],
    ],
  );
});

test("The Vault: Income first (it opens first), then Side work and Statements", () => {
  assert.deepEqual(
    appsFor("finance").map((a) => [a.id, a.name, a.ready]),
    [
      ["income", "Income", true],
      ["sidework", "Side work", true],
      ["statements", "Statements", true],
    ],
  );
});

test("Opportunity Office: Platforms first (it opens first), then Log", () => {
  assert.deepEqual(
    appsFor("jobs").map((a) => [a.id, a.name, a.ready]),
    [
      ["platforms", "Platforms", true],
      ["log", "Log", true],
    ],
  );
});

test("Flight School opens on Skills, and all six apps are ready", () => {
  assert.deepEqual(
    appsFor("career").map((a) => [a.id, a.name, a.ready]),
    [
      ["skills", "Skills", true],
      ["monthly", "Monthly log", true],
      ["competencies", "Competencies", true],
      ["archive", "Archive", true],
      ["resume", "Resume", true],
      ["study", "Study", true],
    ],
  );
});

test("every other building shows one under-construction app, not ready", () => {
  for (const id of ALL.filter((b) => !["planner", "finance", "jobs", "career"].includes(b))) {
    assert.deepEqual(
      appsFor(id),
      [{ id: "construction", name: "Under construction", ready: false, icon: "construction" }],
      id,
    );
  }
});

test("every building offers at least one app", () => {
  for (const id of ALL) assert.ok(appsFor(id).length >= 1, id);
});

test("every app on every building has an icon from the set", () => {
  for (const id of ["planner", "finance", "jobs", "career", "mail"] as const) {
    for (const app of appsFor(id)) assert.ok(ICON_NAMES.includes(app.icon), `${id}/${app.id} icon ${app.icon}`);
  }
});
