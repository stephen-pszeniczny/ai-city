// How bright each orb, link and label is, given the lit node (the one under the pointer,
// or else the selected one). `lit` is its index, or -1 for nothing. Values are the
// approved mockup's; the drawing eases the orbs toward them.

import type { Scene } from "./graph.ts";

/** An orb's brightness while nothing is lit. */
export const IDLE = 0.4;

const isDirect = (scene: Scene, i: number, lit: number) => i === lit || scene.adj[lit]!.includes(i);

/** The lit node's category; below 0 for the Overview, which belongs to none. */
const litCategory = (scene: Scene, lit: number) => scene.nodes[lit]!.category;

export function dimTarget(scene: Scene, i: number, lit: number): number {
  if (lit < 0) return IDLE;
  if (isDirect(scene, i, lit)) return 0.95;
  const category = litCategory(scene, lit);
  if (category >= 0) {
    const n = scene.nodes[i]!;
    if (n.category === category) return n.kind === "evidence" ? 0.22 : 0.55;
    if (scene.crossOf[category]!.has(i)) return 0.38; // another category it reaches
  }
  return 0.03;
}

export function linkAlpha(scene: Scene, linkIndex: number, lit: number): number {
  const { a, b, s } = scene.links[linkIndex]!;
  const A = scene.nodes[a]!;
  const B = scene.nodes[b]!;
  const evidence = A.kind === "evidence" || B.kind === "evidence";
  if (lit < 0) return (evidence ? 0.07 : 0.1) + s * 0.1;
  if (a === lit || b === lit) return 0.6;
  const category = litCategory(scene, lit);
  if (category >= 0) {
    const inA = A.category === category;
    const inB = B.category === category;
    const crosses = !evidence && A.category >= 0 && B.category >= 0 && A.category !== B.category;
    if (crosses && (inA || inB)) return 0.32;
    if (inA && inB) return evidence ? 0.05 : 0.16;
  }
  return 0.008;
}

/** 0 for a node with no label of its own. */
export function labelOpacity(scene: Scene, i: number, lit: number): number {
  const n = scene.nodes[i]!;
  if (n.label === null) return 0;
  // The Overview's and the hubs' labels always show.
  if (n.kind === "hub" || n.kind === "overview") {
    if (lit < 0) return 0.9;
    return n.category === litCategory(scene, lit) || isDirect(scene, i, lit) ? 1 : 0.45;
  }
  if (lit < 0) return 0;
  if (isDirect(scene, i, lit)) return 1;
  const category = litCategory(scene, lit);
  return category >= 0 && n.category === category ? 0.75 : 0;
}
