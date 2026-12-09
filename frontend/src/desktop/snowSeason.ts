// The snow toggle: Off, On, or Auto (on from December 1 to January 6).
export type SnowMode = "off" | "on" | "auto";

export function snowActive(mode: SnowMode, now: Date): boolean {
  if (mode === "off") return false;
  if (mode === "on") return true;
  const month = now.getMonth(),
    day = now.getDate();
  return month === 11 || (month === 0 && day <= 6);
}

export function parseSnowMode(raw: string | null): SnowMode {
  return raw === "off" || raw === "on" || raw === "auto" ? raw : "auto";
}

export function nextSnowMode(mode: SnowMode): SnowMode {
  return mode === "off" ? "on" : mode === "on" ? "auto" : "off";
}
