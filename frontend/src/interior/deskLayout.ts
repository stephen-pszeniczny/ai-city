// The wide curved desk of the asteroid desks, as pure numbers (no meshes), in work units
// (before WORK_SCALE), x right, z toward the screen, origin at the robot's seat.
import { SIDE_MONITOR_SIZE } from "./deskSize.ts";

/**
 * The desk top is a ring sector about (0, centreZ): inner radius innerR, depth across, swept
 * sweepDeg centred on +z. The centre sits behind the seat so the keyboard (z 0.6) and the
 * main screen (z 0.95) both stand on the strip, with the inner edge 0.48 ahead of the seat.
 */
export const CURVED_DESK = {
  innerR: 0.68,
  depth: 0.64,
  sweepDeg: 150,
  topY: 0.75,
  centreZ: -0.2,
} as const;

/** The two side monitors, mirrored: angle about the arc centre from +z, standing on the desk. */
export const SIDE_MONITORS: { angleDeg: number; width: number; height: number }[] = [
  { angleDeg: -45, ...SIDE_MONITOR_SIZE },
  { angleDeg: 45, ...SIDE_MONITOR_SIZE },
];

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
  const mid = innerR + depth / 2;
  for (const m of SIDE_MONITORS) {
    const a = (m.angleDeg * Math.PI) / 180;
    const x = mid * Math.sin(a);
    const z = centreZ + mid * Math.cos(a);
    // the monitor's base is a width x width square at most; its far corner bounds it
    maxRadius = Math.max(maxRadius, Math.hypot(Math.abs(x) + m.width / 2, z + m.width / 2));
  }
  return { maxRadius };
}
