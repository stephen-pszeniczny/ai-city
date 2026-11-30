import { confirmLeave, setDirty } from "../leaveGuard.ts";

// Whether a panel may switch the computer to another app: it must be on this
// computer and ready (not "arrives in a later phase").
export function appExists(apps: readonly { id: string; ready: boolean }[], id: string): boolean {
  return apps.some((a) => a.id === id && a.ready);
}

/** Whether to go from one app to another: unsaved changes are asked about first. */
export function mayLeaveApp(
  current: string,
  next: string,
  ask?: (message: string) => boolean,
): boolean {
  if (next === current) return true;
  if (!confirmLeave(ask)) return false;
  setDirty(false); // already confirmed: don't ask again
  return true;
}
