// The words on the Monthly log's cards, its progress chips and its edit form.
// No React or DOM code here.

import type { LogProposal, LogView, ProposalKind } from "../../api.ts";

export interface ProposalWords {
  kind: string;
  headline: string;
  chips: string[];
}

export function proposalView(p: LogProposal): ProposalWords {
  switch (p.kind) {
    case "bullet":
      return words("Bullet", p.payload.text);
    case "example":
      return words("Example", `Competency ${p.payload.competency} · ${p.competency_short}`);
    case "new_skill":
      return words("New skill", `${p.payload.name} · level ${p.payload.level}`);
    case "level_change": {
      const from = p.current_level === null ? "" : `${p.current_level} `;
      return words("Level change", `${p.payload.skill} ${from}→ ${p.payload.to}`);
    }
    case "recommendation": {
      const { kind, title, free, price, hours, provider } = p.payload;
      return words(kind === "course" ? "Course" : "Task", title, [
        free ? "Free" : price || "Paid",
        hours === undefined ? "" : `${hours} h`,
        provider,
      ]);
    }
    case "resume_change": {
      const detail = `${p.payload.action} · ${p.payload.section}`;
      return p.payload.action === "remove"
        ? words("Resume change", detail)
        : words("Resume change", p.payload.text, [detail]);
    }
  }
}

const words = (kind: string, headline: string, chips: string[] = []): ProposalWords => ({
  kind,
  headline,
  chips: chips.filter(Boolean),
});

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

export interface EditField {
  /** The payload field it changes; always a text one. */
  name: string;
  label: string;
  /** Characters allowed, counted with charCount. */
  max?: (limits: LogView["limits"]) => number;
  multiline: boolean;
}

// Example limits come with the log view. The other caps are fixed in flight_proposals.py.
const fixed = (name: string, label: string, cap: number, multiline = false): EditField => ({
  name,
  label,
  max: () => cap,
  multiline,
});
const examplePart = (name: keyof LogView["limits"], label: string): EditField => ({
  name,
  label,
  max: (limits) => limits[name],
  multiline: true,
});

const FIELDS: Record<ProposalKind, EditField[]> = {
  bullet: [fixed("text", "Bullet", 300, true)],
  example: [
    examplePart("situation", "Situation"),
    examplePart("action", "Action"),
    examplePart("outcome", "Outcome"),
  ],
  new_skill: [fixed("name", "Name", 60)],
  level_change: [fixed("evidence", "Evidence", 300, true)],
  recommendation: [
    fixed("title", "Title", 120),
    fixed("provider", "Provider", 60),
    fixed("price", "Price", 40),
  ],
  resume_change: [fixed("text", "Text", 300, true)],
};

export const editFields = (kind: ProposalKind): EditField[] => FIELDS[kind];

/**
 * What an edit sends: the whole payload, with the form's values put over it. The engine
 * refuses a payload with a field missing. Values for anything not on the form are ignored.
 */
export function editedPayload(
  p: LogProposal,
  values: Record<string, string>,
): Record<string, unknown> {
  const payload: Record<string, unknown> = { ...p.payload };
  for (const { name } of editFields(p.kind)) {
    if (Object.hasOwn(values, name)) payload[name] = values[name];
  }
  return payload;
}

/** The length as the engine counts it: an emoji is one character, not two. */
export const charCount = (text: string) => [...text].length;

/**
 * A refused draft save because the log month isn't that one any more. It answers 422, as
 * a badly shaped request also does, so the engine's words tell them apart.
 */
export const isOtherMonthRefusal = (message: string) =>
  message === "Only the current log month's write-up can be saved.";
