// Opening a platform is the check: this opens its login page and records a "nothing new"
// check for the week (once), then offers a 5-second Undo. Used by the Platforms page and
// the Sunday check-in, so the two behave the same.
import { useQueryClient } from "@tanstack/react-query";
import { useState, type ReactNode } from "react";

import { openPlatform, undoCheck, type PlatformCard } from "../api";
import { useUndoToast } from "../ui/KitMotion";
import { runUndo } from "../vault/undo";

const KEYS = ["jobs-platforms", "jobs-week", "jobs-badge", "jobs-projects", "sidework"];

export function useOpenPlatform(): {
  open: (card: PlatformCard) => void;
  refresh: () => Promise<unknown>;
  undo: ReturnType<typeof useUndoToast>;
  setError: (message: string | null) => void;
  node: ReactNode;
} {
  const client = useQueryClient();
  const undo = useUndoToast();
  const [error, setError] = useState<string | null>(null);

  const refresh = () =>
    Promise.all(KEYS.map((key) => client.invalidateQueries({ queryKey: [key] })));

  function open(card: PlatformCard) {
    // Inside the click handler, so the browser allows the new tab.
    window.open(card.url, "_blank", "noopener");
    if (!card.counts) return;
    setError(null);
    openPlatform(card.id)
      .then(async (result) => {
        await refresh();
        const checkId = result.check_id;
        if (checkId === null) return;
        undo.show(`${card.name} checked · nothing new`, () => {
          void runUndo(() => undoCheck(checkId), refresh, (m) => setError(m));
        });
      })
      .catch((err: Error) => setError(err.message));
  }

  const node = (
    <>
      {undo.node}
      {error && (
        <p className="sw-error" role="alert">
          {error}
        </p>
      )}
    </>
  );
  return { open, refresh, undo, setError, node };
}
