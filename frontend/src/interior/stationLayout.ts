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

/** Half the thickness of a hallway's side walls (boxes centred on z = HALL.z ± HALL.width / 2). */
export const HALL_WALL_HALF = 0.05;

/** Both hallways run along x at z = HALL.z, from the hub's wall to the room's side wall. */
export const HALL = { z: 0, width: 2.3, height: 2.4, startX: 2.7, endX: 8.3 } as const;

/** Module centres (rooms are built around these, see roomView below). */
export const MODULE_X = { planner: -10.5, finance: 10.5 } as const;

/**
 * Room size (x by z) and ceiling. The window is the front (+z) wall. `width` is split
 * round the robot's x = 0: `near` on the door side (the room ends exactly at the end of its
 * hallway, HALL.endX, so the hallway and the vault door stay where they are) and `far`
 * on the other side. The module hull is a cylinder 8 long, so the far wall (3.2 from the
 * module's centre) is well inside it; the box's floor corners reach beyond the hull's
 * round section, as the old room's did.
 */
export const ROOM_SIZE = {
  width: 5.4,
  near: MODULE_X.finance - HALL.endX,
  far: 5.4 - (MODULE_X.finance - HALL.endX),
  back: -3.0,
  front: 2.2,
  height: 2.8,
} as const;

/** Which side wall has the hallway door (+x for Mission Control, -x for the Vault). */
export const doorSide = (m: Module) => (m === "planner" ? 1 : -1);

/** The room's middle in x (room coordinates, relative to the robot): the door side is nearer. */
export const roomMidX = (m: Module) => (-doorSide(m) * (ROOM_SIZE.far - ROOM_SIZE.near)) / 2;

/** The room's x range (room coordinates, relative to the robot). */
export const roomSpanX = (m: Module): [number, number] => {
  const side = doorSide(m);
  const [a, b] = [side * ROOM_SIZE.near, -side * ROOM_SIZE.far];
  return [Math.min(a, b), Math.max(a, b)];
};

/**
 * The glass: wall "window" is the front wall (+z), wall "back" the rear one. `x` is the
 * window's centre from the room's middle (so one list serves both rooms), `y` its bottom
 * above the floor. The side walls stay solid (door, flush displays, light strips). A
 * panoramic band of three bays across the front, a clerestory of three above the back wall.
 */
export type RoomWindow = { wall: "window" | "back"; x: number; y: number; w: number; h: number };
export const ROOM_WINDOWS: readonly RoomWindow[] = [
  { wall: "window", x: -1.93, y: 0.4, w: 1.3, h: 2.2 },
  { wall: "window", x: 0, y: 0.4, w: 2.24, h: 2.2 },
  { wall: "window", x: 1.93, y: 0.4, w: 1.3, h: 2.2 },
  { wall: "back", x: -1.75, y: 2.3, w: 1.5, h: 0.32 },
  { wall: "back", x: 0, y: 2.3, w: 1.5, h: 0.32 },
  { wall: "back", x: 1.75, y: 2.3, w: 1.5, h: 0.32 },
];

/** A rectangle on a wall, in room coordinates (x relative to the robot, y above the floor). */
export type WallRect = { x0: number; x1: number; y0: number; y1: number };

/** Each window as a rectangle, in room coordinates (x relative to the robot). */
export const roomWindowRects = (m: Module): (WallRect & { wall: RoomWindow["wall"] })[] =>
  ROOM_WINDOWS.map((w) => ({
    wall: w.wall,
    x0: roomMidX(m) + w.x - w.w / 2,
    x1: roomMidX(m) + w.x + w.w / 2,
    y0: w.y,
    y1: w.y + w.h,
  }));

/**
 * What hangs on the back wall (centred on the room's middle): the Mission Control panels,
 * or the Vault's deposit-box grid. Rectangles in room coordinates.
 */
export const ROOM_BACK_PANELS = { xs: [-1.4, 1.4], w: 0.9, h: 1.2, y: 1.4 } as const;
export const ROOM_BACK_BOXES = { cols: 9, rows: 5, pitchX: 0.42, pitchY: 0.36, y: 0.55 } as const;
export const ROOM_BACK_SPOTS = (m: Module): (WallRect & { name: string })[] => {
  const mid = roomMidX(m);
  if (m === "finance") {
    const b = ROOM_BACK_BOXES;
    const halfX = ((b.cols - 1) / 2) * b.pitchX + 0.19;
    return [
      {
        name: "deposit boxes",
        x0: mid - halfX,
        x1: mid + halfX,
        y0: b.y - 0.16,
        y1: b.y + (b.rows - 1) * b.pitchY + 0.16,
      },
    ];
  }
  const p = ROOM_BACK_PANELS;
  return p.xs.map((x) => ({
    name: "panel",
    x0: mid + x - p.w / 2,
    x1: mid + x + p.w / 2,
    y0: p.y - p.h / 2,
    y1: p.y + p.h / 2,
  }));
};

/**
 * The far side wall's three bays (between its ribs, which are 0.14 wide): each has one flush
 * display. `zs` are the bays' centres (room coordinates, front to back is increasing z),
 * `half` the clear half-width between ribs, and the displays fill `panelBottom` to `panelTop`
 * above the floor. Level-up pieces on that wall go below or above the displays, never over them,
 * or in the end strip.
 */
export const FAR_BAYS = {
  zs: [-1.7, -0.4, 0.9],
  half: 0.58,
  panelBottom: 0.825,
  panelTop: 2.175,
  /** A display's width: the clear width between ribs (2 x half) less 0.08 of wall each side. */
  panelWidth: 1.0,
  /** The plain strip of wall between the last rib and the window wall: no display, 0.5 wide. */
  end: { z: 1.885, half: 0.25 },
} as const;

/** The far wall's four ribs (room z): one between each pair of bays and one at each end. */
export const FAR_RIBS: readonly number[] = (() => {
  const [a, b, c] = FAR_BAYS.zs;
  const mid = (x: number, y: number) => (x + y) / 2;
  return [a - (b - a) / 2, mid(a, b), mid(b, c), c + (c - b) / 2];
})();

/**
 * The rounded control desk: a sector of a ring round the chair (the robot, at x = 0),
 * opening away from the window. Angles are measured from +z (straight ahead); the ring
 * runs `innerR` to `innerR + depth` from the point (0, z); the top is `topY` above the floor.
 */
export const CONSOLE_DESK = { innerR: 0.62, depth: 0.48, sweepDeg: 150, topY: 0.78, z: 0 } as const;

/**
 * Where the camera shows the station's inside (and hides the outside model): all of both rooms
 * and the hallways and hub, with 0.2 to spare. Derived from the rooms' size, so a camera in a
 * room never flips to the exterior view. The hatch (z = HUB.radius) stays outside it.
 */
export const STATION_INSIDE = {
  x: MODULE_X.finance + ROOM_SIZE.far + 0.2,
  zMin: ROOM_SIZE.back - 0.2,
  zMax: 2.55,
  yMin: -1.3,
  yMax: 2.2,
} as const;

/** Is this point (station coordinates) inside STATION_INSIDE? */
export const insideStation = (c: { x: number; y: number; z: number }): boolean =>
  Math.abs(c.x) < STATION_INSIDE.x &&
  c.y > STATION_INSIDE.yMin &&
  c.y < STATION_INSIDE.yMax &&
  c.z > STATION_INSIDE.zMin &&
  c.z < STATION_INSIDE.zMax;

/** Is a floor point (room coordinates) inside the room, away from the walls and off the desk? */
export function roomClear(m: Module, p: { x: number; z: number }): boolean {
  const [lo, hi] = roomSpanX(m);
  const edge = 0.1;
  if (p.x < lo + edge || p.x > hi - edge) return false;
  if (p.z < ROOM_SIZE.back + edge || p.z > ROOM_SIZE.front - edge) return false;
  return !onConsoleDesk(p);
}

/** Is a floor point (room coordinates) under the console desk's sector, with 0.02 to spare? */
export function onConsoleDesk(p: { x: number; z: number }): boolean {
  const dz = p.z - CONSOLE_DESK.z;
  const r = Math.hypot(p.x, dz);
  const inRing =
    r > CONSOLE_DESK.innerR - 0.02 && r < CONSOLE_DESK.innerR + CONSOLE_DESK.depth + 0.02;
  const inSweep = Math.abs(Math.atan2(p.x, dz)) <= (CONSOLE_DESK.sweepDeg / 2) * (Math.PI / 180);
  return inRing && inSweep;
}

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

/**
 * The Vault robot's seat in the hallway, on the window (-z) side, before the door. Far enough in
 * that the robot and seat (0.3 radius) clear the wall's inner face by 0.11 (the wall is
 * HALL_WALL_HALF thick either side of its centre plane), and well off the camera's line.
 */
export const HALL_SEAT = new THREE.Vector3(HALL.endX - 1.0, FLOOR_Y, HALL.z - 0.69);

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

const MONITOR_AT = new THREE.Vector3(0, 1.268, 1.03);
const SCREEN_VIEW_DISTANCE = 1.24;

/** Camera points for a room (room coordinates). */
export function roomView(m: Module) {
  const side = doorSide(m);
  const turn = new THREE.Euler(0.28, -0.25 * side, 0, "YXZ");
  const normal = new THREE.Vector3(0, 0, -1).applyEuler(turn);
  return {
    turn,
    /** Third person: behind, above and to one side of the robot, so most of the screen shows. */
    camera: new THREE.Vector3(1.2 * side, 2.3, -2.2),
    screen: MONITOR_AT.clone(),
    screenCamera: MONITOR_AT.clone().addScaledVector(normal, SCREEN_VIEW_DISTANCE),
  };
}
