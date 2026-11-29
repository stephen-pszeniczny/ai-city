// How far back the camera starts. The aim is the approved mockup's view (about 590 from
// the centre on a wide screen) for a full web and for the bare frame alike.

/** The zoom limits. */
export const MIN_DISTANCE = 120;
export const MAX_DISTANCE = 1100;
// The web is a flat disc seen almost side on, so it is much shorter than it is wide.
const SHARE = 0.9; // of the orbs, nearest first: a few far-flung ones don't count
const FILL = 1.14; // their sphere may overfill the view's smaller side a little

/**
 * The distance from the centre (what the camera looks at and turns around) at which the
 * sphere holding 90 % of the nodes spans 114 % of the view's smaller side.
 */
export function fitDistance(positions: Float32Array, fovDeg: number, aspect: number): number {
  const radii = new Float64Array(Math.floor(positions.length / 3))
    .map((_, i) => Math.hypot(positions[i * 3]!, positions[i * 3 + 1]!, positions[i * 3 + 2]!))
    .sort();
  const radius = radii[Math.ceil(radii.length * SHARE) - 1] ?? 0;
  // A view with no size yet (aspect 0 or not a number) counts as square.
  const narrow = aspect > 0 ? Math.min(1, aspect) : 1;
  const half = Math.atan(FILL * Math.tan((fovDeg * Math.PI) / 360) * narrow);
  return Math.min(MAX_DISTANCE, Math.max(MIN_DISTANCE, radius / Math.sin(half) || 0));
}
