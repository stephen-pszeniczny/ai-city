// A tab that didn't make a mode switch keeps nothing from the old mode, in any building:
// it hears of the switch from the tab that did (BroadcastChannel), or learns it from its
// own mode check. It runs for the whole app, because the keys and the cached answers stay
// in memory with no screen open. No React or DOM code here.

import type { Query, QueryClient } from "@tanstack/react-query";

import { dropCareerKey, dropJobsKey, dropVaultKey, type Mode } from "./api.ts";
import { isCareerKey, modeChanged, onModeMessage } from "./career/gateView.ts";

export const MODE_CHANNEL = "aicity-mode";

/** The listening channel. Posting on it too means a tab never hears itself. */
let channel: BroadcastChannel | null = null;
/** Stops the watcher that's running: there is only ever one, also after a hot reload. */
let stopRunning: (() => void) | null = null;

/** Tells the other tabs the mode the engine has just switched to. */
export const announceMode = (mode: Mode) => channel?.postMessage({ mode });

/**
 * Forgets the three keys (which locks any open gate) and resets every answer chosen by
 * `reset`, so fetches under way are cancelled and watched answers are asked for again.
 * Career answers are removed outright (the badge, counts only with no mode in its key, is
 * only reset: the labels are still watching it). Writes that are finished are let go, as
 * their replies can hold text, and so are writes held back, so they're never sent.
 */
function dropEverything(client: QueryClient, reset: (query: Query) => boolean): void {
  dropCareerKey();
  dropVaultKey();
  dropJobsKey();
  client.removeQueries({
    predicate: ({ queryKey }) => isCareerKey(queryKey) && queryKey[0] !== "career-badge",
  });
  const writes = client.getMutationCache();
  for (const write of writes.getAll()) {
    if (write.state.status !== "pending" || write.state.isPaused) writes.remove(write);
  }
  void client.resetQueries({ predicate: reset });
}

/** Starts watching (stopping any watcher already running); returns the way to stop. */
export function watchMode(client: QueryClient): () => void {
  stopRunning?.();
  // The last mode known, kept while a reset leaves the cache without one.
  let known = client.getQueryData<Mode>(["mode"]);

  // The tab's own check. The cache calls this at once, before any screen is redrawn,
  // so the old data is gone by the time a screen hears of the new mode.
  const unsubscribe = client.getQueryCache().subscribe(({ type, query }) => {
    if (type !== "updated" || query.queryKey[0] !== "mode") return;
    const next = query.state.data as Mode | undefined;
    if (next === undefined) return;
    const changed = modeChanged(known, next);
    known = next;
    // Not the mode itself: this is its own update, and it holds the new answer.
    if (changed) dropEverything(client, ({ queryKey }) => queryKey[0] !== "mode");
  });

  // Another tab's switch, heard even while this one is hidden.
  const open = typeof BroadcastChannel === "function" ? new BroadcastChannel(MODE_CHANNEL) : null;
  channel = open;
  if (open) {
    open.onmessage = ({ data }) => {
      const next = onModeMessage(known, data);
      if (next === null) return;
      known = next;
      // Only a hint: the mode is reset too (gates go blank) and the engine asked again.
      dropEverything(client, () => true);
    };
  }

  const stop = () => {
    unsubscribe();
    open?.close();
    if (stopRunning !== stop) return;
    stopRunning = null;
    channel = null;
  };
  stopRunning = stop;
  return stop;
}
