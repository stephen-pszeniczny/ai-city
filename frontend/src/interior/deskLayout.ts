// The wide curved desk of the asteroid desks, as pure numbers (no meshes), in work units
// (before WORK_SCALE), x right, z toward the screen, origin at the robot's seat.
import { DESK, SIDE_MONITOR_SIZE } from "./deskSize.ts";
import { ROBOT } from "./robotPoses.ts";
import { PROJECTOR_LENS } from "./workspace.ts";

/**
 * The desk top is a ring sector about (0, centreZ): inner radius innerR, depth across, swept
 * sweepDeg centred on +z. The centre sits behind the seat so the keyboard (z 0.6) and the
 * main screen (z 0.95) both stand on the strip, with the inner edge 0.48 ahead of the seat.
 */
export const CURVED_DESK = {
  innerR: 0.68,
  depth: 0.64,
  sweepDeg: 150,
  topY: DESK.topY,
  centreZ: -0.2,
} as const;

/** The two side monitors, mirrored: angle about the arc centre from +z, standing on the desk. */
export const SIDE_MONITORS: { angleDeg: number; width: number; height: number }[] = [
  { angleDeg: -45, ...SIDE_MONITOR_SIZE },
  { angleDeg: 45, ...SIDE_MONITOR_SIZE },
];

/**
 * Distance of the side monitors' stands from the arc centre: the strip's outer part, so the
 * water glass and the gadget (inner part, ROBOT.glass and ROBOT.gadget) stay in front of them.
 */
export const SIDE_MONITOR_R = 1.2;
/** A side monitor's stand: foot width (along the arc) and depth (across it). */
export const SIDE_MONITOR_FOOT = { width: 0.3, depth: 0.16 } as const;

/** The round platform the desk and chair stand on, centred on the seat. */
export const PAD = { radius: 1.5, edgeGlowWidth: 0.05 } as const;

/** The widest reach of the pad, desk and side monitors from the work origin. */
export function deskFootprint(): { maxRadius: number } {
  const { innerR, depth, sweepDeg, centreZ } = CURVED_DESK;
  const outer = innerR + depth;
  const end = (sweepDeg / 2) * (Math.PI / 180);
  let maxRadius = Math.max(PAD.radius, centreZ + outer);
  for (const r of [innerR, outer]) {
    maxRadius = Math.max(maxRadius, Math.hypot(r * Math.sin(end), centreZ + r * Math.cos(end)));
  }
  for (const m of SIDE_MONITORS) {
    const a = (m.angleDeg * Math.PI) / 180;
    const x = SIDE_MONITOR_R * Math.sin(a);
    const z = centreZ + SIDE_MONITOR_R * Math.cos(a);
    // the panel is the widest part; a width x width square round its stand bounds it
    maxRadius = Math.max(maxRadius, Math.hypot(Math.abs(x) + m.width / 2, z + m.width / 2));
  }
  return { maxRadius };
}

/**
 * Where the small things stand on the desk top (work units; y is the top). All on the strip,
 * clear of the keyboard, the mouse, the glass, the gadget and the side monitors' stands.
 */
export const PROP_SPOTS = {
  /** Right of the right monitor's inner side, in front of it. */
  plant: { x: 1.115, z: 0.296 },
  /** Mirror of the plant on the left. */
  lamp: { x: -0.976, z: 0.178 },
  /**
   * The career asteroid's second toy rocket (level-up tier 5): on the strip's front edge on the
   * robot's right, beyond the water glass and clear of the right side monitor, so it shows.
   */
  deskRocket: { x: 0.647, z: 0.236 },
  /** The monitor cable, dropping over the back edge behind the main screen. */
  cable: { x: 0.06, z: 1.05 },
} as const;

/** Every prop's anchor on the desk top: x, z and the top's y (the cable drops from it). */
export const PROP_ANCHORS = {
  mouse: { x: ROBOT.mouse.x, y: CURVED_DESK.topY, z: ROBOT.mouse.z },
  plant: { ...PROP_SPOTS.plant, y: CURVED_DESK.topY },
  lamp: { ...PROP_SPOTS.lamp, y: CURVED_DESK.topY },
  cable: { ...PROP_SPOTS.cable, y: CURVED_DESK.topY },
  deskRocket: { ...PROP_SPOTS.deskRocket, y: CURVED_DESK.topY },
  /** The hologram projector (only while the building is unbuilt). */
  projector: { x: PROJECTOR_LENS.x, y: CURVED_DESK.topY, z: PROJECTOR_LENS.z },
} as const;
