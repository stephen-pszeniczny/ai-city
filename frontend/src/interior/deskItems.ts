// The small personal things on each asteroid's desk, as pure numbers: which items a building has
// and where they stand on the desk top. Work units, x right, z toward the screen, origin at the
// robot's seat. The models are in deskItemModels.ts.
import type { BuildingId } from "../api.ts";
import { CURVED_DESK } from "./deskLayout.ts";

/**
 * One item. angleDeg: about the desk's arc centre from +z (negative is the robot's left).
 * inset: distance from the desk's inner edge, across the strip. yaw: turn in radians away from
 * facing the seat.
 */
export type DeskItemSpot = { kind: string; angleDeg: number; inset: number; yaw: number };

type AsteroidId = Exclude<BuildingId, "planner" | "finance">;

/** Each item's footprint radius (work units): the clearances are measured with it. */
export const ITEM_RADIUS: Record<string, number> = {
  dish: 0.105,
  folders: 0.13,
  orb: 0.09,
  logbook: 0.09,
  parcels: 0.135,
  letterTray: 0.125,
  dumbbell: 0.12,
  bottle: 0.05,
  blueprint: 0.075,
  wrench: 0.07,
  frame: 0.125,
  mug: 0.12,
  books: 0.115,
  crystal: 0.07,
};

// Two spots on the desk top, chosen against the building view's camera (behind the robot, to its
// left on screen): A is the desk's front corner on the robot's left (x negative) beside the left
// side monitor, in the clear; B is behind the keyboard to the right of the main screen's foot.
const A = { angleDeg: -54, inset: 0.2 };
const B = { angleDeg: 20, inset: 0.5 };

/** Every asteroid's items: its signature item at A, the second at B (the station has none). */
export const DESK_ITEMS: Record<AsteroidId, DeskItemSpot[]> = {
  jobs: [
    { kind: "dish", ...A, yaw: 0.3 },
    { kind: "folders", ...B, yaw: -0.2 },
  ],
  career: [
    { kind: "orb", ...A, yaw: 0 },
    { kind: "logbook", ...B, yaw: 0.25 },
  ],
  mail: [
    { kind: "parcels", ...A, yaw: 0.2 },
    { kind: "letterTray", ...B, yaw: -0.15 },
  ],
  gym: [
    { kind: "dumbbell", ...A, yaw: 0.5 },
    { kind: "bottle", ...B, yaw: 0 },
  ],
  projects: [
    { kind: "blueprint", ...A, yaw: -0.4 },
    { kind: "wrench", ...B, yaw: 0.6 },
  ],
  relationships: [
    { kind: "frame", ...A, yaw: 0.15 },
    { kind: "mug", ...B, yaw: 0.8 },
  ],
  library: [
    { kind: "books", ...A, yaw: -0.2 },
    { kind: "crystal", ...B, yaw: 0 },
  ],
};

export function deskItemsFor(id: BuildingId): DeskItemSpot[] {
  return (DESK_ITEMS as Partial<Record<BuildingId, DeskItemSpot[]>>)[id] ?? [];
}

/** Where an item stands: x, z and the desk top's y, plus the turn that faces it to the seat. */
export function itemPlace(spot: DeskItemSpot): { x: number; y: number; z: number; yaw: number } {
  const a = (spot.angleDeg * Math.PI) / 180;
  const r = CURVED_DESK.innerR + spot.inset;
  const x = r * Math.sin(a);
  const z = CURVED_DESK.centreZ + r * Math.cos(a);
  return { x, y: CURVED_DESK.topY, z, yaw: Math.atan2(-x, -z) + spot.yaw };
}
