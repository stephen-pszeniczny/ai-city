// Every Flight School screen sits behind this: in Personal mode it shows the Touch ID
// lock until Flight School is unlocked for this app session, and any "locked" answer
// from the engine (a restart, a mode switch) brings the lock back.
import { useQuery } from "@tanstack/react-query";
import { useEffect, useState, type ReactNode } from "react";

import { getMode, hasCareerKey, onCareerLocked, unlockCareer } from "../api";
import { VaultLockScreen } from "../vault/VaultLockScreen";
import { gateView } from "./gateView";
import "../vault/vault.css";

export function CareerGate({ children }: { children: ReactNode }) {
  const mode = useQuery({ queryKey: ["mode"], queryFn: getMode, retry: false });
  const [unlocked, setUnlocked] = useState(hasCareerKey());
  useEffect(() => onCareerLocked(() => setUnlocked(false)), []);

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
  return <>{children}</>;
}
