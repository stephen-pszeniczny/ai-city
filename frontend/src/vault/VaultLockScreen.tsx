// A building's lock: one Touch ID prompt (the Mac's own, password as backup) per app
// session before any Personal data is shown. The Vault's by default; Opportunity
// Office and Flight School pass their own place name and unlock call.
import { useState } from "react";

import { unlockVault } from "../api";
import { Icon } from "../ui/icons";
import { Chip, GlassPanel } from "../ui/Kit";

export function VaultLockScreen({
  onUnlocked,
  place = "The Vault",
  unlock: unlockCall = unlockVault,
}: {
  onUnlocked: () => void;
  place?: string;
  unlock?: () => Promise<void>;
}) {
  const [waiting, setWaiting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function unlock() {
    setWaiting(true);
    setError(null);
    try {
      await unlockCall();
      onUnlocked();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Touch ID didn't confirm.");
    } finally {
      setWaiting(false);
    }
  }

  return (
    <div className="sw-lock">
      <GlassPanel className="sw-lock__card">
        <span className="sw-lock__icon" aria-hidden="true">
          <Icon name="vault" size={34} />
        </span>
        <h2>{place} is locked</h2>
        <Chip>Opens until the app reloads</Chip>
        <button type="button" className="sw-lock__go" onClick={unlock} disabled={waiting} autoFocus>
          {waiting ? "Waiting for Touch ID…" : "Unlock with Touch ID"}
        </button>
        <span className="sw-lock__alt">or use your Mac password</span>
        {error && (
          <p className="sw-error" role="alert">
            {error}
          </p>
        )}
      </GlassPanel>
    </div>
  );
}
