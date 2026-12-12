// Pure rules for the computer page's rail: grouping, number-key shortcuts and width.
import { LOOK } from "../belt/look.ts";
import type { App } from "./apps.ts";

export function railGroups(apps: readonly App[]): { now: App[]; later: App[] } {
  return { now: apps.filter((a) => a.ready), later: apps.filter((a) => !a.ready) };
}

/** "1" to "9" for the first nine ready apps; nothing past that. */
export function shortcutLabel(index: number): string | null {
  return index >= 0 && index < 9 ? String(index + 1) : null;
}

export type KeyInfo = {
  key: string;
  metaKey: boolean;
  ctrlKey: boolean;
  altKey: boolean;
  inTextField: boolean;
};

/** The app a key press opens, or null. Plain number keys only, never while typing in a field. */
export function appForKey(e: KeyInfo, apps: readonly App[]): string | null {
  if (e.inTextField || e.metaKey || e.ctrlKey || e.altKey) return null;
  if (!/^[1-9]$/.test(e.key)) return null;
  return railGroups(apps).now[Number(e.key) - 1]?.id ?? null;
}

export function railWidth(open: boolean, rail = LOOK.screens.rail): number {
  return open ? rail.open : rail.collapsed;
}

/** Left edge of the "Desk view" button: the page's left padding, the rail, then the gap
 * (the same numbers as `.page` in screenPage.css). */
export function deskViewLeft(open: boolean): number {
  return 14 + railWidth(open) + 18;
}
