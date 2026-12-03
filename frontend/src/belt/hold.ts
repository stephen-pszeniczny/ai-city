// When a 3D piece should do its per-frame animation. While the computer screen is open
// the scene holds still (robots, Earth, sky, gadgets) except the asteroid orbit, and
// anything out of the camera's view stops too. Pure, so it's tested on its own.

export function shouldAnimate(o: { hold: boolean; inView: boolean; keepMoving: boolean }): boolean {
  if (o.keepMoving) return true;
  return !o.hold && o.inView;
}

/** Is `o` visible, and so is every group above it? (A hidden parent hides what it holds.) */
export function visibleUp(o: { visible: boolean; parent: unknown } | null): boolean {
  for (let n = o; n; n = n.parent as typeof o) if (!n.visible) return false;
  return !!o;
}
