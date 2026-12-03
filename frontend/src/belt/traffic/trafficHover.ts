// Hovering a rocket: which one a pointer ray crosses, and the words its label shows.
// Pure (no three.js), so Node's test runner can load it. The label says only where the
// rocket is going, never anything about the person.
import type { BuildingId } from "../../api";
import type { Destination } from "./trafficSchedule.ts";

type Vec3 = { x: number; y: number; z: number };

/**
 * The id of the nearest rocket whose bounding sphere the ray crosses (ahead of its origin),
 * or null. `dir` is a unit vector. Allocates nothing.
 */
export function pickRocket(
  ray: { origin: Vec3; dir: Vec3 },
  flights: readonly { id: number; at: Vec3; radius: number }[],
): number | null {
  const { origin: o, dir: d } = ray;
  let best: number | null = null;
  let bestT = Infinity;
  for (let i = 0; i < flights.length; i++) {
    const f = flights[i]!;
    const cx = f.at.x - o.x;
    const cy = f.at.y - o.y;
    const cz = f.at.z - o.z;
    const along = cx * d.x + cy * d.y + cz * d.z;
    const rr = f.radius * f.radius;
    const dist2 = cx * cx + cy * cy + cz * cz - along * along;
    if (dist2 > rr) continue;
    // Ahead of the origin; a ray that starts inside a sphere counts as crossing it.
    const enter = along - Math.sqrt(rr - dist2);
    const exit = along + Math.sqrt(rr - dist2);
    if (exit < 0) continue;
    const t = Math.max(enter, 0);
    if (t < bestT) {
      bestT = t;
      best = f.id;
    }
  }
  return best;
}

/**
 * "To {name}", "Home to {name}", "Outbound" or "To the station". Empty while a building's
 * name has not loaded (the label then stays hidden).
 */
export function hoverText(dest: Destination, names: Record<BuildingId, string>): string {
  if (dest.kind === "outbound") return "Outbound";
  if (dest.kind === "station") return "To the station";
  const name = names[dest.id];
  if (!name) return "";
  return dest.home ? `Home to ${name}` : `To ${name}`;
}
