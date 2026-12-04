// Which showing rocket is the data rocket that leaves a bay: the one parked there. Pure.
// If it has only just come down (not yet standing as parked) it is still that one; if there is
// none, the caller makes a new rocket, so a stale one can never be left parked behind.
export type LeaverView = {
  on: boolean;
  resting: boolean;
  stays: boolean;
  style: { glow: boolean };
  rest: { id: string | null };
  end: { id: string | null };
};

export function findLeaver<T extends LeaverView>(rockets: readonly T[], bay: string): T | null {
  for (const a of rockets) if (a.on && a.style.glow && a.resting && a.rest.id === bay) return a;
  for (const a of rockets)
    if (a.on && a.style.glow && !a.resting && a.stays && a.end.id === bay) return a;
  return null;
}
