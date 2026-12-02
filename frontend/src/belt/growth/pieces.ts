// One model per upgrade piece, tinted in its building's colour.
//
// A piece comes already placed: asteroid pieces in deck coordinates (the deck's
// centre, y = 0 on its top), except the desk rocket, which is in the desk's own
// coordinates; station pieces in their module's or control room's coordinates (see
// modulePieces.ts and roomPieces.ts). A building that wants a shared piece
// elsewhere moves its group.
import * as THREE from "three";

import { LOOK } from "../look.ts";
import type { Kit } from "../materials.ts";
import * as career from "./careerPieces.ts";
import type { Ground } from "./ground.ts";
import * as jobs from "./jobsPieces.ts";
import type { PieceId } from "./ladders.ts";
import * as modules from "./modulePieces.ts";
import type { Piece } from "./parts.ts";
import * as rooms from "./roomPieces.ts";
import * as shared from "./sharedPieces.ts";

type Model = (tint: string, kit: Kit, ground: Ground, size?: number) => Piece;

const MODELS: Partial<Record<PieceId, Model>> = {
  // Shared.
  parkedShuttle: shared.parkedShuttle,
  twoLevelDeck: shared.twoLevelDeck,
  moonlet: shared.moonlet,
  moonletRelay: shared.moonletRelay,
  trainingDrones: shared.trainingDrones,
  // Opportunity Office.
  deckEdgeLights: jobs.deckEdgeLights,
  litCrater: jobs.litCrater,
  deckRing2: jobs.deckRing2,
  signalRings: jobs.signalRings,
  habitatDome: jobs.habitatDome,
  miningRig: jobs.miningRig,
  minedSeams: jobs.minedSeams,
  outrigger: jobs.outrigger,
  walkwayBridges: jobs.walkwayBridges,
  deepSpaceArray: jobs.deepSpaceArray,
  // Flight School.
  runwayLights: career.runwayLights,
  runwayStrip: career.runwayStrip,
  hangarDome: career.hangarDome,
  launchTower: career.launchTower,
  deskRocket: career.deskRocket,
  fuelFarm: career.fuelFarm,
  gantryArm: career.gantryArm,
  controlTower: career.controlTower,
  shipLaunch: career.shipLaunch,
  // Mission Control and the Vault, outside.
  hullLights: modules.hullLights,
  extraAntenna: modules.extraAntenna,
  roofDish: modules.roofDish,
  solarWings: modules.solarWings,
  windowRing: modules.windowRing,
  dockingPort: modules.dockingPort,
  satellite: modules.satellite,
  beaconTower: modules.beaconTower,
  goldTrimLights: modules.goldTrimLights,
  armourPlates: modules.armourPlates,
  goldDome: modules.goldDome,
  secureDock: modules.secureDock,
  armouredShuttle: modules.armouredShuttle,
  securityDrones: modules.securityDrones,
  goldBeaconRing: modules.goldBeaconRing,
  // And inside their control rooms.
  wallScreens: rooms.wallScreens,
  mapTable: rooms.mapTable,
  depositBoxes: rooms.depositBoxes,
  goldShelf: rooms.goldShelf,
  goldVaultDoor: rooms.goldVaultDoor,
};

/** Pieces that stand on the robot's desk rather than the asteroid. */
export const DESK_PIECES: ReadonlySet<PieceId> = new Set<PieceId>(["deskRocket"]);

/** A rock to build against when none is given (a station module has none). */
const NO_ROCK: Ground = { top: () => 0, radius: () => 6, maxRadius: () => 6 };

export const hasPiece = (id: PieceId): boolean => id in MODELS;

/**
 * How a piece fits its asteroid. A fitted piece draws inside a child group.
 * - `anchored`: it hugs the deck, which keeps its size while the rock grows, so the growth
 *   scale is divided out and it stays on the fixed deck's edge (and keeps its full size, since
 *   it is measured from the deck).
 * - `pivot`: it is drawn at the upgrade size (look.ts) about this point, in the piece's own
 *   coordinates, so it keeps its place but leaves more rock around it.
 * - Otherwise a jobs piece is drawn at the upgrade size by its own model (the `size` argument),
 *   because it wraps the rock (the lower deck, bridges, seams, the arm) and cannot shrink about a point.
 */
type Fit = { anchored?: true; pivot?: (ground: Ground) => THREE.Vector3 };
const ORIGIN = () => new THREE.Vector3();
const AT_FOOTING = (spot: THREE.Vector3) => (ground: Ground) =>
  spot.clone().setY(jobs.footing(ground, spot));
const JOBS_FIT: Partial<Record<PieceId, Fit>> = {
  deckEdgeLights: { anchored: true },
  deckRing2: { anchored: true },
  litCrater: { pivot: AT_FOOTING(jobs.LIT_CRATER_SPOT) },
  habitatDome: { pivot: AT_FOOTING(jobs.HABITAT_SPOT) },
  miningRig: { pivot: AT_FOOTING(jobs.RIG_SPOT) },
  deepSpaceArray: { pivot: AT_FOOTING(jobs.ARRAY_SPOT) },
  parkedShuttle: { pivot: ORIGIN },
  signalRings: { pivot: ORIGIN },
  moonlet: { pivot: ORIGIN },
  moonletRelay: { pivot: ORIGIN },
};
/**
 * Flight School. The runway lights and strip hug the deck, and the flying ship leaves from the
 * landmark's pad on the deck (the landmark is anchored too, in applyGrowth.ts), so those three are
 * anchored. The rest stand on the rock and shrink about their own spot; the lower deck and the
 * control tower on it are built at the upgrade size by their models.
 */
const CAREER_FIT: Partial<Record<PieceId, Fit>> = {
  runwayLights: { anchored: true },
  runwayStrip: { anchored: true },
  shipLaunch: { anchored: true },
  hangarDome: { pivot: (ground) => career.hangarSpot(ground) },
  launchTower: { pivot: (ground) => career.launchSpot(ground) },
  deskRocket: { pivot: ORIGIN },
  fuelFarm: { pivot: (ground) => career.farmCentre(ground) },
  controlTower: { pivot: (ground) => career.towerSpot(ground, LOOK.growth.pieceSize) },
  gantryArm: { pivot: (ground) => career.gantrySpot(ground) },
  moonlet: { pivot: ORIGIN },
  trainingDrones: { pivot: ORIGIN },
};
/** Each building's fit table, by building id. A building not listed here is drawn as its models are. */
const FITS: Record<string, Partial<Record<PieceId, Fit>>> = { jobs: JOBS_FIT, career: CAREER_FIT };
/** The pieces of a building that keep their full size because the deck edge fixes them. */
const anchoredOf = (building: string): ReadonlySet<PieceId> =>
  new Set(
    Object.entries(FITS[building] ?? {})
      .filter(([, fit]) => fit?.anchored)
      .map(([id]) => id as PieceId),
  );
export const JOBS_ANCHORED: ReadonlySet<PieceId> = anchoredOf("jobs");
export const CAREER_ANCHORED: ReadonlySet<PieceId> = anchoredOf("career");
/** Buildings whose landmark stands on the fixed deck while the rock grows (applyGrowth.ts holds it there). */
const DECK_HELD_LANDMARKS: ReadonlySet<string> = new Set(["career"]);
export const holdsLandmarkOnDeck = (building: string): boolean => DECK_HELD_LANDMARKS.has(building);

/** The size a building's piece is drawn at: upgrades at the upgrade size for a building with a fit table, but not the deck-anchored. */
export function pieceSizeOf(id: PieceId, building?: string): number {
  return building && building in FITS && !anchoredOf(building).has(id) ? LOOK.growth.pieceSize : 1;
}

export function createPiece(
  id: PieceId,
  tint: string,
  kit: Kit,
  ground: Ground = NO_ROCK,
  building?: string,
): Piece {
  const model = MODELS[id];
  if (!model) throw new Error(`There's no model for the piece "${id}" yet.`);
  const size = pieceSizeOf(id, building);
  const piece = model(tint, kit, ground, size);
  piece.group.name = id;
  const fit = building ? FITS[building]?.[id] : undefined;
  if (fit) {
    const inner = new THREE.Group();
    inner.name = `${id}Fit`;
    inner.add(...piece.group.children);
    piece.group.add(inner);
    if (fit.pivot) {
      const at = fit.pivot(ground);
      inner.scale.setScalar(size);
      inner.position.copy(at).multiplyScalar(1 - size);
    }
    if (fit.anchored) piece.anchor = inner;
  }
  piece.update(0); // moving parts start where their motion does
  return piece;
}
