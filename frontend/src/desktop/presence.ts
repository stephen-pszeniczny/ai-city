// The page's presence: it outlives the URL view so it can fade out after Back.
import type { BuildingId } from "../api";
import type { View } from "../belt/levels";
import { phaseDone, type ScreenPhase } from "./opening.ts";

export type Presence = { id: BuildingId; phase: ScreenPhase; startedAt: number } | null;

/** React to the view changing (call whenever it does). */
export function nextPresence(prev: Presence, view: View, now: number): Presence {
  if (view.level === "screen") {
    if (prev && prev.id === view.id && prev.phase !== "closing") return prev;
    return { id: view.id, phase: "opening", startedAt: now };
  }
  if (!prev || prev.phase === "closing") return prev;
  return { id: prev.id, phase: "closing", startedAt: now };
}

/** Move opening to open and closing to gone once their time is up. */
export function settlePresence(prev: Presence, now: number, reducedMotion: boolean): Presence {
  if (!prev || prev.phase === "open") return prev;
  if (!phaseDone(prev.phase, now - prev.startedAt, reducedMotion)) return prev;
  return prev.phase === "opening" ? { ...prev, phase: "open" } : null;
}
