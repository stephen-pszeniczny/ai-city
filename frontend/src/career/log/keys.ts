// The review card's keys: A accepts, E edits, R rejects. No React or DOM code here.

export type KeyAction = "accept" | "edit" | "reject";

/** The parts of a keydown event that matter. */
export interface KeyPress {
  key: string;
  target: { tagName: string; isContentEditable: boolean };
  metaKey: boolean;
  ctrlKey: boolean;
  altKey: boolean;
  repeat?: boolean;
}

const ACTIONS = new Map<string, KeyAction>([
  ["a", "accept"],
  ["e", "edit"],
  ["r", "reject"],
]);
const FIELDS = new Set(["INPUT", "TEXTAREA", "SELECT"]);

export function keyAction(e: KeyPress): KeyAction | null {
  // A held key repeats, which would decide card after card unseen.
  if (e.metaKey || e.ctrlKey || e.altKey || e.repeat) return null;
  // In a field, the letters type.
  if (e.target.isContentEditable || FIELDS.has(e.target.tagName.toUpperCase())) return null;
  return ACTIONS.get(e.key.toLowerCase()) ?? null;
}
