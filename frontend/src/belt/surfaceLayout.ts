// Where each asteroid's surface features and landing pad stand. Pure data, no drawing:
// surfaceFeatures.ts builds the models and places them from this.
//
// Coordinates are deck coordinates, the same ones `rockGround` (growth/ground.ts) and the
// growth pieces use: the origin is on the deck's axis, y = 0 is the deck's top, one unit is
// one world unit at the asteroid's rest size (everything grows together, so the numbers
// stay true after a level-up).
// - angleDeg: bearing round the deck, from +x toward +z, so a spot is at
//   x = radialOffset * cos(angle), z = radialOffset * sin(angle) (the azimuth `rockGround` takes).
// - radialOffset: distance of the spot's centre from the deck's axis, in those units.
//   Top spots (onSide false) stand on the rock at y = ground.top(x, z). Side spots (onSide true)
//   hang on the flank at y = SIDE_Y, with radialOffset the centre's distance from the axis
//   (within a few tenths of ground.radius(azimuth, SIDE_Y), the rock's reach at that height).
// - yaw: radians, applied as the model's rotation.y (its front is local +z); the layout
//   faces most things away from the deck, with turns where a model should lie along the rim.
// - size: footprint radius, in the same units; nothing of the model reaches past it.
import type { BuildingId } from "../api";

export type FeatureSpot = {
  kind: string;
  angleDeg: number;
  radialOffset: number;
  yaw: number;
  size: number;
  onSide: boolean;
};

/** Height of every side spot: on the flank, well below the top shoulder. */
export const SIDE_Y = -1.6;

type AsteroidId = Exclude<BuildingId, "planner" | "finance">;
type Layout = { features: FeatureSpot[]; pad: FeatureSpot };

/** Facing straight away from the deck at this bearing, then turned by `turn` radians. */
const outward = (angleDeg: number, turn = 0) => Math.PI / 2 - (angleDeg * Math.PI) / 180 + turn;

function spot(
  kind: string,
  angleDeg: number,
  radialOffset: number,
  size: number,
  turn = 0,
  onSide = false,
): FeatureSpot {
  return { kind, angleDeg, radialOffset, yaw: outward(angleDeg, turn), size, onSide };
}
const side = (kind: string, angleDeg: number, radialOffset: number, size: number) =>
  spot(kind, angleDeg, radialOffset, size, 0, true);

const QUARTER = Math.PI / 2;

// Everything stands in the half of the rim behind the robot (about 190 to 350 degrees), out of
// the desk view; Opportunity Office and Flight School fit round their level-up pieces.
const LAYOUTS: Record<AsteroidId, Layout> = {
  // Opportunity Office: an observatory dome and scanning dish, a rover, a round pad.
  jobs: {
    features: [
      spot("observatoryDome", 277, 5.1, 0.5),
      spot("scanDish", 352, 4.9, 0.25, 0.4),
      spot("rover", 190, 6.3, 0.3, 0.9),
    ],
    pad: spot("roundPad", 307, 5.9, 0.5),
  },
  // Post Office: a rocket terminal. Two pads on the flank are where the rockets start.
  mail: {
    features: [
      spot("sortingHall", 310, 5.0, 0.8, QUARTER),
      spot("gantry", 336, 4.9, 0.45),
      spot("beacon", 262, 4.6, 0.15),
      spot("beacon", 205, 4.8, 0.15),
      side("pad", 220, 5.19, 0.6),
    ],
    pad: side("pad", 280, 5.41, 0.6),
  },
  // Training Bay: a track of lit hoops, a rover with a pennant, a hex pad on the flank.
  gym: {
    features: [spot("hoopTrack", 322, 5.0, 0.9, QUARTER), spot("pennantRover", 215, 5.1, 0.3, 0.6)],
    pad: side("hexPad", 256, 5.55, 0.6),
  },
  // Shipyard: an excavation site with a drill pit, a crane and a hauler, a cross pad.
  projects: {
    features: [
      spot("drillPit", 300, 5.1, 0.8),
      spot("crane", 335, 4.9, 0.5, 0.5),
      spot("haulRover", 268, 4.7, 0.3, 1.0),
    ],
    pad: spot("crossPad", 205, 5.2, 0.55),
  },
  // Crew Quarters: three cabins, a garden bubble, a rover, a ring pad among them.
  relationships: {
    features: [
      spot("cabin", 270, 5.0, 0.45),
      spot("cabin", 294, 5.2, 0.45, 0.3),
      spot("cabin", 318, 5.0, 0.45, -0.3),
      spot("gardenBubble", 341, 5.0, 0.6),
      spot("rover", 215, 5.0, 0.3, 0.8),
    ],
    pad: spot("ringPad", 0, 5.0, 0.55),
  },
  // Flight School: a lit runway strip, a windsock light, a small rocket on a flank pad.
  career: {
    features: [spot("runway", 305, 4.8, 0.9, QUARTER), spot("windsock", 345, 4.8, 0.2)],
    pad: side("rocketPad", 320, 5.54, 0.6),
  },
  // Data Core: server crystal spires, a satellite dish, a rover, a dish pad on the shoulder.
  library: {
    features: [
      spot("crystalSpires", 300, 5.0, 0.7),
      spot("dish", 340, 4.9, 0.4, 0.3),
      spot("rover", 215, 5.0, 0.3, 0.8),
    ],
    pad: spot("dishPad", 278, 5.0, 0.5),
  },
};

/** This asteroid's surface features and its landing pad. A station module has none. */
export function featureLayout(id: BuildingId): Layout {
  const layout = (LAYOUTS as Partial<Record<BuildingId, Layout>>)[id];
  if (!layout) throw new Error(`"${id}" is not an asteroid.`);
  return layout;
}
