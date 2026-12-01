// What Flight School's gate shows, and when it asks the engine again (CareerGate.tsx).
// No React or DOM code here.

import type { QueryClient } from "@tanstack/react-query";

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

// --- When the engine comes back ----------------------------------------------

// A restart drops the engine's lock key, and the screen kept up meanwhile makes no
// keyed call by itself. So once the mode check works again, the career queries are
// fetched again, and a "locked" answer brings the lock back (api.ts).

/** TanStack Query's record of a query: a success keeps the last failure's time. */
interface Checked {
  status: "pending" | "error" | "success";
  errorUpdatedAt: number;
}

/** Where a newly mounted gate starts: failures already recovered from need nothing. */
export const handledAtMount = ({ status, errorUpdatedAt }: Checked) =>
  status === "success" ? errorUpdatedAt : 0;

/**
 * The time of the failure just recovered from, or null if there's nothing new. The last
 * status isn't enough: with no data, a retry goes from "error" to "pending" first.
 */
export const recoveredAt = (handled: number, { status, errorUpdatedAt }: Checked) =>
  status === "success" && errorUpdatedAt > handled ? errorUpdatedAt : null;

/** Fetches every open "career-..." query again and marks the rest out of date. */
export const recheckCareer = (client: QueryClient) =>
  client.invalidateQueries({
    predicate: ({ queryKey: [first] }) => typeof first === "string" && first.startsWith("career-"),
  });
