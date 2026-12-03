// Which flush display hangs where in each station room, as plain data. Every panel in a room is
// its own kind (never repeated); the two rooms share none. "bars" and "wave" are the hallway's
// (and the side monitors') life-support and telemetry pictures.

export const PANEL_KINDS = [
  "bars",
  "wave",
  "nav",
  "station",
  "comms",
  "power",
  "orbit",
  "security",
  "locks",
  "access",
] as const;
export type PanelKind = (typeof PANEL_KINDS)[number];

/** Canvas design sizes (drawn in these units): the room panels are 1.0 x 1.35, the older ones 2:3. */
export const PANEL_DESIGN = {
  room: { w: 256, h: 346 },
  classic: { w: 256, h: 384 },
} as const;

export const isClassic = (k: PanelKind) => k === "bars" || k === "wave";

type Module = "planner" | "finance";

/** Far wall (three, front to back), the door wall (one) and the back wall (planner only). */
export const ROOM_PANELS: Record<Module, { far: PanelKind[]; door: PanelKind; back: PanelKind[] }> =
  {
    planner: { far: ["nav", "station", "comms"], door: "bars", back: ["orbit", "power"] },
    finance: { far: ["security", "locks", "access"], door: "wave", back: [] },
  };
