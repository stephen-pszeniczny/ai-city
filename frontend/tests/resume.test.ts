// Tests for the Resume app's rules. All data is made up. Run: npm test.
import assert from "node:assert/strict";
import { test } from "node:test";

import type { ResumeView } from "../src/api.ts";
import {
  changedTitle,
  changeLine,
  headerText,
  mayStillSave,
  platformChips,
  sectionChips,
  sectionTitle,
  versionsChip,
} from "../src/career/resume/resumeView.ts";

const section = (over: Partial<ResumeView["sections"][number]> = {}) => ({
  title: "Skills",
  header: false,
  items: 4,
  added: 0,
  ...over,
});

test("the header splits the label's version from its month", () => {
  assert.equal(headerText({ label: "v3 Oct 2031" }), "v3 · Oct 2031");
  assert.equal(headerText({ label: "v1 May 2031" }), "v1 · May 2031");
  assert.equal(headerText({ label: "v12" }), "v12");
  assert.equal(headerText({ label: null }), "No resume yet");
});

test("the versions chip: singular, plural, and nothing before the first", () => {
  assert.equal(versionsChip(0), null);
  assert.equal(versionsChip(1), "1 version");
  assert.equal(versionsChip(5), "5 versions");
});

test("a section's chips: its items, and what this version added", () => {
  assert.deepEqual(sectionChips(section({ added: 2 })), ["4 items", "+2 this version"]);
  assert.deepEqual(sectionChips(section({ items: 1 })), ["1 item"]);
  assert.deepEqual(sectionChips(section({ items: 0 })), ["0 items"]);
});

test("the header card shows only its count", () => {
  const header = section({ title: "Name and contact", header: true, items: 3, added: 2 });
  assert.deepEqual(sectionChips(header), ["3 items"]);
});

test("a changed line: a sign for each kind, then the section and the text", () => {
  const line = (change: "add" | "replace" | "remove") =>
    changeLine({ change, section: "Skills", text: "Rubric writing" });
  assert.equal(line("add"), "+ Skills: Rubric writing");
  assert.equal(line("replace"), "~ Skills: Rubric writing");
  assert.equal(line("remove"), "− Skills: Rubric writing"); // a minus sign, not a hyphen
});

test("unseen characters show as codes in lines, titles and platform names", () => {
  assert.equal(
    changeLine({ change: "add", section: "Ski​lls", text: "a‮b" }),
    "+ Ski\\u200blls: a\\u202eb",
  );
  assert.equal(sectionTitle(section({ title: "Ski​lls" })), "Ski\\u200blls");
  assert.equal(platformChips(["Plat​form"])[1], "Plat\\u200bform");
});

test("platforms to update: a count and the names, or nothing", () => {
  assert.deepEqual(platformChips([]), []);
  assert.deepEqual(platformChips(["Platform A", "Platform B"]), [
    "Platforms to update: 2",
    "Platform A · Platform B",
  ]);
  assert.deepEqual(platformChips(["Platform A"]), ["Platforms to update: 1", "Platform A"]);
});

test("the changed lines' heading names the version, and hides with nothing to show", () => {
  const one = [{ change: "add" as const, section: "Skills", text: "Rubric writing" }];
  assert.equal(changedTitle({ label: "v5 Nov 2031", changed: one }), "Changed in v5");
  assert.equal(changedTitle({ label: "v5 Nov 2031", changed: [] }), null);
  assert.equal(changedTitle({ label: null, changed: one }), null);
});

// An export that finishes late: the file holds the name and contact details.
const personal = { mounted: true, mode: "personal" as const, hasKey: true };
const sample = { mounted: true, mode: "sample" as const, hasKey: false };

test("a finished export is saved when nothing changed", () => {
  assert.equal(mayStillSave(personal, personal), true);
  assert.equal(mayStillSave(sample, sample), true); // Sample has no lock key
});

test("it isn't saved after leaving the screen", () => {
  assert.equal(mayStillSave(personal, { ...personal, mounted: false }), false);
  assert.equal(mayStillSave(sample, { ...sample, mounted: false }), false);
});

test("it isn't saved after the mode changed, or when the mode is unknown", () => {
  assert.equal(mayStillSave(personal, { ...personal, mode: "sample" }), false);
  assert.equal(mayStillSave(sample, { ...sample, mode: "personal", hasKey: true }), false);
  assert.equal(mayStillSave(personal, { ...personal, mode: undefined }), false);
});

test("in Personal it isn't saved after a relock, or without a key from the start", () => {
  assert.equal(mayStillSave(personal, { ...personal, hasKey: false }), false);
  assert.equal(mayStillSave({ ...personal, hasKey: false }, personal), false);
});
