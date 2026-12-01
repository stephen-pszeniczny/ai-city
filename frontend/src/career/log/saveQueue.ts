// The write-up's autosave. At most one save runs at a time and the newest text goes
// next, so an older save can never land after a newer one. No React or DOM code here.

import { isOtherMonthRefusal } from "./proposalView.ts";

const LOCKED = "The write-up is locked once it's been analysed.";

export type SaveState =
  { kind: "saved" } | { kind: "saving" } | { kind: "error"; message: string; locked: boolean };

/** The save was refused because the log has moved to another month. */
export const isMonthChanged = (state: SaveState) =>
  state.kind === "error" && isOtherMonthRefusal(state.message);

/**
 * Whether leaving should ask first: a save failed and the text is still unsaved. A locked
 * write-up doesn't ask (it can't be saved). A save on its way keeps the last answer.
 */
export function warnOnLeave(state: SaveState, unsaved: boolean, before: boolean): boolean {
  if (state.kind === "saving") return before;
  return state.kind === "error" && !state.locked && unsaved;
}

/** A log view with the mode it was loaded in. */
export interface Shown<V> {
  mode: string;
  view: V;
}

/**
 * Which log view the write-up shows. Unsaved text keeps its own month on screen when the
 * log moves on, so nothing typed disappears. Never across a mode change: the other
 * mode's view is let go, typing and all.
 */
export const shownView = <V extends { month: string }>(
  held: Shown<V> | undefined,
  latest: Shown<V>,
  holding: boolean,
): Shown<V> =>
  holding && held?.mode === latest.mode && latest.view.month !== held.view.month ? held : latest;

/**
 * Whether leaving the write-up saves what's still waiting. Not once the app has left the
 * mode it was typed in, or while that mode is being asked for again.
 */
export const flushOnLeave = (typedIn: string, now: string | undefined) => now === typedIn;

export function createSaveQueue({
  save,
  delayMs,
  onState,
}: {
  save: (text: string) => Promise<void>;
  delayMs: number;
  onState: (state: SaveState) => void;
}) {
  let waiting: string | null = null; // typed, not yet sent
  let inFlight: Promise<boolean> | null = null;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let failed: string | null = null; // text a save refused, kept as unsaved
  let stopped = false; // refused for good (locked, or the month changed): send nothing more

  const stopTimer = () => {
    clearTimeout(timer);
    timer = undefined;
  };

  /** Send what's waiting once nothing else is being sent. True when all is saved. */
  function send(): Promise<boolean> {
    if (stopped) return Promise.resolve(false);
    if (inFlight) return inFlight.then((ok) => (ok ? send() : false));
    const text = waiting;
    if (text === null) return Promise.resolve(failed === null);
    waiting = null;
    onState({ kind: "saving" });
    inFlight = save(text).then(
      () => {
        inFlight = null;
        failed = null;
        if (waiting === null) onState({ kind: "saved" });
        else if (timer === undefined) void send();
        return true;
      },
      (err: unknown) => {
        inFlight = null;
        const message = err instanceof Error ? err.message : "Couldn't save.";
        if (waiting === null) failed = text;
        const locked = message === LOCKED;
        if (locked || isOtherMonthRefusal(message)) stopped = true;
        onState({ kind: "error", message, locked });
        // Newer text whose pause is already over goes now, not at the next keystroke.
        if (!stopped && waiting !== null && timer === undefined) return send();
        return false;
      },
    );
    return inFlight;
  }

  return {
    change(text: string) {
      if (stopped) return;
      waiting = text;
      failed = null;
      stopTimer();
      timer = setTimeout(() => {
        timer = undefined;
        if (!inFlight) void send();
      }, delayMs);
    },
    /** Save now (before leaving, or before analysis). True when nothing is unsaved. */
    flush(): Promise<boolean> {
      stopTimer();
      if (waiting === null && failed !== null) waiting = failed; // try again
      return send();
    },
    /** Give up on unsaved text (it can't be saved and the owner is moving on). */
    abandon() {
      stopTimer();
      waiting = null;
      failed = null;
    },
    /** Drop unsaved text and send nothing more, even after a save already on its way. */
    stop() {
      stopped = true;
      this.abandon();
    },
    /** Whether any typed text isn't saved yet. */
    dirty: () => waiting !== null || inFlight !== null || failed !== null,
    /**
     * Stop the waiting timer (the screen has gone). The queue still works if used again:
     * React's StrictMode runs the cleanup and then keeps the same queue.
     */
    dispose() {
      stopTimer();
    },
  };
}

export type SaveQueue = ReturnType<typeof createSaveQueue>;
