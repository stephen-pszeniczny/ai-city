// Every Flight School screen sits behind this: in Personal mode it shows the Touch ID
// lock until Flight School is unlocked for this app session, and any "locked" answer
// from the engine (a restart, a mode switch) brings the lock back. When the mode check
// works again after failing, the screen's data is fetched again to get that answer. A
// mode change draws the screen afresh, so nothing typed or picked in the other mode
// stays (the cached data and the key are dropped by modeWatch.ts).
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Fragment, useEffect, useRef, useState, type ReactNode } from "react";

import { getMode, hasCareerKey, onCareerLocked, unlockCareer } from "../api";
import { VaultLockScreen } from "../vault/VaultLockScreen";
import { gateView, handledAtMount, recheckCareer, recoveredAt } from "./gateView";
import "../vault/vault.css";

export function CareerGate({ children }: { children: ReactNode }) {
  const mode = useQuery({ queryKey: ["mode"], queryFn: getMode, retry: false });
  const [unlocked, setUnlocked] = useState(hasCareerKey());
  useEffect(() => onCareerLocked(() => setUnlocked(false)), []);

  // The failure last rechecked for. Noted before rechecking, so StrictMode's second
  // run of the effect does nothing.
  const client = useQueryClient();
  const handled = useRef<number | null>(null);
  handled.current ??= handledAtMount(mode);
  const { status, errorUpdatedAt } = mode;
  useEffect(() => {
    const stamp = recoveredAt(handled.current!, { status, errorUpdatedAt });
    if (stamp === null) return;
    handled.current = stamp;
    void recheckCareer(client);
  }, [client, status, errorUpdatedAt]);

  const view = gateView(mode, unlocked);
  if (view === "opening") return <p className="sw-note">Opening…</p>;
  if (view === "error") {
    return <p className="sw-note">{mode.error instanceof Error ? mode.error.message : "Error."}</p>;
  }
  if (view === "locked") {
    return (
      <VaultLockScreen
        place="Flight School"
        unlock={unlockCareer}
        onUnlocked={() => setUnlocked(true)}
      />
    );
  }
  return <Fragment key={mode.data}>{children}</Fragment>;
}
