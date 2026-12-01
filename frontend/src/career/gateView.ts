// What Flight School's gate shows (CareerGate.tsx). No React or DOM code here.

import type { Mode } from "../api.ts";

export type GateView = "opening" | "error" | "locked" | "open";

/**
 * The error note only when the mode was never learned: after a failed refetch the last
 * known mode still decides, so the screen (and anything typed in it) stays. The engine
 * checks the key on every call, whatever shows here.
 */
export function gateView(
  mode: { status: "pending" | "error" | "success"; data: Mode | undefined },
  unlocked: boolean,
): GateView {
  if (mode.status === "pending") return "opening";
  if (mode.data === undefined) return "error";
  return mode.data === "personal" && !unlocked ? "locked" : "open";
}
