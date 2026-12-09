// The names of the line icons (kept apart from the drawings so tests can import them).
export const ICON_NAMES = [
  "check", "sun", "calendar", "cart", "tools", "dollar", "timer", "statement", "satellite",
  "pencil", "spark", "target", "archive", "lines", "clock", "construction", "back", "station", "vault", "snow",
] as const;
export type IconName = (typeof ICON_NAMES)[number];
