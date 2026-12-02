// The station's hatch door: slides open as the camera waits at the dock and shuts
// after a flight out passes it. Kept in memory only. Time is always passed in
// (performance.now() milliseconds), never read here, so it can be tested.
import { LOOK } from "./look.ts";
import type { Route } from "./stationRoute.ts";

/** 0 closed to 1 open, eased. */
const smooth = (u: number) => u * u * (3 - 2 * u);

/** `prev` is the motion this one replaced: it keeps playing until `startMs`. */
type Move = { from: number; to: number; startMs: number; durMs: number; prev: Move | null };

/** A door standing still at `value`. */
const still = (value: number): Move => ({
  from: value,
  to: value,
  startMs: 0,
  durMs: 0,
  prev: null,
});

let move: Move = still(0);

function at(m: Move, nowMs: number): number {
  if (Number.isNaN(nowMs)) return m.to; // an unusable time: show where the door ends up
  if (m.prev && nowMs < m.startMs) return at(m.prev, nowMs);
  if (m.durMs <= 0 || nowMs >= m.startMs + m.durMs) return m.to;
  if (nowMs <= m.startMs) return m.from;
  return m.from + (m.to - m.from) * smooth((nowMs - m.startMs) / m.durMs);
}

/** Start moving to `to` at `startMs`, from wherever the door is by then. */
function go(to: 0 | 1, startMs: number, fullSeconds: number) {
  if (!Number.isFinite(startMs)) {
    move = still(to); // no usable start: just be there
    return;
  }
  // A pending move that starts no earlier than this one is replaced by it.
  let old = move;
  while (old.prev && startMs <= old.startMs) old = old.prev;
  const from = at(old, startMs);
  move = { from, to, startMs, durMs: fullSeconds * 1000 * Math.abs(to - from), prev: old };
}

export const hatchDoor = {
  /** How open the door is at `nowMs`: 0 closed to 1 open. */
  amount(nowMs: number): number {
    return at(move, nowMs);
  },
  /** Start sliding open at `startMs`, from the current amount. */
  openAt(startMs: number): void {
    go(1, startMs, LOOK.flights.hatchDoor.openSeconds);
  },
  /** Start sliding shut at `startMs`, from the current amount. */
  closeAt(startMs: number): void {
    go(0, startMs, LOOK.flights.hatchDoor.closeSeconds);
  },
  snapOpen(): void {
    move = still(1);
  },
  snapClosed(): void {
    move = still(0);
  },
  isOpen(nowMs: number): boolean {
    return at(move, nowMs) > 0.95;
  },
  resetForTests(): void {
    move = still(0);
  },
};

/** What a flight asks of the door: plain data, applied by the camera rig. */
export type DoorCommand =
  | { kind: "openAt"; atMs: number }
  | { kind: "closeAt"; atMs: number }
  | { kind: "snapOpen" }
  | { kind: "snapClosed" };

export type DoorContext = {
  direction: "in" | "out" | "between";
  /** The flight starts inside the station (so the door must already be open). */
  startsInside?: boolean;
};

/**
 * The door commands for a flight starting at `startMs`. In and between: open at
 * each hatch stop, or at once if the route never stops there (it starts at or
 * past the dock, or inside). Out: shut as the camera passes the dock, or at once
 * if it never gets there.
 */
export function doorPlan(route: Route, startMs: number, ctx: DoorContext): DoorCommand[] {
  if (ctx.direction === "out") {
    // Never a jump: opening from where the door is does nothing if it is already open.
    const open: DoorCommand[] = ctx.startsInside ? [{ kind: "openAt", atMs: startMs }] : [];
    const atMs = startMs + (route.dockPass ?? 0) * 1000;
    return [...open, { kind: "closeAt", atMs }];
  }
  const hatch = route.stops.filter((s) => s.kind === "hatch");
  if (hatch.length === 0)
    return [
      ctx.direction === "between" && ctx.startsInside
        ? { kind: "snapOpen" }
        : { kind: "openAt", atMs: startMs },
    ];
  // The door starts opening a little before the camera reaches the dock (never before the flight).
  const lead = LOOK.flights.hatchDoor.openLeadSeconds;
  return hatch.map((s): DoorCommand => ({
    kind: "openAt",
    atMs: startMs + Math.max(0, s.at - lead) * 1000,
  }));
}

/** A flight that finished (or was skipped, or jumped): open if it ended in a room, else shut. */
export function doorEnd(endsInRoom: boolean): DoorCommand[] {
  return [{ kind: endsInRoom ? "snapOpen" : "snapClosed" }];
}

/** Carry out door commands on the door. */
export function applyDoor(commands: DoorCommand[]): void {
  for (const c of commands) {
    if (c.kind === "openAt") hatchDoor.openAt(c.atMs);
    else if (c.kind === "closeAt") hatchDoor.closeAt(c.atMs);
    else if (c.kind === "snapOpen") hatchDoor.snapOpen();
    else hatchDoor.snapClosed();
  }
}
