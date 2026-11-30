// Where each orb sits: the approved mockup's 3D force layout, run once up front. The
// random start is seeded from the data, so the same web has the same shape on every open.

import type { WebGraph } from "../../api.ts";
import type { Scene } from "./graph.ts";

const MODULUS = 2147483647;

/** The mockup's Park-Miller generator: numbers from 0 to 1. */
export function random(seed: number): () => number {
  let state = seed % MODULUS || 1; // 0 would stay 0 forever
  return () => (state = (state * 16807) % MODULUS) / MODULUS;
}

/** A hash (FNV-1a) of the node ids, in any order, as a seed the generator accepts. */
export function seedFrom(g: WebGraph): number {
  const ids = g.nodes
    .map((n) => n.id)
    .sort()
    .join("\n");
  let hash = 0x811c9dc5;
  for (let i = 0; i < ids.length; i++) {
    hash = Math.imul(hash ^ ids.charCodeAt(i), 0x01000193);
  }
  return ((hash >>> 0) % (MODULUS - 1)) + 1;
}

const STEPS = 340;
const REPULSION = -900;
const REPULSION_CUTOFF = 160000; // squared distance
const EVIDENCE_WEIGHT = 0.22;
const HUB_RING = 190;
const HUB_TILT = 26;
const HUB_PULL = 0.02;
const CENTRE_PULL = 0.0016;
const DAMPING = 0.82;
const MAX_SPEED = 12;
// Seeded unevenness, so the web looks grown rather than drawn (the owner, 2026-11-29).
const EVIDENCE_REST = [3, 38] as const; // spike lengths: mostly short, a few long
const EVIDENCE_PULL = [0.05, 0.2] as const; // and how firmly each is held
const LINK_REST_SPREAD = 0.35; // other links: ±35 % of their natural length
const WEIGHT_SPREAD = 0.45; // how hard each orb pushes: ±45 %
const HUB_RADIUS_SPREAD = 0.15; // hubs: ±15 % off the ring
const HUB_ANGLE_SPREAD = 0.2; // radians, either way
const HUB_HEIGHT_SPREAD = 70; // up or down, on top of the ring's tilt

/** x, y, z for each node of the scene, in its order. */
export function layout(scene: Scene, seed: number): Float32Array {
  const rnd = random(seed);
  const { nodes } = scene;
  const count = nodes.length;
  const P = new Float64Array(count * 3);
  const V = new Float64Array(count * 3);
  const weight = nodes.map(
    (n) => (n.kind === "evidence" ? EVIDENCE_WEIGHT : 1) * (1 + (rnd() - 0.5) * 2 * WEIGHT_SPREAD),
  );
  const core = nodes.findIndex((n) => n.kind === "overview");

  // Start each category on its own side of the circle.
  nodes.forEach((n, i) => {
    const a = (Math.max(0, n.category - 1) / 7) * Math.PI * 2;
    P[i * 3] = Math.cos(a) * 140 + (rnd() - 0.5) * 120;
    P[i * 3 + 1] = (rnd() - 0.5) * 120;
    P[i * 3 + 2] = Math.sin(a) * 140 + (rnd() - 0.5) * 120;
  });

  const springs = scene.links.map(({ a, b, s }) => {
    const A = nodes[a]!.kind;
    const B = nodes[b]!.kind;
    const evidence = A === "evidence" || B === "evidence";
    return {
      a: a * 3,
      b: b * 3,
      rest: evidence
        ? EVIDENCE_REST[0] + rnd() ** 2 * (EVIDENCE_REST[1] - EVIDENCE_REST[0])
        : (A === "hub" || B === "hub" ? 55 : 65) * (1 + (rnd() - 0.5) * 2 * LINK_REST_SPREAD),
      pull: evidence ? EVIDENCE_PULL[0] + rnd() * (EVIDENCE_PULL[1] - EVIDENCE_PULL[0]) : 0.06 * s,
    };
  });

  const hubs = nodes.flatMap((n, i) => {
    if (n.kind !== "hub") return [];
    const slot = ((n.category - 1) / 7) * Math.PI * 2;
    const a = slot + (rnd() - 0.5) * 2 * HUB_ANGLE_SPREAD;
    const r = HUB_RING * (1 + (rnd() - 0.5) * 2 * HUB_RADIUS_SPREAD);
    const y = Math.sin(slot * 2) * HUB_TILT + (rnd() - 0.5) * 2 * HUB_HEIGHT_SPREAD;
    return [{ at: i * 3, place: [Math.cos(a) * r, y, Math.sin(a) * r] }];
  });

  const step = (alpha: number) => {
    // Every pair pushes apart.
    for (let i = 0; i < count; i++) {
      const x = i * 3;
      for (let j = i + 1; j < count; j++) {
        const y = j * 3;
        const dx = P[x]! - P[y]!;
        const dy = P[x + 1]! - P[y + 1]!;
        const dz = P[x + 2]! - P[y + 2]!;
        const r2 = dx * dx + dy * dy + dz * dz + 0.01;
        if (r2 > REPULSION_CUTOFF) continue;
        const f = ((REPULSION * weight[i]! * weight[j]!) / r2) * alpha;
        const k = f / Math.sqrt(r2);
        V[x]! -= dx * k;
        V[x + 1]! -= dy * k;
        V[x + 2]! -= dz * k;
        V[y]! += dx * k;
        V[y + 1]! += dy * k;
        V[y + 2]! += dz * k;
      }
    }
    // Links pull toward their rest length.
    for (const { a, b, rest, pull } of springs) {
      const dx = P[b]! - P[a]!;
      const dy = P[b + 1]! - P[a + 1]!;
      const dz = P[b + 2]! - P[a + 2]!;
      const length = Math.sqrt(dx * dx + dy * dy + dz * dz) + 1e-6;
      const k = ((length - rest) / length) * pull * alpha;
      V[a]! += dx * k;
      V[a + 1]! += dy * k;
      V[a + 2]! += dz * k;
      V[b]! -= dx * k;
      V[b + 1]! -= dy * k;
      V[b + 2]! -= dz * k;
    }
    // Hubs are held gently on a tilted ring.
    for (const { at, place } of hubs) {
      for (let k = 0; k < 3; k++) V[at + k]! += (place[k]! - P[at + k]!) * HUB_PULL * alpha;
    }
    // The Overview stays at the centre; everything else moves.
    if (core >= 0) {
      P.fill(0, core * 3, core * 3 + 3);
      V.fill(0, core * 3, core * 3 + 3);
    }
    for (let i = 0; i < count; i++) {
      if (i === core) continue;
      const x = i * 3;
      for (let k = x; k < x + 3; k++) V[k] = (V[k]! - P[k]! * CENTRE_PULL * alpha) * DAMPING;
      const speed = Math.hypot(V[x]!, V[x + 1]!, V[x + 2]!);
      const limit = speed > MAX_SPEED ? MAX_SPEED / speed : 1;
      for (let k = x; k < x + 3; k++) {
        V[k]! *= limit;
        P[k]! += V[k]!;
      }
    }
  };

  for (let k = 0; k < STEPS; k++) step(1 - k / 400);
  return Float32Array.from(P);
}
