// What Flight School's gate shows, when it asks the engine again (CareerGate.tsx), and
// what counts as a mode change (modeWatch.ts). No React or DOM code here.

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

export const isCareerKey = ([first]: readonly unknown[]) =>
  typeof first === "string" && first.startsWith("career-");

/** Fetches every open "career-..." query again and marks the rest out of date. */
export const recheckCareer = (client: QueryClient) =>
  client.invalidateQueries({ predicate: ({ queryKey }) => isCareerKey(queryKey) });

// --- When the mode changes ----------------------------------------------------

/** True only between two known, different modes. */
export const modeChanged = (previous: Mode | undefined, next: Mode | undefined) =>
  previous !== undefined && next !== undefined && previous !== next;

/**
 * The mode another tab says it switched to, if that's news here: a well-formed message
 * not naming the mode already known (with none known yet, any is news). Otherwise null.
 */
export function onModeMessage(own: Mode | undefined, message: unknown): Mode | null {
  const mode = (message as { mode?: unknown } | null | undefined)?.mode;
  if (mode !== "personal" && mode !== "sample") return null;
  return mode === own ? null : mode;
}

/**
 * Puts a write's reply in place of a cached answer, only if one is still there: a reply
 * that lands after a mode change must not bring the old mode's data back.
 */
export const replaceCached = <T>(client: QueryClient, key: readonly unknown[], value: T) => {
  client.setQueryData<T>(key, (old) => (old === undefined ? undefined : value));
};
