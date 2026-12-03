// The look of every rocket in the belt's traffic. Pure data (no three.js), so Node's
// test runner can load it. Each asteroid's rocket has its own body, nose, fins,
// engines and stripe, tinted to that asteroid; the ambient rockets are plain grey
// traffic; the data rocket is the cyan one that carries the station's data home.
import type { AsteroidId } from "../surfaceLayout.ts";
import { LOOK } from "../look.ts";
import { ASTEROIDS } from "../space/orbit.ts";

export type RocketStyle = {
  body: "slim" | "stubby" | "capsule" | "lifter" | "dart" | "saucer-lifter" | "twin";
  fins: number;
  nose: "cone" | "ogive" | "blunt" | "dome";
  /** Scene units, nose to nozzle tip. Under the 3.5 notification shuttle (the biggest is 3.25). */
  length: number;
  tint: string;
  stripe: string;
  /**
   * Engines per hull (the twin has two hulls, so it shows twice as many nozzles).
   */
  engines: 1 | 2 | 3;
  /** Glows brightly (the data rocket). */
  glow: boolean;
};

/** A capsule with no fins gets a flared skirt round its tail. */
export const hasSkirt = (s: RocketStyle): boolean => s.body === "capsule" && s.fins === 0;

/**
 * What a rocket looks like from far away: hull, nose, fin count and the skirt. Colour,
 * length, stripe and engines do not change the outline enough to count.
 */
export const silhouetteKey = (s: RocketStyle): string =>
  `${s.body}|${s.nose}|${s.fins}|${hasSkirt(s) ? "skirt" : "-"}`;

const tintOf = (id: AsteroidId): string => {
  const a = ASTEROIDS.find((x) => x.id === id);
  if (!a) throw new Error(`no asteroid ${id}`);
  return a.tint;
};

const make = (id: AsteroidId, rest: Omit<RocketStyle, "tint" | "glow">): RocketStyle => ({
  ...rest,
  glow: false,
  tint: tintOf(id),
});

export const ROCKET_STYLES: Record<AsteroidId, RocketStyle> = {
  // Jobs: a long, slim courier with a sharp ogive nose and one engine.
  jobs: make("jobs", {
    body: "slim",
    fins: 3,
    nose: "ogive",
    length: 3.0,
    stripe: "#e8fbff",
    engines: 1,
  }),
  // Mail: a short, round delivery van with a blunt nose and twin engines.
  mail: make("mail", {
    body: "stubby",
    fins: 2,
    nose: "blunt",
    length: 1.75,
    stripe: "#fff3d6",
    engines: 2,
  }),
  // Gym: a sprinting dart with a needle cone and four swept fins.
  gym: make("gym", {
    body: "dart",
    fins: 4,
    nose: "cone",
    length: 2.75,
    stripe: "#ffe3e6",
    engines: 1,
  }),
  // Projects: a sturdy lifter with a cone nose, three fins and a three-engine cluster.
  projects: make("projects", {
    body: "lifter",
    fins: 3,
    nose: "cone",
    length: 3.25,
    stripe: "#fff0e6",
    engines: 3,
  }),
  // Relationships: a soft capsule with a dome nose, no fins and a flared skirt.
  relationships: make("relationships", {
    body: "capsule",
    fins: 0,
    nose: "dome",
    length: 2.0,
    stripe: "#fff0f7",
    engines: 1,
  }),
  // Career: a lifter under a wide saucer ring, with a dome and two engines.
  career: make("career", {
    body: "saucer-lifter",
    fins: 0,
    nose: "dome",
    length: 2.375,
    stripe: "#efe9ff",
    engines: 2,
  }),
  // Library: two slim hulls side by side, ogive noses and three engines.
  library: make("library", {
    body: "twin",
    fins: 2,
    nose: "ogive",
    length: 2.5,
    stripe: "#e9fff4",
    engines: 3,
  }),
};

/** Plain grey traffic that just drifts by. */
export const AMBIENT_STYLES: RocketStyle[] = [
  {
    body: "slim",
    fins: 3,
    nose: "cone",
    length: 2.25,
    tint: "#8d96a6",
    stripe: "#d8dde6",
    engines: 1,
    glow: false,
  },
  {
    body: "stubby",
    fins: 4,
    nose: "blunt",
    length: 1.625,
    tint: "#a3a8b3",
    stripe: "#e7eaf0",
    engines: 2,
    glow: false,
  },
  {
    body: "capsule",
    fins: 3,
    nose: "dome",
    length: 1.875,
    tint: "#7f8898",
    stripe: "#cfd5df",
    engines: 1,
    glow: false,
  },
  {
    body: "lifter",
    fins: 2,
    nose: "ogive",
    length: 2.625,
    tint: "#98a0ae",
    stripe: "#dfe3ea",
    engines: 2,
    glow: false,
  },
];

/** The data rocket: slim and cyan, with a glowing stripe. */
export const DATA_STYLE: RocketStyle = {
  body: "dart",
  fins: 3,
  nose: "ogive",
  length: 2.125,
  tint: LOOK.traffic.dataColor,
  stripe: "#ffffff",
  engines: 1,
  glow: true,
};

/** The longest rocket in the belt (nose to nozzle): paths keep half of this clear of what they pass. */
export const LONGEST_ROCKET: number = Math.max(
  ...Object.values(ROCKET_STYLES).map((s) => s.length),
  ...AMBIENT_STYLES.map((s) => s.length),
  DATA_STYLE.length,
);
