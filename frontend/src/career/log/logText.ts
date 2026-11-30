// The Monthly log screen's words: which refusals move to the next card, and the done
// month's summary chips. No React or DOM code here.

import type { LogView } from "../../api.ts";
import { minutesText } from "../web/panelRows.ts";

const DECIDED = "That proposal has already been decided.";

/** After a refused decision: fetch the next card, or keep this one and show why. */
export const afterDecision = (status: number, message: string): "refresh" | "stay" =>
  status === 404 || (status === 409 && message === DECIDED) ? "refresh" : "stay";

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

export function summaryChips(s: NonNullable<LogView["summary"]>): string[] {
  const up = s.level_changes.filter((c) => c.from !== null && c.to > c.from).length;
  return [
    `+${s.competencies_new} ready`,
    `${plural(up, "level", "levels")} up`,
    plural(s.bullets, "bullet", "bullets"),
    `${minutesText(s.study_minutes)} study`,
    ...(s.resume_label === null ? [] : [`Resume ${s.resume_label}`]),
  ];
}
