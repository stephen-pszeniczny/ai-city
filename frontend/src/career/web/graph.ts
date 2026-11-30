// Turns the engine's skills web into what gets drawn: each orb's size, shader kind,
// build-in time, colour and label, plus the links as node indexes. A node's index here
// is its index everywhere else (layout, hover lighting, drawing).

import type { WebGraph, WebNode } from "../../api.ts";
import {
  CATEGORY_SHORT,
  NEXT_COLOUR,
  TODO_COLOUR,
  evidenceColour,
  orbColour,
  type Category,
  type Rgb,
} from "./colours.ts";
import { random, seedFrom } from "./layout.ts";

export interface SceneNode {
  id: string;
  kind: WebNode["kind"];
  category: number; // 1 to 7; -1 for the Overview
  size: number;
  /** The shader's kind code. */
  shade: number; // 0 overview/hub, 1 ready, 1.5 to do, 1.8 next, 2 skill, 3 evidence
  born: number; // seconds into the build-in
  colour: Rgb; // linear space
  label: string | null; // null: named only while the pointer is on it
  src: WebNode;
}

export interface SceneLink {
  a: number;
  b: number;
  s: number; // strength; 0 is drawn but doesn't pull
}

export interface Scene {
  nodes: SceneNode[];
  links: SceneLink[];
  adj: number[][];
  /** By category number (0 is unused): the orbs in other categories it links to. */
  crossOf: Set<number>[];
}

// Evidence builds in month by month. The mockup's seven months are 0.22 s apart; more
// months share the same stretch of time, so the build-in still ends in about 3 s.
const EVIDENCE_START = 0.6;
const MONTH_STEP = 0.22;
const MONTH_SPAN = 6 * MONTH_STEP;
const MONTH_JITTER = 0.2;

type Look = Pick<SceneNode, "size" | "shade" | "colour" | "label">;

/** How an orb of the frame or a skill looks. */
function look(n: Exclude<WebNode, { kind: "evidence" }>): Look {
  switch (n.kind) {
    case "overview":
      return { size: 22, shade: 0, colour: orbColour(-1), label: "Overview" };
    case "hub":
      return {
        size: 26,
        shade: 0,
        colour: orbColour(n.category),
        label: CATEGORY_SHORT[n.category as Category],
      };
    case "competency":
      if (n.next) {
        return { size: 16, shade: 1.8, colour: [...NEXT_COLOUR], label: `Next · ${n.id.slice(1)}` };
      }
      // Only a ready example lights a competency: a draft is still to do.
      return n.status === "ready"
        ? { size: 7, shade: 1, colour: orbColour(n.category), label: null }
        : { size: 5.5, shade: 1.5, colour: [...TODO_COLOUR], label: null };
    case "skill":
      return { size: 4 + 6 * n.level, shade: 2, colour: orbColour(n.category), label: n.name };
  }
}

/** Each evidence month's place in the build-in: oldest first, the latest month last. */
function monthRanks(g: WebGraph): Map<string, number> {
  const months = new Set<string>();
  for (const n of g.nodes) if (n.kind === "evidence" && n.month !== null) months.add(n.month);
  const latest = g.latest_month;
  if (latest !== null) months.delete(latest);
  const ordered = [...months].sort();
  if (latest !== null) ordered.push(latest);
  return new Map(ordered.map((month, rank) => [month, rank]));
}

export function buildScene(g: WebGraph): Scene {
  const rnd = random(seedFrom(g));
  const ranks = monthRanks(g);
  const step = Math.min(MONTH_STEP, MONTH_SPAN / Math.max(1, ranks.size - 1));

  // Evidence takes its anchor's category, so the anchors' categories come first.
  const categoryOf = new Map<string, number>();
  for (const n of g.nodes) if ("category" in n) categoryOf.set(n.id, n.category);

  const nodes: SceneNode[] = [];
  for (const n of g.nodes) {
    const common = { id: n.id, kind: n.kind, src: n };
    if (n.kind === "evidence") {
      const category = categoryOf.get(n.anchor);
      if (category === undefined) continue; // nothing to hang it on
      // A recommendation has no month, and an example may have none. A fresh one (a new
      // recommendation) arrives with the latest month's; any other builds in first.
      const month = n.month ?? (n.fresh ? g.latest_month : null);
      const rank = month === null ? 0 : (ranks.get(month) ?? 0);
      nodes.push({
        ...common,
        category,
        size: n.evidence === "example" ? 3.6 : 2.6,
        shade: 3,
        born: EVIDENCE_START + rank * step + rnd() * MONTH_JITTER * (step / MONTH_STEP),
        colour: evidenceColour(category, n.fresh),
        label: null,
      });
    } else {
      nodes.push({
        ...common,
        ...look(n),
        category: n.kind === "overview" ? -1 : n.category,
        born: n.kind === "skill" ? 0.3 + rnd() * 0.3 : rnd() * 0.25,
      });
    }
  }

  const index = new Map(nodes.map((n, i) => [n.id, i]));
  const links: SceneLink[] = [];
  const adj: number[][] = nodes.map(() => []);
  const crossOf = Array.from({ length: 8 }, () => new Set<number>());
  for (const l of g.links) {
    const a = index.get(l.a);
    const b = index.get(l.b);
    if (a === undefined || b === undefined) continue;
    links.push({ a, b, s: l.strength });
    adj[a]!.push(b);
    adj[b]!.push(a);
    const A = nodes[a]!;
    const B = nodes[b]!;
    if (A.kind === "evidence" || B.kind === "evidence") continue;
    if (A.category < 0 || B.category < 0 || A.category === B.category) continue;
    crossOf[A.category]!.add(b);
    crossOf[B.category]!.add(a);
  }
  return { nodes, links, adj, crossOf };
}
