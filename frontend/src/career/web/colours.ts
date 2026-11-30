// The skills web's colours. The numbers are in linear space, as the approved mockup's
// were (three converts a hex colour to linear before mixing it), so they go straight
// into the shaders' colour attributes. The hex strings are for the page (the legend).

export type Rgb = [number, number, number];
export type Category = 1 | 2 | 3 | 4 | 5 | 6 | 7;

export const CATEGORY_COLOURS: Record<Category, string> = {
  1: "#2fa8ff", // ion blue
  2: "#19f0d2", // aqua
  3: "#ffc21a", // solar gold
  4: "#9d5cff", // ultraviolet
  5: "#ff5a3c", // ember red
  6: "#4cc93a", // deeper green
  7: "#e23cf2", // magenta
};

/** Short names for the legend and the hubs' labels. */
export const CATEGORY_SHORT: Record<Category, string> = {
  1: "Technical competence",
  2: "Communication",
  3: "Project & financial mgmt",
  4: "Team effectiveness",
  5: "Professional accountability",
  6: "Social, economic & environmental",
  7: "Continuing learning",
};

const WHITE = "#ffffff";
const ORB_TO_WHITE = 0.22;
const LINK_TO_WHITE = 0.25;
const EVIDENCE_TO_WHITE = 0.45;

/** One sRGB channel (0 to 1) in linear space, with three's own formula. */
const toLinear = (c: number) =>
  c < 0.04045 ? c * 0.0773993808 : Math.pow(c * 0.9478672986 + 0.0521327014, 2.4);

function linear(hex: string): Rgb {
  const n = Number.parseInt(hex.slice(1), 16);
  return [
    toLinear(((n >> 16) & 255) / 255),
    toLinear(((n >> 8) & 255) / 255),
    toLinear((n & 255) / 255),
  ];
}

/** The category's colour; the Overview (category -1) is white. */
const base = (category: number) =>
  linear((CATEGORY_COLOURS as Record<number, string | undefined>)[category] ?? WHITE);

const towardWhite = ([r, g, b]: Rgb, t: number): Rgb => [
  r + (1 - r) * t,
  g + (1 - g) * t,
  b + (1 - b) * t,
];

export const orbColour = (category: number): Rgb => towardWhite(base(category), ORB_TO_WHITE);

/** One end of a link. To-do and Next competencies keep their category's colour here. */
export const linkColour = (category: number): Rgb => towardWhite(base(category), LINK_TO_WHITE);

/** A point of evidence: paler than its category, and brighter when new. */
export function evidenceColour(category: number, fresh: boolean): Rgb {
  const [r, g, b] = towardWhite(base(category), EVIDENCE_TO_WHITE);
  const k = fresh ? 1.15 : 0.75;
  return [r * k, g * k, b * k];
}

/** A competency not ready yet, and the suggested next one. */
export const TODO_COLOUR: Readonly<Rgb> = linear("#5a6376");
export const NEXT_COLOUR: Readonly<Rgb> = linear(WHITE);
