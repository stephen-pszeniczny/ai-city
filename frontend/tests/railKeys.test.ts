// Tests for the computer page's rail rules. Run: npm test.
import assert from "node:assert/strict";
import { test } from "node:test";
import { readFileSync } from "node:fs";

import { appsFor } from "../src/desktop/apps.ts";
import { mayLeaveApp } from "../src/desktop/openApp.ts";
import {
  appForKey,
  deskViewLeft,
  railGroups,
  railWidth,
  shortcutLabel,
} from "../src/desktop/railKeys.ts";
import { setDirty } from "../src/leaveGuard.ts";

const apps = appsFor("planner"); // 4 ready + Projects (later)

test("ready apps come first, later apps are grouped", () => {
  const g = railGroups(apps);
  assert.deepEqual(g.now.map((a) => a.id), ["todo", "plan", "checkin", "grocery"]);
  assert.deepEqual(g.later.map((a) => a.id), ["projects"]);
});
test("shortcuts are 1 to 9", () => {
  assert.equal(shortcutLabel(0), "1");
  assert.equal(shortcutLabel(8), "9");
  assert.equal(shortcutLabel(9), null);
});
const k = (key: string, extra = {}) => ({ key, metaKey: false, ctrlKey: false, altKey: false, inTextField: false, ...extra });
test("a number key opens that ready app", () => assert.equal(appForKey(k("2"), apps), "plan"));
test("digits typed in a text field never switch apps", () => assert.equal(appForKey(k("2", { inTextField: true }), apps), null));
test("number keys with a modifier are left to the browser", () => {
  for (const m of ["metaKey", "ctrlKey", "altKey"]) assert.equal(appForKey(k("1", { [m]: true }), apps), null);
});
test("a number past the ready apps does nothing", () => assert.equal(appForKey(k("5"), apps), null));
test("other keys do nothing", () => assert.equal(appForKey(k("a"), apps), null));
test("rail width follows the look settings", () => {
  assert.equal(railWidth(false), 64);
  assert.equal(railWidth(true), 248);
});
test("rail switching asks before leaving unsaved changes", () => {
  setDirty(true);
  assert.equal(mayLeaveApp("todo", "plan", () => false), false);
  setDirty(false);
});

test("the Desk view button sits just right of the rail, open or closed", () => {
  assert.equal(deskViewLeft(false), 96);
  assert.equal(deskViewLeft(true), 280);
});

const css = (name: string) => readFileSync(new URL(`../src/desktop/${name}`, import.meta.url), "utf8");
/** The first block of CSS rules for a selector written at the start of a line. */
const rule = (sheet: string, selector: string) =>
  sheet.split(`\n${selector} {`)[1]!.split("}")[0]!;

test("the snow scene passes behind the Desk view button", () => {
  const z = (text: string) => Number(/z-index:\s*(\d+)/.exec(text)![1]);
  const button = z(rule(css("screenPage.css"), ".page__deskview"));
  const snow = [...css("snow/snow.css").matchAll(/z-index:\s*(\d+)/g)];
  const snowman = [...css("snow/snowman.css").matchAll(/z-index:\s*(\d+)/g)];
  for (const [, other] of [...snow, ...snowman]) assert.ok(button > Number(other), `over ${other}`);
});

test("the Desk view button slides in step with the rail", () => {
  const curve = /cubic-bezier\([^)]*\)/;
  const rail = curve.exec(rule(css("rail.css"), ".rail"))![0];
  assert.equal(curve.exec(rule(css("screenPage.css"), ".page__deskview"))?.[0], rail);
});
