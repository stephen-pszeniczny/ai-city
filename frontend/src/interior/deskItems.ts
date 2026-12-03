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

/** Each item's footprint radius (work units): the clearances are measured with it. */
export const ITEM_RADIUS: Record<string, number> = {
  dish: 0.08,
  folders: 0.11,
  rocket: 0.07,
  logbook: 0.09,
  parcels: 0.1,
  letterTray: 0.11,
  dumbbell: 0.1,
  bottle: 0.04,
  blueprint: 0.1,
  wrench: 0.1,
  frame: 0.09,
  mug: 0.05,
  books: 0.09,
  crystal: 0.06,
};

// Two spots on the strip, behind the keyboard, either side of the main screen's foot: clear of
// the mouse, the gadget, the side monitors' stands and the projector.
const L = -22;
const R = 22;
const INSET = 0.5;

/** Every asteroid's items (the station's rooms have none). */
export const DESK_ITEMS: Record<string, DeskItemSpot[]> = {
  jobs: [
    { kind: "dish", angleDeg: L, inset: INSET, yaw: 0.3 },
    { kind: "folders", angleDeg: R, inset: INSET, yaw: -0.2 },
  ],
  career: [
    { kind: "rocket", angleDeg: L, inset: INSET, yaw: 0 },
    { kind: "logbook", angleDeg: R, inset: INSET, yaw: 0.25 },
  ],
  mail: [
    { kind: "parcels", angleDeg: L, inset: INSET, yaw: 0.2 },
    { kind: "letterTray", angleDeg: R, inset: INSET, yaw: -0.15 },
  ],
  gym: [
    { kind: "dumbbell", angleDeg: L, inset: INSET, yaw: 0.5 },
    { kind: "bottle", angleDeg: R, inset: INSET, yaw: 0 },
  ],
  projects: [
    { kind: "blueprint", angleDeg: L, inset: INSET, yaw: -0.4 },
    { kind: "wrench", angleDeg: R, inset: INSET, yaw: 0.6 },
  ],
  relationships: [
    { kind: "frame", angleDeg: L, inset: INSET, yaw: 0.15 },
    { kind: "mug", angleDeg: R, inset: INSET, yaw: 0.8 },
  ],
  library: [
    { kind: "books", angleDeg: L, inset: INSET, yaw: -0.2 },
    { kind: "crystal", angleDeg: R, inset: INSET, yaw: 0 },
  ],
};

export function deskItemsFor(id: BuildingId): DeskItemSpot[] {
  return DESK_ITEMS[id] ?? [];
}

/** Where an item stands: x, z and the desk top's y, plus the turn that faces it to the seat. */
export function itemPlace(spot: DeskItemSpot): { x: number; y: number; z: number; yaw: number } {
  const a = (spot.angleDeg * Math.PI) / 180;
  const r = CURVED_DESK.innerR + spot.inset;
  const x = r * Math.sin(a);
  const z = CURVED_DESK.centreZ + r * Math.cos(a);
  return { x, y: CURVED_DESK.topY, z, yaw: Math.atan2(-x, -z) + spot.yaw };
}
