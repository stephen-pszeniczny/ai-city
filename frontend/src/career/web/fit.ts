// How far back the camera starts so the whole web is on screen.

/** The zoom limits. */
export const MIN_DISTANCE = 120;
export const MAX_DISTANCE = 1100;
const FILL = 0.85;

/**
 * The distance from the centre (what the camera looks at and turns around) at which the
 * sphere holding every node fills about 85 % of the view's smaller side.
 */
export function fitDistance(positions: Float32Array, fovDeg: number, aspect: number): number {
  let radius = 0;
  for (let i = 0; i + 2 < positions.length; i += 3) {
    radius = Math.max(radius, Math.hypot(positions[i]!, positions[i + 1]!, positions[i + 2]!));
  }
  // A view with no size yet (aspect 0 or not a number) counts as square.
  const narrow = aspect > 0 ? Math.min(1, aspect) : 1;
  const half = Math.atan(FILL * Math.tan((fovDeg * Math.PI) / 360) * narrow);
  return Math.min(MAX_DISTANCE, Math.max(MIN_DISTANCE, radius / Math.sin(half) || 0));
}
