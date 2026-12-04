// Zones no new exterior part may enter, because a camera route or the hatch door uses them.
// Pure: three.js Box3 and Vector3 only. Station coordinates: hub at the origin,
// +z is the hatch side.
import * as THREE from "three";

import { HATCH, HATCH_DOCK, HUB } from "../interior/stationLayout.ts";
import { LOOK } from "./look.ts";
import { DATA_STYLE } from "./traffic/rocketStyles.ts";

export type KeepOut = { name: string; box: THREE.Box3 };

/** The approach flies straight along the hatch axis; keep this far around it clear (x and y). */
const CORRIDOR_HALF_WIDTH = 1.2;
/** The corridor starts at the hatch stub's base and runs out past the belt-side approach. */
const CORRIDOR_Z_START = 1.65;
const CORRIDOR_Z_END = 20;

/** The dock: the camera pause spot in front of the door, with room for the door's swing. */
const DOCK_HALF_WIDTH = 1.5;
const DOCK_Y_MIN = HATCH.centreY - 1.4;
const DOCK_Y_MAX = HATCH_DOCK.y + 1.8; // reaches above the 1.7 look height
const DOCK_Z_START = HUB.radius; // the hatch frame
const DOCK_Z_END = HATCH_DOCK.z + 1.3;

/** The inside leg passes the hub within about 1 unit of the origin at height 0.7 to 1.9. */
const HUB_PATH_HALF_X = HUB.radius; // along x, into both hallways
const HUB_PATH_HALF_Z = 1.2; // the hallway's half width plus a little margin
const HUB_PATH_Y_MIN = 0.4;
const HUB_PATH_Y_MAX = 2.1;

const zone = (
  name: string,
  min: [number, number, number],
  max: [number, number, number],
): KeepOut => ({
  name,
  box: new THREE.Box3(new THREE.Vector3(...min), new THREE.Vector3(...max)),
});

export const STATION_KEEP_OUT: readonly KeepOut[] = [
  zone(
    "hatch corridor",
    [-CORRIDOR_HALF_WIDTH, HATCH.centreY - CORRIDOR_HALF_WIDTH, CORRIDOR_Z_START],
    [CORRIDOR_HALF_WIDTH, HATCH.centreY + CORRIDOR_HALF_WIDTH, CORRIDOR_Z_END],
  ),
  zone(
    "dock and doorway",
    [-DOCK_HALF_WIDTH, DOCK_Y_MIN, DOCK_Z_START],
    [DOCK_HALF_WIDTH, DOCK_Y_MAX, DOCK_Z_END],
  ),
  zone(
    "hub inside path",
    [-HUB_PATH_HALF_X, HUB_PATH_Y_MIN, -HUB_PATH_HALF_Z],
    [HUB_PATH_HALF_X, HUB_PATH_Y_MAX, HUB_PATH_HALF_Z],
  ),
];

/** The first zone the box overlaps, or null. Empty or inverted boxes never intrude. */
export function intrudes(
  box: THREE.Box3,
  zones: readonly KeepOut[] = STATION_KEEP_OUT,
): KeepOut | null {
  if (box.isEmpty()) return null;
  for (const z of zones) if (z.box.intersectsBox(box)) return z;
  return null;
}

/**
 * Where a rocket lands on top of the station: the centre of the landing pad's surface. The
 * pad hangs on an arm from the pylon's foot, 2.3 to one side of the ring's plane (so a rocket
 * can climb straight up past the ring's top with room to spare), clear of every keep-out zone,
 * so it is not a keep-out itself (station.ts).
 */
export const STATION_TOP_PAD = new THREE.Vector3(1.88, 3.1, -1.4);
/** The pad's radius: room for one rocket. */
export const STATION_TOP_PAD_RADIUS = 0.95;

/**
 * The Vault's dock port (vaultExterior.ts builds it): a sleeve on the top of the Vault's hull, open at the back
 * (-z) end. `mouth` is the middle of the open end, `axis` the unit direction into the sleeve, `length` how deep
 * it runs to its closed end and `bore` its inside radius. Station coordinates, outside every keep-out box.
 */
const DOCK = LOOK.traffic.vaultDock;
export const VAULT_PORT: {
  mouth: THREE.Vector3;
  axis: THREE.Vector3;
  length: number;
  bore: number;
} = {
  mouth: new THREE.Vector3(DOCK.x, DOCK.y, DOCK.mouthZ),
  axis: new THREE.Vector3(0, 0, 1),
  length: DOCK.length,
  bore: DOCK.bore,
};
/**
 * Where the Opportunity Office's data rocket comes to rest, centre of the hull: in front of the port's mouth on its
 * axis, its nose `standoff` short of the mouth. It slides in from here (traffic/dockPort.ts).
 */
export const VAULT_DOCK: THREE.Vector3 = VAULT_PORT.mouth
  .clone()
  .addScaledVector(VAULT_PORT.axis, -(DATA_STYLE.length / 2 + DOCK.standoff));
