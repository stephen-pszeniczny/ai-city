// What the skills web's side panels say: short labels, numbers and chips only. No
// stored text reaches the page (the graph never carries any).

import type { CareerOverview, CategoryCoverage, WebGraph, WebNode, WebRec } from "../../api.ts";
import { CATEGORY_SHORT, type Category } from "./colours.ts";

export interface Row {
  label: string;
  value: string;
}

type Of<K extends WebNode["kind"]> = Extract<WebNode, { kind: K }>;

const NONE = "—";
const MONTHS = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
];

/** "2026-10" reads "October". */
export const monthName = (month: string) => MONTHS[Number(month.slice(5, 7)) - 1] ?? month;

/** "2026-12-01" reads "1 December". */
const dayName = (day: string) => `${Number(day.slice(8, 10))} ${monthName(day)}`;

/** When the next log is due, or "Due now" from that day on. */
export function dueText(due: string, today: Date): string {
  const [y, m, d] = due.split("-").map(Number);
  const dueDay = new Date(y!, m! - 1, d!);
  const now = new Date(today.getFullYear(), today.getMonth(), today.getDate());
  return now >= dueDay ? "Due now" : dayName(due);
}

export function minutesText(minutes: number): string {
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  if (hours === 0) return `${rest} min`;
  return rest === 0 ? `${hours} h` : `${hours} h ${rest} min`;
}

/** A competency's name under the pointer: "1.1 Codes and standards · ready". */
export function competencyHover(c: Of<"competency">): string {
  return `${c.id.slice(1)} ${c.short} · ${c.status === "ready" ? "ready" : "still to do"}`;
}

export const evidenceKind = (kind: Of<"evidence">["evidence"]) =>
  ({ bullet: "Log bullet", example: "Example", course: "Course", task: "Task" })[kind];

/** A recommendation as one chip: "Free course · 6 h". Hours only when given. */
export function recChip(rec: Pick<WebRec, "kind" | "free" | "price" | "hours">): string {
  const cost = rec.free ? "Free" : rec.price || "Paid";
  const hours = rec.hours === null ? "" : ` · ${rec.hours} h`;
  return `${cost} ${rec.kind}${hours}`;
}

/** The recommendation a node's "Send to to-dos" button sends, if it has one. */
export function recToSend(node: WebNode, graph: WebGraph): WebRec | null {
  if (node.kind === "skill") return node.top_rec;
  if (node.kind === "competency" && node.next) return graph.next?.rec ?? null;
  return null;
}

const NOT_OPEN = "Only an open recommendation can be sent to the to-do list.";

/** A refused send that means it went earlier. The other 409 (the app's mode changed)
 * means nothing was sent. */
export const isAlreadySent = (status: number, message: string) =>
  status === 409 && message === NOT_OPEN;

/** Whether a refused send means the screen is out of date: the recommendation went
 * earlier, or is gone. Nothing else refreshes: after a mode change, a fetch could save
 * the other mode's answer under this mode's key. */
export const refreshAfterSendError = (status: number, message: string) =>
  status === 404 || isAlreadySent(status, message);

/** The green note under a skill's name, if it grew or arrived in the latest log. */
export function grewNote(skill: Of<"skill">, latest: string | null): string | null {
  if (latest === null) return null;
  const month = monthName(latest);
  if (skill.new) return `New in the ${month} log`;
  return skill.grew ? `▲ up in the ${month} log` : null;
}

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

export const skillRows = (skill: Of<"skill">): Row[] => [
  { label: "Evidence", value: String(skill.evidence) },
  { label: "New in the latest log", value: String(skill.fresh) },
  { label: "Supports", value: plural(skill.supports, "competency", "competencies") },
  { label: "Next step", value: skill.top_rec ? recChip(skill.top_rec) : NONE },
];

/** The nodes linked to `id`, either way round. */
function neighbours(graph: WebGraph, id: string): WebNode[] {
  const ids = new Set<string>();
  for (const l of graph.links) {
    if (l.a === id) ids.add(l.b);
    if (l.b === id) ids.add(l.a);
  }
  return graph.nodes.filter((n) => ids.has(n.id));
}

const STATUS = { ready: "Ready", draft: "Draft example", none: "Still to do" } as const;

export function competencyRows(node: Of<"competency">, graph: WebGraph): Row[] {
  const skills = neighbours(graph, node.id).filter((n) => n.kind === "skill").length;
  const rows = [
    { label: "Status", value: STATUS[node.status] },
    { label: "Skills feeding it", value: String(skills) },
  ];
  const rec = recToSend(node, graph);
  if (rec) rows.push({ label: "Suggested", value: recChip(rec) });
  return rows;
}

export function hubRows(node: Of<"hub">, graph: WebGraph): Row[] {
  const inside = (kind: WebNode["kind"]) =>
    graph.nodes.filter((n) => n.kind === kind && "category" in n && n.category === node.category);
  const competencies = inside("competency") as Of<"competency">[];
  const ready = competencies.filter((c) => c.status === "ready").length;
  return [
    { label: "Ready", value: `${ready} / ${competencies.length}` },
    { label: "Skills", value: String(inside("skill").length) },
  ];
}

export function evidenceRows(node: Of<"evidence">, graph: WebGraph): Row[] {
  const anchor = graph.nodes.find((n) => n.id === node.anchor);
  const linked =
    anchor?.kind === "competency"
      ? { label: "Competency", value: `${anchor.id.slice(1)} ${anchor.short}` }
      : { label: "Linked skill", value: anchor?.kind === "skill" ? anchor.name : NONE };
  return [
    { label: "Kind", value: evidenceKind(node.evidence) },
    { label: "Month", value: node.month === null ? NONE : monthName(node.month) },
    linked,
  ];
}

const coverageText = (c: CategoryCoverage | null) =>
  c === null ? NONE : `${CATEGORY_SHORT[c.category as Category]} · ${c.ready} / ${c.total}`;

export function overviewRows(o: CareerOverview, today: Date): Row[] {
  const gained =
    o.levels_this_year > 0 ? ` · +${plural(o.levels_this_year, "level", "levels")} this year` : "";
  const last = o.last_month === null ? "" : ` · last ${monthName(o.last_month)}`;
  return [
    { label: "Competencies ready", value: `${o.ready} / ${o.total}` },
    { label: "Skills", value: `${o.skills}${gained}` },
    { label: "Months logged", value: `${o.months_logged}${last}` },
    { label: "Next log due", value: dueText(o.next_log_due, today) },
    { label: "Study this month", value: minutesText(o.study_minutes) },
    { label: "Resume", value: o.resume_label ?? NONE },
    { label: "Strongest", value: coverageText(o.strongest) },
    { label: "Thinnest", value: coverageText(o.thinnest) },
  ];
}

/** How full the experience ring is, up to full; null with no start date. */
export function ringFraction(e: CareerOverview["experience"]): number | null {
  if (e.months === null || e.target <= 0) return null;
  return Math.min(1, e.months / e.target);
}
