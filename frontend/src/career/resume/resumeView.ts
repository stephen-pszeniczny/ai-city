// The Resume app's rules: its header, each section's chips, the changed lines and the
// platforms to update. No React or DOM code here. The only resume text that reaches
// the screen is in the changed lines.

import type { ResumeView } from "../../api.ts";
import { visibleText } from "../log/visible.ts";

const plural = (n: number, one: string) => `${n} ${one}${n === 1 ? "" : "s"}`;

/** The label "v3 Oct 2026" reads "v3 · Oct 2026". */
export const headerText = ({ label }: Pick<ResumeView, "label">) =>
  label === null ? "No resume yet" : visibleText(label).replace(" ", " · ");

export const versionsChip = (versions: number) =>
  versions > 0 ? plural(versions, "version") : null;

type ResumeSection = ResumeView["sections"][number];

export const sectionTitle = ({ title }: ResumeSection) => visibleText(title);

/** The header (name and contact details) shows only its count. */
export function sectionChips({ header, items, added }: ResumeSection): string[] {
  const count = plural(items, "item");
  return !header && added > 0 ? [count, `+${added} this version`] : [count];
}

const SIGNS = { add: "+", replace: "~", remove: "−" } as const;

export const changeLine = ({ change, section, text }: ResumeView["changed"][number]) =>
  `${SIGNS[change]} ${visibleText(`${section}: ${text}`)}`;

/** "Changed in v5", or null when there are no lines to head. */
export const changedTitle = ({ label, changed }: Pick<ResumeView, "label" | "changed">) =>
  label === null || changed.length === 0 ? null : `Changed in ${visibleText(label.split(" ")[0]!)}`;

export const platformChips = (names: string[]): string[] =>
  names.length === 0
    ? []
    : [`Platforms to update: ${names.length}`, visibleText(names.join(" · "))];
