// The level-up swell plays once per finished log month. The month last played is kept in
// the browser, separately for Personal and Sample; the drawing does the reading and writing.

export const swellDue = (latestMonth: string | null, seen: string | null): boolean =>
  latestMonth !== null && latestMonth !== seen;

export const seenKey = (mode: "personal" | "sample"): string => `aicity.flight.webSeen.${mode}`;
