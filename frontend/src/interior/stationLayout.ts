import * as THREE from "three";

// Measurements of the station's inside, in station coordinates (origin at the
// hub's centre, x toward the Vault, Mission Control at -x). Shared by the 3D
// rooms and the camera paths, so they always agree.
//
//   [Mission Control room]==hallway==( hub )==hallway==[vault door|Vault room]
//                                       ^ hatch (+z): where the camera comes in
export const FLOOR_Y = -1.0;

type Module = "planner" | "finance";

// The hub is an octagon; its radius is set so each side is wider than a hallway opening.
export const HUB = { radius: 3.0, height: 2.8 } as const;

/** Both hallways run along x at z = HALL.z, from the hub's wall to the room's side wall. */
export const HALL = { z: 0, width: 2.3, height: 2.4, startX: 2.7, endX: 8.3 } as const;

/** Module centres (rooms are built around these, see roomView below). */
export const MODULE_X = { planner: -10.5, finance: 10.5 } as const;

/** Room size (x by z) and ceiling. The window is the front (+z) wall. */
export const ROOM_SIZE = { width: 4.4, back: -2.4, front: 1.9, height: 2.8 } as const;

/** Doorway in each room's hallway-side wall (room coordinates: half width in z, top above the floor). */
export const ROOM_DOOR = { half: HALL.width / 2 + 0.1, top: 2.15 } as const;

/**
 * The vault door sits in the Vault room's inner side wall, on the hallway's line.
 * It hinges on the hallway's back (-z) edge, `hingeOut` into the room, so it can
 * swing right round and lie flat against the room side of the wall.
 */
export const VAULT_DOOR = {
  x: HALL.endX,
  radius: 0.74,
  centreY: FLOOR_Y + 0.98,
  hingeZ: HALL.z - 0.74,
  thickness: 0.3,
  hingeOut: 0.14,
} as const;
/** The door's rotation about y when fully open (folded back against the wall). */
export const DOOR_OPEN_ANGLE = Math.PI;

/** Floor-plan corners (y = 0, station coordinates) of the fully open door slab. */
export function vaultDoorOpenOutline(): THREE.Vector3[] {
  const { x, radius: r, hingeZ, thickness: t, hingeOut: h } = VAULT_DOOR;
  const hinge = new THREE.Vector3(x + h, 0, hingeZ);
  const turn = new THREE.Euler(0, DOOR_OPEN_ANGLE, 0);
  // The closed slab relative to the hinge: x across its thickness, z across its width.
  return [
    [-h - t / 2, 0],
    [-h + t / 2, 0],
    [-h + t / 2, 2 * r],
    [-h - t / 2, 2 * r],
  ].map(([dx, dz]) => new THREE.Vector3(dx, 0, dz).applyEuler(turn).add(hinge));
}

/** The Vault robot's seat in the hallway, against the window (-z) wall, before the door. */
export const HALL_SEAT = new THREE.Vector3(HALL.endX - 1.0, FLOOR_Y, HALL.z - 0.92);

/** The hub's hatch (where the camera flies in from outside). */
export const HATCH = { z: HUB.radius, centreY: FLOOR_Y + 1.2 } as const;

/**
 * The station's big outer ring (outside model, belt/station.ts): a torus of this
 * radius and tube round the hub, its plane turned `tilt` radians about y from the
 * x = 0 plane. The hatch axis (+z) then meets the ring's plane only at the hub's
 * centre: the tube's centre circle comes no nearer the axis than radius × sin(tilt)
 * (about 2.8), so the camera can fly straight in along the axis.
 */
export const RING = { radius: 6.6, tube: 0.62, tilt: 0.44 } as const;

/** The ring's own axis (the normal of its plane), in station coordinates. */
export const RING_AXIS = new THREE.Vector3(Math.cos(RING.tilt), 0, -Math.sin(RING.tilt));

/** Distance from a point (station coordinates) to the ring tube's centre circle. */
export function ringCentreDistance(p: THREE.Vector3): number {
  const along = p.dot(RING_AXIS);
  const across = Math.sqrt(Math.max(0, p.lengthSq() - along * along));
  return Math.hypot(across - RING.radius, along);
}

/** Distance from a point to the ring tube's surface (negative inside the tube). */
export const ringTubeDistance = (p: THREE.Vector3): number => ringCentreDistance(p) - RING.tube;

/**
 * Where the camera stops outside the hatch while its door opens: on the hatch's
 * axis (x = 0), at the camera's inside height plus a little, and inside the
 * station's outer ring (RING, the tube's inner edge about 6 from the hub).
 */
export const HATCH_DOCK = { x: 0, y: HATCH.centreY + 0.5, z: 5.2 } as const;

/**
 * The Vault greeting (first visit of each app session), as phase end times in
 * seconds from when it starts: the robot rises from its hallway seat, moves to
 * the wheel, cracks it (bolts slide back), the door swings open, the robot
 * glides in to its chair and hops into the seat.
 */
export const VAULT_GREETING = {
  rise: 0.8,
  toWheel: 1.4,
  crack: 3.6,
  swing: 5.4,
  glide: 7.0,
  seated: 7.6,
} as const;

/** How high a robot floats when it's off its chair (it hovers instead of walking). */
export const ROBOT_HOVER = 0.14;

/** Room origin relative to its module's centre (floor below the module axis). */
export const ROOM_OFFSET = new THREE.Vector3(0, -1.0, 0);
/** Which side wall has the hallway door (+x for Mission Control, -x for the Vault). */
export const doorSide = (m: Module) => (m === "planner" ? 1 : -1);

const MONITOR_AT = new THREE.Vector3(0, 1.36, 1.1);
const SCREEN_VIEW_DISTANCE = 1.24;

/** Camera points for a room (room coordinates). */
export function roomView(m: Module) {
  const side = doorSide(m);
  const turn = new THREE.Euler(0.2, -0.25 * side, 0, "YXZ");
  const normal = new THREE.Vector3(0, 0, -1).applyEuler(turn);
  return {
    turn,
    /** Third person: behind, above and to one side of the robot, so most of the screen shows. */
    camera: new THREE.Vector3(1.2 * side, 2.3, -2.2),
    screen: MONITOR_AT.clone(),
    screenCamera: MONITOR_AT.clone().addScaledVector(normal, SCREEN_VIEW_DISTANCE),
  };
}
