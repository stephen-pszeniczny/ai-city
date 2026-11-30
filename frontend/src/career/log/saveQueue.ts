// The write-up's autosave. At most one save runs at a time and the newest text goes
// next, so an older save can never land after a newer one. No React or DOM code here.

const LOCKED = "The write-up is locked once it's been analysed.";

export type SaveState =
  { kind: "saved" } | { kind: "saving" } | { kind: "error"; message: string; locked: boolean };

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
  let disposed = false;
  let locked = false; // refused for good: send nothing more

  const stopTimer = () => {
    clearTimeout(timer);
    timer = undefined;
  };

  /** Send what's waiting once nothing else is being sent. True when all is saved. */
  function send(): Promise<boolean> {
    if (locked) return Promise.resolve(false);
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
        else if (timer === undefined && !disposed) void send();
        return true;
      },
      (err: unknown) => {
        inFlight = null;
        const message = err instanceof Error ? err.message : "Couldn't save.";
        if (waiting === null) failed = text;
        if (message === LOCKED) locked = true;
        onState({ kind: "error", message, locked });
        return false;
      },
    );
    return inFlight;
  }

  return {
    change(text: string) {
      if (locked) return;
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
    /** Give up on unsaved text (the write-up is locked and the owner is moving on). */
    abandon() {
      stopTimer();
      waiting = null;
      failed = null;
    },
    /** Whether any typed text isn't saved yet. */
    dirty: () => waiting !== null || inFlight !== null || failed !== null,
    /** Stop the waiting timer (the screen has gone). */
    dispose() {
      disposed = true;
      stopTimer();
    },
  };
}

export type SaveQueue = ReturnType<typeof createSaveQueue>;
