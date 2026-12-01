// The Monthly log's browser logic: proposal cards, progress, keys, the edit form and
// the calls to the engine. Made-up data only. Run: npm test.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import {
  analyseLog,
  decideProposal,
  getCareerLog,
  saveCareerDraft,
  type LogProposal,
  type LogView,
  type ProposalKind,
  unlockCareer,
} from "../src/api.ts";
import { keyAction, type KeyPress } from "../src/career/log/keys.ts";
import {
  canEdit,
  charCount,
  editedPayload,
  editFields,
  isOtherMonthRefusal,
  progressRows,
  proposalView,
} from "../src/career/log/proposalView.ts";

const shared = { id: 70, category: 1, source: null, quote_found: null };

const bullet: LogProposal = {
  ...shared,
  kind: "bullet",
  payload: { text: "Practised sketching a made-up bracket", skills: [], competencies: [] },
};
const example: LogProposal = {
  ...shared,
  kind: "example",
  competency_short: "Engineering design",
  payload: { competency: "1.4", situation: "I s", action: "I a", outcome: "I o" },
};
const newSkill: LogProposal = {
  ...shared,
  kind: "new_skill",
  payload: { name: "Origami", category: 1, level: 2, related: ["Folding"], competencies: ["1.4"] },
};
const levelChange: Extract<LogProposal, { kind: "level_change" }> = {
  ...shared,
  kind: "level_change",
  current_level: 2,
  payload: { skill: "Origami", to: 3, evidence: "Folded a crane" },
};
const course: Extract<LogProposal, { kind: "recommendation" }> = {
  ...shared,
  kind: "recommendation",
  payload: {
    skill: "Origami",
    kind: "course",
    title: "Paper folding basics",
    provider: "Example School",
    url: "https://example.com/folding",
    price: "",
    free: true,
    hours: 6,
  },
};
const resume: Extract<LogProposal, { kind: "resume_change" }> = {
  ...shared,
  kind: "resume_change",
  payload: { section: "Projects", action: "add", item: null, text: "Built a paper bridge" },
};

test("a bullet's card is its text", () => {
  assert.deepEqual(proposalView(bullet), {
    kind: "Bullet",
    headline: "Practised sketching a made-up bracket",
    chips: [],
    details: [],
  });
});

test("a bullet shows the skills and competencies it will be linked to", () => {
  const payload = {
    ...bullet.payload,
    skills: ["Origami", "Sketching"],
    competencies: ["1.5", "2.2"],
  };
  assert.deepEqual(proposalView({ ...bullet, payload }).chips, [
    "Origami",
    "Sketching",
    "1.5",
    "2.2",
  ]);
});

test("an example's card names the competency and shows all three parts", () => {
  assert.deepEqual(proposalView(example), {
    kind: "Example",
    headline: "Competency 1.4 · Engineering design",
    chips: [],
    details: [
      { label: "Situation", text: "I s" },
      { label: "Action", text: "I a" },
      { label: "Outcome", text: "I o" },
    ],
  });
});

test("a new skill's card has its name, level, category and competencies", () => {
  assert.deepEqual(proposalView(newSkill), {
    kind: "New skill",
    headline: "Origami · level 2",
    chips: ["Technical competence", "1.4", "Links: Folding"],
    details: [],
  });
  const payload = { ...newSkill.payload, category: 7, competencies: [], related: [] };
  assert.deepEqual(proposalView({ ...newSkill, payload }).chips, ["Continuing learning"]);
  const two = { ...payload, related: ["Folding", "Paper craft"] };
  assert.deepEqual(proposalView({ ...newSkill, payload: two }).chips, [
    "Continuing learning",
    "Links: Folding",
    "Links: Paper craft",
  ]);
});

test("a level change shows from and to, or only to for a skill with no level now", () => {
  assert.deepEqual(proposalView(levelChange), {
    kind: "Level change",
    headline: "Origami 2 → 3",
    chips: [],
    details: [{ label: "Why", text: "Folded a crane" }],
  });
  const noEvidence = { ...levelChange.payload, evidence: "" };
  assert.deepEqual(proposalView({ ...levelChange, payload: noEvidence }).details, []);
  assert.equal(proposalView({ ...levelChange, current_level: null }).headline, "Origami → 3");
});

test("a recommendation is a Course or a Task, with chips for what it adds", () => {
  assert.deepEqual(proposalView(course), {
    kind: "Course",
    headline: "Paper folding basics",
    chips: ["Free", "6 h", "Example School", "For Origami", "example.com"],
    details: [],
  });
  const paid = { ...course.payload, free: false, price: "$20", provider: "", url: null };
  delete paid.hours;
  assert.deepEqual(proposalView({ ...course, payload: { ...paid, kind: "task" } }), {
    kind: "Task",
    headline: "Paper folding basics",
    chips: ["$20", "For Origami"],
    details: [],
  });
});

// The chips about cost: those before the hours.
const costChips = (free: boolean, price: string) => {
  const { chips } = proposalView({ ...course, payload: { ...course.payload, free, price } });
  return chips.slice(0, chips.indexOf("6 h"));
};

test("a price is always shown, even on something marked free", () => {
  assert.deepEqual(costChips(true, "$499"), ["Free", "$499"]);
  assert.deepEqual(costChips(false, "$499"), ["$499"]);
  assert.deepEqual(costChips(true, ""), ["Free"]);
});

test("a price that only says free isn't shown twice", () => {
  assert.deepEqual(costChips(true, "Free"), ["Free"]);
  assert.deepEqual(costChips(true, "free"), ["Free"]);
});

test("something not free whose price says free also says Paid", () => {
  assert.deepEqual(costChips(false, "Free"), ["Paid", "Free"]);
  assert.deepEqual(costChips(false, "FREE"), ["Paid", "FREE"]);
});

test("a paid recommendation with no price given says Paid, never nothing", () => {
  assert.deepEqual(costChips(false, ""), ["Paid"]);
});

test("a recommendation's link shows as its host name only", () => {
  const linkChip = (url: string) =>
    proposalView({ ...course, payload: { ...course.payload, url } }).chips.at(-1);
  assert.equal(linkChip("https://learn.example.org/a/b?c=d#e"), "learn.example.org");
  assert.equal(linkChip("https://www.example.com:8443/x"), "www.example.com");
  // What comes before an @ isn't the site.
  assert.equal(linkChip("https://example.com@other.example/x"), "other.example");
  // A look-alike letter (a Cyrillic "а") shows in its encoded form.
  assert.match(linkChip("https://ex\u0430mple.com/") ?? "", /^xn--/);
  assert.equal(linkChip("https://"), "Has a link");
  assert.equal(linkChip("https://bad host/"), "Has a link");
});

test("a resume addition leads with the text", () => {
  assert.deepEqual(proposalView(resume), {
    kind: "Resume change",
    headline: "Built a paper bridge",
    chips: ["add · Projects"],
    details: [],
  });
});

test("a resume replacement shows the text now and the new text", () => {
  const payload = { ...resume.payload, action: "replace" as const, item: 4 };
  assert.deepEqual(proposalView({ ...resume, payload, current_item_text: "Built a card tower" }), {
    kind: "Resume change",
    headline: "Built a paper bridge",
    chips: ["replace · Projects"],
    details: [
      { label: "Now", text: "Built a card tower" },
      { label: "New", text: "Built a paper bridge" },
    ],
  });
});

test("a resume removal shows what would be removed, or a dash if it isn't there", () => {
  const payload = { ...resume.payload, action: "remove" as const, item: 4, text: "" };
  assert.deepEqual(proposalView({ ...resume, payload, current_item_text: "Built a card tower" }), {
    kind: "Resume change",
    headline: "remove · Projects",
    chips: [],
    details: [{ label: "Now", text: "Built a card tower" }],
  });
  assert.deepEqual(proposalView({ ...resume, payload, current_item_text: null }).details, [
    { label: "Now", text: "—" },
  ]);
});

test("a resume change names the section the item is really in", () => {
  const payload = { ...resume.payload, action: "remove" as const, item: 4, text: "" };
  const known = { ...resume, payload, current_item_section: "Experience" };
  assert.equal(proposalView(known).headline, "remove · Experience");
  const replaced = { ...known, payload: { ...payload, action: "replace" as const, text: "New" } };
  assert.deepEqual(proposalView(replaced).chips, ["replace · Experience"]);
  const unknown = { ...known, current_item_section: null };
  assert.equal(proposalView(unknown).headline, "remove · Projects");
});

test("progress runs Bullets, Examples, Levels, Resume, Courses; Levels counts two kinds", () => {
  const counts: LogView["counts"] = {
    bullet: { decided: 4, total: 6 },
    example: { decided: 1, total: 3 },
    new_skill: { decided: 1, total: 2 },
    level_change: { decided: 2, total: 5 },
    recommendation: { decided: 0, total: 6 },
    resume_change: { decided: 0, total: 0 },
  };
  assert.deepEqual(progressRows(counts), [
    { label: "Bullets", decided: 4, total: 6 },
    { label: "Examples", decided: 1, total: 3 },
    { label: "Levels", decided: 3, total: 7 },
    { label: "Resume", decided: 0, total: 0 },
    { label: "Courses", decided: 0, total: 6 },
  ]);
});

const press = (key: string, extra: Partial<KeyPress> = {}): KeyPress => ({
  key,
  target: { tagName: "DIV", isContentEditable: false },
  metaKey: false,
  ctrlKey: false,
  altKey: false,
  ...extra,
});

test("A, E and R decide, in either case", () => {
  assert.equal(keyAction(press("a")), "accept");
  assert.equal(keyAction(press("A")), "accept");
  assert.equal(keyAction(press("e")), "edit");
  assert.equal(keyAction(press("E")), "edit");
  assert.equal(keyAction(press("r")), "reject");
  assert.equal(keyAction(press("R")), "reject");
});

test("other keys do nothing", () => {
  for (const key of ["b", "Enter", "Escape", " ", "Alt", "constructor"]) {
    assert.equal(keyAction(press(key)), null, key);
  }
});

test("a key with Command, Control or Option held does nothing", () => {
  for (const modifier of ["metaKey", "ctrlKey", "altKey"] as const) {
    for (const key of ["a", "e", "r"]) {
      assert.equal(keyAction(press(key, { [modifier]: true })), null, `${modifier} ${key}`);
    }
  }
});

test("a held key doesn't run through the cards", () => {
  assert.equal(keyAction(press("a", { repeat: true })), null);
  assert.equal(keyAction(press("a", { repeat: false })), "accept");
});

test("letters typed into a field are left alone", () => {
  for (const tagName of ["INPUT", "TEXTAREA", "SELECT", "textarea"]) {
    for (const key of ["a", "e", "r"]) {
      const target = { tagName, isContentEditable: false };
      assert.equal(keyAction(press(key, { target })), null, `${tagName} ${key}`);
    }
  }
  const editable = { tagName: "DIV", isContentEditable: true };
  assert.equal(keyAction(press("a", { target: editable })), null);
});

// Deliberately not the engine's numbers: example caps must come from the view.
const limits = { situation: 11, action: 22, outcome: 33 };

// A text field as [name, label, cap, multiline]; a choice as [name, label, its options].
const proposals: Record<ProposalKind, LogProposal> = {
  bullet,
  example,
  new_skill: newSkill,
  level_change: levelChange,
  recommendation: course,
  resume_change: resume,
};
const form = (kind: ProposalKind) =>
  editFields(proposals[kind]).map((f) =>
    f.type === "text"
      ? [f.name, f.label, f.max?.(limits), f.multiline]
      : [f.name, f.label, f.options.map((o) => [o.value, o.label])],
  );

const levels = [1, 2, 3, 4, 5].map((n) => [n, String(n)]);
const categories = [
  [1, "Technical competence"],
  [2, "Communication"],
  [3, "Project & financial mgmt"],
  [4, "Team effectiveness"],
  [5, "Professional accountability"],
  [6, "Social, economic & environmental"],
  [7, "Continuing learning"],
];

test("a bullet's edit form: its text, 300", () => {
  assert.deepEqual(form("bullet"), [["text", "Bullet", 300, true]]);
});

test("an example's edit form takes its limits from the log view", () => {
  assert.deepEqual(form("example"), [
    ["situation", "Situation", 11, true],
    ["action", "Action", 22, true],
    ["outcome", "Outcome", 33, true],
  ]);
});

test("a new skill's edit form: name (60), category 1 to 7 and level 1 to 5", () => {
  assert.deepEqual(form("new_skill"), [
    ["name", "Name", 60, false],
    ["category", "Category", categories],
    ["level", "Level", levels],
  ]);
});

test("a level change's edit form: the new level, 1 to 5, and the evidence, 300", () => {
  assert.deepEqual(form("level_change"), [
    ["to", "New level", levels],
    ["evidence", "Evidence", 300, true],
  ]);
});

test("a recommendation's edit form: title 120, provider 60, price 40", () => {
  assert.deepEqual(form("recommendation"), [
    ["title", "Title", 120, false],
    ["provider", "Provider", 60, false],
    ["price", "Price", 40, false],
  ]);
});

test("a resume change's edit form: its text, 300", () => {
  assert.deepEqual(form("resume_change"), [["text", "Text", 300, true]]);
});

test("a resume removal has nothing to edit", () => {
  const payload = { ...resume.payload, action: "remove" as const, item: 4, text: "" };
  const removal: LogProposal = { ...resume, payload };
  assert.deepEqual(editFields(removal), []);
  assert.equal(canEdit(removal), false);
  assert.deepEqual(editedPayload(removal, { text: "changed" }), payload);
});

test("every other proposal can be edited, a resume replacement too", () => {
  for (const proposal of Object.values(proposals)) {
    assert.equal(canEdit(proposal), true, proposal.kind);
  }
  const payload = { ...resume.payload, action: "replace" as const, item: 4 };
  assert.equal(canEdit({ ...resume, payload }), true);
});

test("an edit sends the whole payload with only the form's fields changed", () => {
  const before = structuredClone(course.payload);
  assert.deepEqual(editedPayload(course, { title: "Folding, part two", price: "$5" }), {
    ...before,
    title: "Folding, part two",
    price: "$5",
  });
  assert.deepEqual(course.payload, before, "the proposal itself is untouched");
});

test("an edit ignores anything that isn't on the form", () => {
  assert.deepEqual(editedPayload(levelChange, { evidence: "", skill: "Other", source: "x" }), {
    skill: "Origami",
    to: 3,
    evidence: "",
  });
});

test("chosen levels and categories are sent as numbers", () => {
  assert.deepEqual(editedPayload(levelChange, { to: "5" }), { ...levelChange.payload, to: 5 });
  assert.deepEqual(editedPayload(newSkill, { category: "7", level: "4" }), {
    ...newSkill.payload,
    category: 7,
    level: 4,
  });
});

test("a value that isn't a choice goes as it is, for the engine to refuse", () => {
  for (const bad of ["", "6", "2.5"]) {
    assert.equal(editedPayload(levelChange, { to: bad }).to, bad);
  }
});

test("characters are counted as the engine counts them", () => {
  assert.equal(charCount(""), 0);
  assert.equal(charCount("abc"), 3);
  assert.equal(charCount("a\u{1F600}"), 2); // two UTF-16 units, one character
  assert.equal(charCount("  a b \n"), 3); // the ends are trimmed first, as the engine does
  assert.equal(charCount(" \n\t "), 0);
});

test("the draft's wrong-month refusal is told apart by its words", () => {
  const routes = readFileSync(
    new URL("../../src/aicity/flight_routes.py", import.meta.url),
    "utf8",
  );
  const detail = "Only the current log month's write-up can be saved.";
  assert.ok(routes.includes(`"${detail}"`), "the engine still sends these words");
  assert.equal(isOtherMonthRefusal(detail), true);
  assert.equal(isOtherMonthRefusal("text: Input should be a valid string"), false);
});

test("the log calls send what the routes expect, with the key", async () => {
  const sent: unknown[] = [];
  globalThis.fetch = (async (path: string, init?: RequestInit) => {
    if (path !== "/api/career/unlock") {
      const body = init?.body === undefined ? undefined : JSON.parse(String(init.body));
      sent.push([init?.method, path, new Headers(init?.headers).get("X-Career-Key"), body]);
    }
    return new Response(JSON.stringify({ key: "k1" }), {
      headers: { "Content-Type": "application/json" },
    });
  }) as typeof fetch;
  await unlockCareer();

  await getCareerLog();
  await saveCareerDraft("2026-10", "made-up notes", "sample");
  await decideProposal(7, "accept", "sample");
  await decideProposal(8, "edit", "personal", { text: "new words" });
  await analyseLog();

  assert.deepEqual(sent, [
    ["GET", "/api/career/log", "k1", undefined],
    [
      "PUT",
      "/api/career/log/draft",
      "k1",
      { month: "2026-10", text: "made-up notes", mode: "sample" },
    ],
    [
      "POST",
      "/api/career/log/proposals/7",
      "k1",
      { action: "accept", payload: null, mode: "sample" },
    ],
    [
      "POST",
      "/api/career/log/proposals/8",
      "k1",
      { action: "edit", payload: { text: "new words" }, mode: "personal" },
    ],
    ["POST", "/api/career/log/analyse", "k1", undefined],
  ]);
});
