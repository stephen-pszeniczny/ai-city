// Belt events: the page asks the backend now and then for the data rockets to fly. An event is a
// route and an id, nothing else. The first answer only sets the cursor (so a reload replays
// nothing); after that, events past the cursor launch in id order. The server reads its own
// current mode, and each mode has its own ids, so a mode change starts over from that mode's
// newest id and launches nothing; an answer that comes back for a mode that is no longer the
// current one is dropped.
import { useQuery } from "@tanstack/react-query";
import { useRef } from "react";

import { getBeltEvents, type Mode } from "../../api.ts";
import type { BeltRoute } from "./beltRoute.ts";

/** How often the page asks (milliseconds), besides straight after Flight School approves a resume change or a new project is saved. */
export const BELT_POLL_MS = 30_000;

/** The query key every belt-events query starts with (the Flight School page and the project form invalidate it). */
export const BELT_EVENTS_KEY = "belt-events";

export type CursorState = { mode: Mode | null; cursor: number | null };
export type BeltReply = {
  events: { id: number; route: BeltRoute }[];
  latest: number;
  /** The mode the server read: its own current one. */
  mode: Mode;
};

/**
 * Where the cursor goes after a reply, and which routes to launch (in id order). Pure.
 * A reply naming a different mode than the one asked about is dropped. Nothing launches on the first answer, on a mode change, or when the newest id is below the
 * cursor (the database was swapped under us): the cursor then goes to `latest`. A reply carries
 * at most 20 events, so the cursor moves only as far as the last event it sent.
 */
export function nextCursor(
  state: CursorState,
  reply: BeltReply,
  mode: Mode,
): { cursor: number | null; launch: BeltRoute[] } {
  // The page's cached mode can lag a switch on the server: an answer from the other database is dropped whole.
  if (reply.mode !== mode) return { cursor: state.mode === mode ? state.cursor : null, launch: [] };
  if (state.cursor === null || state.mode !== mode || reply.latest < state.cursor) {
    return { cursor: reply.latest, launch: [] };
  }
  const after = state.cursor;
  const fresh = reply.events.filter((e) => e.id > after).sort((a, b) => a.id - b.id);
  return {
    cursor: fresh.length > 0 ? fresh[fresh.length - 1]!.id : after,
    launch: fresh.map((e) => e.route),
  };
}

/** Kept for the whole page session, not per mount, so leaving the belt for a Flight School page and coming back still finds the new event. A reload starts empty. */
const session: CursorState = { mode: null, cursor: null };

/** For tests: start the page session afresh, and look at it. */
export const resetBeltSession = (): void => {
  session.mode = null;
  session.cursor = null;
};
export const peekBeltSession = (): Readonly<CursorState> => session;

/**
 * The query behind the hook. `currentMode` is read when the answer arrives: an answer for a mode that
 * is no longer current is dropped, and so is one the server says it read from the other mode.
 */
export function beltEventsQuery(
  mode: Mode | undefined,
  currentMode: () => Mode | undefined,
  onRoute: (route: BeltRoute) => void,
) {
  return {
    queryKey: [BELT_EVENTS_KEY, mode],
    enabled: mode !== undefined,
    refetchInterval: BELT_POLL_MS,
    retry: false,
    staleTime: 0,
    gcTime: 0,
    queryFn: async (): Promise<null> => {
      const asked = mode!;
      const reply = await getBeltEvents(session.mode === asked ? (session.cursor ?? 0) : 0, asked);
      if (currentMode() !== asked || reply.mode !== asked) return null;
      const next = nextCursor(session, reply, asked);
      session.mode = asked;
      session.cursor = next.cursor;
      for (const route of next.launch) onRoute(route);
      return null;
    },
  };
}

/** Poll the belt events while the belt shows; `onRoute` is told each route to fly. */
export function useBeltEvents(mode: Mode | undefined, onRoute: (route: BeltRoute) => void): void {
  const current = useRef({ mode, onRoute });
  current.current = { mode, onRoute };
  useQuery(
    beltEventsQuery(
      mode,
      () => current.current.mode,
      (route) => current.current.onRoute(route),
    ),
  );
}
