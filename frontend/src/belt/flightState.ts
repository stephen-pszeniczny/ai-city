// Whether the camera is mid-flight, and the request to skip to its end
// (a click or Escape during a flight finishes it instead of doing anything else).
let flying = false;
let skip = false;
const listeners = new Set<() => void>();
const notify = () => listeners.forEach((l) => l());

export const flightState = {
  flying: () => flying,
  start(): void {
    const was = flying;
    flying = true;
    skip = false;
    if (!was) notify();
  },
  end(): void {
    const was = flying;
    flying = false;
    skip = false;
    if (was) notify();
  },
  /** Call `listener` whenever a flight starts or ends; returns the way to stop. */
  subscribe(listener: () => void): () => void {
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  },
  skip(): void {
    if (flying) skip = true;
  },
  skipRequested: () => skip,
};

/**
 * True when opening a computer screen should be ignored: it would be a straight
 * line from wherever the camera is (through the hull) while a flight is running.
 */
export function blocksScreenOpen(s: { flying: boolean; to: { level: string } }): boolean {
  return s.flying && s.to.level === "screen";
}

/**
 * What Escape does: finish a flight, or else a level-up moment, first; otherwise
 * step out a level (not while typing).
 */
export function escapeAction(s: {
  flying: boolean;
  /** A level-up moment is playing. */
  celebrating?: boolean;
  inTextField: boolean;
  atBelt: boolean;
}): "skip" | "skipLevelUp" | "back" | "none" {
  if (s.flying) return "skip";
  if (s.celebrating) return "skipLevelUp";
  if (s.inTextField || s.atBelt) return "none";
  return "back";
}
