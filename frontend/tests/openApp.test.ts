// Tests for switching apps from inside a panel (e.g. "Open check-in"). Run: npm test.
import assert from "node:assert/strict";
import { test } from "node:test";

import { appExists, mayLeaveApp } from "../src/desktop/openApp.ts";
import { isDirty, setDirty } from "../src/leaveGuard.ts";

const APPS = [
  { id: "todo", ready: true },
  { id: "checkin", ready: true },
  { id: "projects", ready: false },
];

test("a ready app on this computer can be opened", () => {
  assert.equal(appExists(APPS, "checkin"), true);
});

test("an app not yet built, or not on this computer, can't", () => {
  assert.equal(appExists(APPS, "projects"), false);
  assert.equal(appExists(APPS, "income"), false);
});

test("switching apps with unsaved changes asks first", () => {
  setDirty(true);
  assert.equal(
    mayLeaveApp("monthly", "todo", () => false),
    false,
  );
  assert.equal(isDirty(), true);
  assert.equal(
    mayLeaveApp("monthly", "todo", () => true),
    true,
  );
  assert.equal(isDirty(), false);
});

test("choosing the app already open asks nothing and keeps the warning", () => {
  setDirty(true);
  const ask = () => assert.fail("asked");
  assert.equal(mayLeaveApp("monthly", "monthly", ask), true);
  assert.equal(isDirty(), true);
  setDirty(false);
});
