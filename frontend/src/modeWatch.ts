// A tab that didn't make a mode switch keeps no career data from the old mode: it hears
// of the switch from the tab that did (BroadcastChannel), or learns it from its own mode
// check. It runs for the whole app, because the key and the cached answers stay in
// memory with no Flight School screen open. No React or DOM code here.

import type { QueryClient } from "@tanstack/react-query";

import { dropCareerKey, type Mode } from "./api.ts";
import { isCareerKey, modeChanged, onModeMessage } from "./career/gateView.ts";

export const MODE_CHANNEL = "aicity-mode";

/** The listening channel. Posting on it too means a tab never hears itself. */
let channel: BroadcastChannel | null = null;

/** Tells the other tabs the mode the engine has just switched to. */
export const announceMode = (mode: Mode) => channel?.postMessage({ mode });

/**
 * Forgets the key (which locks any open gate) and every career answer. The belt's badge
 * (counts only, no mode in its key) is reset instead: the labels are still watching it,
 * and removing it would leave them showing old counts. Finished writes are let go too,
 * as their replies can hold text.
 */
function dropCareer(client: QueryClient): void {
  dropCareerKey();
  client.removeQueries({
    predicate: ({ queryKey }) => isCareerKey(queryKey) && queryKey[0] !== "career-badge",
  });
  void client.resetQueries({ queryKey: ["career-badge"] });
  const writes = client.getMutationCache();
  for (const write of writes.getAll()) {
    if (write.state.status !== "pending") writes.remove(write);
  }
}

/** Starts watching; the returned function stops. */
export function watchMode(client: QueryClient): () => void {
  // The last mode known, kept while a reset leaves the cache without one.
  let known = client.getQueryData<Mode>(["mode"]);

  // The tab's own check. The cache calls this at once, before any screen is redrawn,
  // so nothing of the new mode exists yet when the old data goes.
  const unsubscribe = client.getQueryCache().subscribe(({ type, query }) => {
    if (type !== "updated" || query.queryKey[0] !== "mode") return;
    const next = query.state.data as Mode | undefined;
    if (next === undefined) return;
    const changed = modeChanged(known, next);
    known = next;
    if (changed) dropCareer(client);
  });

  // Another tab's switch, heard even while this one is hidden.
  const open = typeof BroadcastChannel === "function" ? new BroadcastChannel(MODE_CHANNEL) : null;
  channel = open;
  if (open) {
    open.onmessage = ({ data }) => {
      const next = onModeMessage(known, data);
      if (next === null) return;
      known = next;
      dropCareer(client);
      // Only a hint: the mode is forgotten (gates go blank) and the engine asked again.
      void client.resetQueries({ queryKey: ["mode"] });
    };
  }

  return () => {
    unsubscribe();
    open?.close();
    if (channel === open) channel = null;
  };
}
