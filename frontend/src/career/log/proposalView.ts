// The words on the Monthly log's cards, its progress chips and its edit form.
// No React or DOM code here.

import type { LogProposal, LogView, ProposalKind } from "../../api.ts";
import { CATEGORY_SHORT, type Category } from "../web/colours.ts";

export interface ProposalDetail {
  label: string;
  text: string;
}

export interface ProposalWords {
  kind: string;
  headline: string;
  chips: string[];
  /** Longer text the card must show, so nothing is approved unseen. */
  details: ProposalDetail[];
}

export function proposalView(p: LogProposal): ProposalWords {
  switch (p.kind) {
    case "bullet":
      return words("Bullet", p.payload.text, [...p.payload.skills, ...p.payload.competencies]);
    case "example": {
      const { competency, situation, action, outcome } = p.payload;
      return words(
        "Example",
        `Competency ${competency} · ${p.competency_short}`,
        [],
        [
          { label: "Situation", text: situation },
          { label: "Action", text: action },
          { label: "Outcome", text: outcome },
        ],
      );
    }
    case "new_skill": {
      const { name, level, category, competencies, related } = p.payload;
      return words("New skill", `${name} · level ${level}`, [
        CATEGORY_SHORT[category as Category],
        ...competencies,
        ...related.map((other) => `Links: ${other}`),
      ]);
    }
    case "level_change": {
      const from = p.current_level === null ? "" : `${p.current_level} `;
      const { skill, to, evidence } = p.payload;
      const why = evidence ? [{ label: "Why", text: evidence }] : [];
      return words("Level change", `${skill} ${from}→ ${to}`, [], why);
    }
    case "recommendation": {
      const { kind, title, free, price, hours, provider, skill, url } = p.payload;
      // A price always shows: "Free" mustn't hide a figure.
      const saysFree = free && price.toLowerCase() === "free";
      return words(kind === "course" ? "Course" : "Task", title, [
        free ? "Free" : price && price.toLowerCase() !== "free" ? "" : "Paid",
        saysFree ? "" : price,
        hours === undefined ? "" : `${hours} h`,
        provider,
        `For ${skill}`,
        url === null ? "" : linkHost(url),
      ]);
    }
    case "resume_change": {
      const { action, section, text } = p.payload;
      // An item is changed by its id, so name the section it's really in.
      const what = `${action} · ${p.current_item_section ?? section}`;
      if (action === "add") return words("Resume change", text, [what]);
      const now = { label: "Now", text: p.current_item_text ?? "—" };
      return action === "remove"
        ? words("Resume change", what, [], [now])
        : words("Resume change", text, [what], [now, { label: "New", text }]);
    }
  }
}

/** Just the site a link goes to: no scheme, sign-in part, port or path. */
function linkHost(url: string): string {
  try {
    return new URL(url).hostname || "Has a link";
  } catch {
    return "Has a link";
  }
}

const words = (
  kind: string,
  headline: string,
  chips: string[] = [],
  details: ProposalDetail[] = [],
): ProposalWords => ({ kind, headline, chips: chips.filter(Boolean), details });

export interface ProgressRow {
  label: string;
  decided: number;
  total: number;
}

const PROGRESS: [string, ProposalKind[]][] = [
  ["Bullets", ["bullet"]],
  ["Examples", ["example"]],
  ["Levels", ["level_change", "new_skill"]],
  ["Resume", ["resume_change"]],
  ["Courses", ["recommendation"]], // tasks too
];

export function progressRows(counts: LogView["counts"]): ProgressRow[] {
  return PROGRESS.map(([label, kinds]) => ({
    label,
    decided: kinds.reduce((sum, kind) => sum + counts[kind].decided, 0),
    total: kinds.reduce((sum, kind) => sum + counts[kind].total, 0),
  }));
}

interface FieldBase {
  /** The payload field it changes. */
  name: string;
  label: string;
}
export interface TextField extends FieldBase {
  type: "text";
  /** Characters allowed, counted with charCount. */
  max?: (limits: LogView["limits"]) => number;
  multiline: boolean;
}
/** One of a few numbers. The form holds the chosen value as a string. */
export interface ChoiceField extends FieldBase {
  type: "choice";
  options: { value: number; label: string }[];
}
export type EditField = TextField | ChoiceField;

const text = (
  name: string,
  label: string,
  max: NonNullable<TextField["max"]>,
  multiline: boolean,
): TextField => ({ type: "text", name, label, max, multiline });
// Example limits come with the log view. The other caps are fixed in flight_proposals.py.
const fixed = (name: string, label: string, cap: number, multiline = false) =>
  text(name, label, () => cap, multiline);
const examplePart = (name: keyof LogView["limits"], label: string) =>
  text(name, label, (limits) => limits[name], true);

// The ranges are flight_proposals.py's: levels 1 to 5, categories 1 to 7.
const choice = (
  name: string,
  label: string,
  count: number,
  optionLabel: (n: number) => string = String,
): ChoiceField => ({
  type: "choice",
  name,
  label,
  options: Array.from({ length: count }, (_, i) => ({ value: i + 1, label: optionLabel(i + 1) })),
});

const FIELDS: Record<ProposalKind, EditField[]> = {
  bullet: [fixed("text", "Bullet", 300, true)],
  example: [
    examplePart("situation", "Situation"),
    examplePart("action", "Action"),
    examplePart("outcome", "Outcome"),
  ],
  new_skill: [
    fixed("name", "Name", 60),
    choice("category", "Category", 7, (n) => CATEGORY_SHORT[n as Category]),
    choice("level", "Level", 5),
  ],
  level_change: [choice("to", "New level", 5), fixed("evidence", "Evidence", 300, true)],
  recommendation: [
    fixed("title", "Title", 120),
    fixed("provider", "Provider", 60),
    fixed("price", "Price", 40),
  ],
  resume_change: [fixed("text", "Text", 300, true)],
};

/** None for a resume removal: there's no new text, so it's accepted or rejected. */
export const editFields = (p: LogProposal): EditField[] =>
  p.kind === "resume_change" && p.payload.action === "remove" ? [] : FIELDS[p.kind];

/** Whether to offer Edit (and act on the E key). */
export const canEdit = (p: LogProposal) => editFields(p).length > 0;

/**
 * What an edit sends: the whole payload, with the form's values put over it. The engine
 * refuses a payload with a field missing. A choice goes as its number; a value that isn't
 * one of the choices goes as it is, so the engine refuses it rather than the old value
 * being saved. Values for anything not on the form are ignored.
 */
export function editedPayload(
  p: LogProposal,
  values: Record<string, string>,
): Record<string, unknown> {
  const payload: Record<string, unknown> = { ...p.payload };
  for (const field of editFields(p)) {
    if (!Object.hasOwn(values, field.name)) continue;
    const value = values[field.name];
    const chosen =
      field.type === "choice" ? field.options.find((o) => String(o.value) === value) : undefined;
    payload[field.name] = chosen ? chosen.value : value;
  }
  return payload;
}

/**
 * A proposal field's length as the engine counts it: the ends trimmed, and an emoji one
 * character, not two. Not for the write-up, which the engine counts untrimmed.
 */
export const charCount = (text: string) => [...text.trim()].length;

/**
 * A refused draft save because the log month isn't that one any more. It answers 422, as
 * a badly shaped request also does, so the engine's words tell them apart.
 */
export const isOtherMonthRefusal = (message: string) =>
  message === "Only the current log month's write-up can be saved.";
