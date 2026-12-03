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
//   hang on the flank: the builder (seatOnFlank) centres them on the rock's reach at SIDE_Y along
//   their azimuth and ignores radialOffset and yaw, so radialOffset there only has to stay within
//   a few tenths of ground.radius(azimuth, SIDE_Y), which the tests check. The Post Office's two
//   launch hangars (kind "pad") are the exception: hangarSeat (traffic/launchPads.ts) picks their own
//   level on the flank, and radialOffset is the radius of their mouth there.
// - yaw: radians, applied as the model's rotation.y (its front is local +z); the layout
//   faces most things away from the deck, with turns where a model should lie along the rim.
//   Top spots only: a side spot is turned to lie flat on the flank.
// - size: footprint radius, in the same units; nothing of the model reaches past it.
// - height: the cap on how tall the model may stand above its base (the rock under it for top
//   spots; for side spots, measured along the tilted flank normal from the seated base plane,
//   which the tests approximate as an upright cylinder rising from SIDE_Y). The tests keep the desk flight and the
//   level-up pieces clear of a model up to this height, so the builders must stay inside it.
import type { BuildingId } from "../api";

export type FeatureSpot = {
  kind: string;
  angleDeg: number;
  radialOffset: number;
  yaw: number;
  size: number;
  height: number;
  onSide: boolean;
};

/** Height of every side spot: on the flank, well below the top shoulder. */
export const SIDE_Y = -1.6;

/** The seven outer buildings (everything but Mission Control and the Vault). */
export type AsteroidId = Exclude<BuildingId, "planner" | "finance">;
type Layout = {
  features: FeatureSpot[];
  pad: FeatureSpot;
  /** The visitor bay on the flank (every asteroid but the Post Office): kind "visitorBay", empty until a visitor lands. */
  bay?: FeatureSpot;
};

/** Facing straight away from the deck at this bearing, then turned by `turn` radians. */
const outward = (angleDeg: number, turn = 0) => Math.PI / 2 - (angleDeg * Math.PI) / 180 + turn;

function spot(
  kind: string,
  angleDeg: number,
  radialOffset: number,
  size: number,
  height: number,
  turn = 0,
  onSide = false,
): FeatureSpot {
  return { kind, angleDeg, radialOffset, yaw: outward(angleDeg, turn), size, height, onSide };
}
const side = (kind: string, angleDeg: number, radialOffset: number, size: number, height: number) =>
  spot(kind, angleDeg, radialOffset, size, height, 0, true);

const QUARTER = Math.PI / 2;

// Every asteroid but the Post Office also has a visitor bay: a small hangar cut into the flank
// behind the robot (out of the desk picture), empty until a visiting rocket lands in it. Each
// stands between the surface features' bearings, on its own level, clear of the pad and the
// worksite (tests: surfaceLayout "visitor bays").

// The features stand in the half of the rim behind the robot (about 190 to 350 degrees), out of
// the desk view; Opportunity Office and Flight School fit round their level-up pieces.
// Each asteroid's own launch pad is the exception: it stands in front of the desk, beyond the
// deck rim and lower than the deck top, inside the desk camera's picture but clear of the robot,
// desk and screen (tests: surfaceLayout "launch pad"). Pads are raised platforms on the rim; the
// Post Office's two flank spots are launch hangars (the ambient rockets' departure terminal).
const LAYOUTS: Record<AsteroidId, Layout> = {
  // Opportunity Office: an observatory dome and scanning dish, a rover, a round pad.
  jobs: {
    features: [
      spot("observatoryDome", 307, 6.19, 0.6, 1.0),
      spot("scanDish", 352, 5.09, 0.25, 0.5, 0.4),
      spot("rover", 190, 6.63, 0.3, 0.35, 0.9),
    ],
    pad: spot("roundPad", 64, 5.6, 1.0, 1.75),
    bay: side("visitorBay", 335, 7.49, 2.5, 2.4),
  },
  // Post Office: a rocket terminal. Two launch hangars in the flank are where the ambient rockets start.
  mail: {
    features: [
      spot("sortingHall", 310, 5.2, 0.8, 1.4, QUARTER),
      spot("gantry", 336, 5.09, 0.45, 2.2),
      spot("beacon", 272, 4.87, 0.15, 0.5),
      spot("beacon", 205, 4.98, 0.15, 0.5),
      side("pad", 296, 6.43, 2.6, 2.0),
      side("pad", 340, 7.37, 2.6, 2.0),
    ],
    pad: spot("mailPad", 66, 5.6, 1.0, 1.75),
  },
  // Training Bay: a track of lit hoops, a rover with a pennant, a hex platform.
  gym: {
    features: [
      spot("hoopTrack", 322, 5.2, 0.9, 1.3, QUARTER),
      spot("pennantRover", 215, 5.31, 0.3, 0.7, 0.6),
    ],
    pad: spot("hexPad", 66, 5.8, 0.9, 1.75),
    bay: side("visitorBay", 300, 6.39, 2.3, 2.4),
  },
  // Shipyard: an excavation site with a drill pit, a crane and a hauler, a cross pad.
  projects: {
    features: [
      spot("drillPit", 300, 5.09, 0.8, 0.5),
      spot("crane", 335, 5.09, 0.5, 2.2, 0.5),
      spot("haulRover", 280, 4.98, 0.3, 0.45, 1.0),
    ],
    pad: spot("crossPad", 154, 5.5, 1.35, 1.75),
    bay: side("visitorBay", 345, 7.05, 2.3, 2.4),
  },
  // Crew Quarters: three cabins, a garden bubble, a rover, a ring pad among them.
  relationships: {
    features: [
      spot("cabin", 270, 5.2, 0.45, 0.7),
      spot("cabin", 294, 5.42, 0.45, 0.7, 0.3),
      spot("cabin", 318, 5.2, 0.45, 0.7, -0.3),
      spot("gardenBubble", 341, 5.2, 0.6, 0.9),
      spot("crewRover", 215, 5.2, 0.3, 0.35, 0.8),
    ],
    pad: spot("ringPad", 146, 6.6, 1.0, 1.75),
    bay: side("visitorBay", 305, 6.85, 3.15, 2.4),
  },
  // Flight School: a lit runway strip and a windsock light; its pad is a striped runway platform.
  career: {
    features: [
      spot("runway", 305, 4.98, 0.9, 0.15, QUARTER),
      spot("windsock", 345, 4.98, 0.2, 1.0),
    ],
    pad: spot("rocketPad", 70, 6.3, 1.0, 1.75),
    bay: side("visitorBay", 265, 7.06, 2.4, 2.4),
  },
  // Data Core: server crystal spires, a satellite dish, a rover, a dish pad on the shoulder.
  library: {
    features: [
      spot("crystalSpires", 300, 5.2, 0.7, 2.5),
      spot("dish", 340, 5.09, 0.4, 1.0, 0.3),
      spot("relayRover", 215, 5.2, 0.3, 0.35, 0.8),
    ],
    pad: spot("dishPad", 70, 6.2, 1.05, 1.75),
    bay: side("visitorBay", 315, 6.26, 2.3, 2.4),
  },
};

/** This asteroid's surface features and its landing pad. A station module has none. */
export function featureLayout(id: BuildingId): Layout {
  const layout = (LAYOUTS as Partial<Record<BuildingId, Layout>>)[id];
  if (!layout) throw new Error(`"${id}" is not an asteroid.`);
  return layout;
}
