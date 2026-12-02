/** The bits of a scene object the warm-up touches (a THREE.Object3D fits). */
export type Cullable = { frustumCulled: boolean };

/**
 * Turns culling off on every object under `root` so one hidden draw uploads
 * everything, including what is off-screen. Returns a function that puts each
 * object's flag back exactly as it was.
 */
export function cullingOff(root: { traverse(fn: (o: Cullable) => void): void }): () => void {
  const saved: [Cullable, boolean][] = [];
  root.traverse((obj) => {
    saved.push([obj, obj.frustumCulled]);
    obj.frustumCulled = false;
  });
  return () => {
    for (const [obj, was] of saved) obj.frustumCulled = was;
  };
}
