// Day and night mode rules (SPEC section 7, "The belt"): the sky override, when to
// ask the backend again, and the fade between the two looks. No 3D in here.
//
// The override lives in this browser's storage: a per-viewer convenience. Storage
// can be blocked or hold anything, so every read and write is guarded and falls
// back to Auto.
import type { Daylight } from "../api";
import { LOOK } from "./look.ts";

export type SkyChoice = "auto" | "day" | "night";

export const CHOICE_LABELS: Record<SkyChoice, string> = {
  auto: "Auto",
  day: "Day",
  night: "Night",
};

/** The switch's segments, in the order shown. */
export const SKY_CHOICES: readonly SkyChoice[] = ["day", "night", "auto"];

const STORAGE_KEY = "aicity.sky";
const SHOWN_KEY = "aicity.skyShown";
const MIN_REFRESH_MS = 60_000; // one minute
const MAX_REFRESH_MS = 6 * 3_600_000; // six hours

/** Auto follows the backend; with no answer (engine down) it shows day. */
export function isNight(choice: SkyChoice, daylight: Daylight | undefined): boolean {
  if (choice === "day") return false;
  if (choice === "night") return true;
  return daylight?.is_night ?? false;
}

export function loadChoice(storage: Pick<Storage, "getItem"> | null): SkyChoice {
  try {
    const saved = storage?.getItem(STORAGE_KEY);
    return SKY_CHOICES.includes(saved as SkyChoice) ? (saved as SkyChoice) : "auto";
  } catch {
    return "auto";
  }
}

export function saveChoice(storage: Pick<Storage, "setItem"> | null, c: SkyChoice): void {
  try {
    storage?.setItem(STORAGE_KEY, c);
  } catch {
    // Not remembered this time; the choice still applies until the page reloads.
  }
}

/** The mode the page last showed (true = night); null if never saved or unreadable. */
export function loadShown(storage: Pick<Storage, "getItem"> | null): boolean | null {
  try {
    const saved = storage?.getItem(SHOWN_KEY);
    return saved === "night" ? true : saved === "day" ? false : null;
  } catch {
    return null;
  }
}

export function saveShown(storage: Pick<Storage, "setItem"> | null, night: boolean): void {
  try {
    storage?.setItem(SHOWN_KEY, night ? "night" : "day");
  } catch {
    // Not remembered this time; the next opening just shows the current mode.
  }
}

/**
 * What to show on opening. With a remembered mode that differs from now on Auto, start
 * at the remembered mode and play the change; otherwise show now with no change.
 * A pinned Day or Night and reduced motion never play.
 */
export function openingSky(o: {
  stored: boolean | null;
  night: boolean;
  choice: SkyChoice;
  reducedMotion: boolean;
}): { startNight: boolean; play: boolean } {
  const play = o.choice === "auto" && o.stored !== null && o.stored !== o.night && !o.reducedMotion;
  return { startNight: play ? (o.stored as boolean) : o.night, play };
}

/** The remembered mode to open from: ignored while the current mode is only a guess. */
export function storedIfKnown(stored: boolean | null, known: boolean): boolean | null {
  return known ? stored : null;
}

/**
 * The setNight calls to make for the sky, in order. The first frame jumps to the
 * remembered mode, then plays the change if there is one; later changes fade (quicker
 * after the sky switch). Reduced motion always jumps.
 */
export function skyStep(o: {
  first: boolean;
  opening: { startNight: boolean; play: boolean } | null;
  night: boolean;
  lastChoice: SkyChoice;
  choice: SkyChoice;
  reducedMotion: boolean;
}): Array<{ night: boolean; instant: boolean; seconds?: number }> {
  if (o.reducedMotion) return [{ night: o.night, instant: true }];
  const slow = { night: o.night, instant: false, seconds: fadeSecondsFor(o.lastChoice, o.choice, LOOK.dayNight) };
  if (!o.first) return [slow];
  if (o.opening?.play) return [{ night: o.opening.startNight, instant: true }, slow];
  return [{ night: o.night, instant: true }];
}

/**
 * How long to wait before asking the backend again. A change already past (the
 * Mac slept through it) or an unreadable time asks again in a minute; a far one
 * still checks every six hours.
 */
export function msUntilRefresh(nextChange: string, nowMs: number): number {
  const wait = Date.parse(nextChange) - nowMs;
  if (Number.isNaN(wait)) return MIN_REFRESH_MS;
  return Math.min(MAX_REFRESH_MS, Math.max(MIN_REFRESH_MS, wait));
}

/** True once the backend's next change has passed (e.g. the Mac slept through sunset). */
export function isPastChange(nextChange: string, nowMs: number): boolean {
  const at = Date.parse(nextChange);
  return !Number.isNaN(at) && nowMs >= at;
}

/**
 * How long a change should fade: quick when the Sky choice itself changed (a button
 * press), slow when the choice is the same and the backend's answer changed (sunrise
 * or sunset).
 */
export function fadeSecondsFor(
  lastChoice: SkyChoice,
  choice: SkyChoice,
  look: { fadeSeconds: number; buttonFadeSeconds: number },
): number {
  return lastChoice === choice ? look.fadeSeconds : look.buttonFadeSeconds;
}

/** Eased fade from `from` to `to` over `fadeS` seconds. */
export function blend(from: number, to: number, elapsedS: number, fadeS: number): number {
  if (fadeS <= 0) return to;
  const x = Math.min(1, Math.max(0, elapsedS / fadeS));
  return from + (to - from) * x * x * (3 - 2 * x);
}
