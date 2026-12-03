// The robot's swivel chair: five-spoke base, post, cushioned seat and a low back. The back hangs
// on a hinge at the cushion's rear edge; the robot's component turns it (see chairLean.ts) so the
// back gives way when the robot leans.
import type { RefObject } from "react";
import * as THREE from "three";

import { CHAIR_BACK, CUSHION_R } from "./chairLean";
import { ROBOT } from "./robotPoses";

type ChairMats = {
  chair: THREE.Material;
  dark: THREE.Material;
  cushion: THREE.Material;
};

const SPOKES = [0, 1, 2, 3, 4];
const PANEL_CENTRE = CHAIR_BACK.panelStart + CHAIR_BACK.height / 2;

/** `backRef` is the hinge group: set its rotation.x and position.z each frame. */
export function Chair({
  mats,
  near,
  backRef,
}: {
  mats: ChairMats;
  near: boolean;
  backRef: RefObject<THREE.Group | null>;
}) {
  return (
    <>
      <mesh position={[0, 0.06, 0]} material={mats.chair}>
        <cylinderGeometry args={[0.04, 0.04, 0.12, 8]} />
      </mesh>
      {near &&
        SPOKES.map((i) => {
          const a = (i / 5) * Math.PI * 2;
          return (
            <group key={i} rotation={[0, a, 0]}>
              <mesh position={[0.13, 0.04, 0]} rotation={[0, 0, Math.PI / 2]} material={mats.chair}>
                <cylinderGeometry args={[0.018, 0.022, 0.26, 6]} />
              </mesh>
              <mesh position={[0.26, 0.025, 0]} material={mats.dark}>
                <sphereGeometry args={[0.026, 8, 6]} />
              </mesh>
            </group>
          );
        })}
      <mesh position={[0, 0.27, 0]} material={mats.chair}>
        <cylinderGeometry args={[0.03, 0.03, 0.36, 8]} />
      </mesh>
      <mesh position={[0, ROBOT.seatY - 0.03, 0]} material={mats.cushion} castShadow>
        <cylinderGeometry args={[CUSHION_R, 0.28, 0.07, 28]} />
      </mesh>
      {near && (
        <group ref={backRef} position={[0, CHAIR_BACK.hingeY, CHAIR_BACK.restZ]}>
          <mesh position={[0, PANEL_CENTRE, 0]} material={mats.cushion} castShadow>
            <boxGeometry args={[CHAIR_BACK.width, CHAIR_BACK.height, CHAIR_BACK.thickness]} />
          </mesh>
          {[-1, 1].map((s) => (
            <mesh key={s} position={[s * 0.19, CHAIR_BACK.panelStart, 0.02]} material={mats.chair}>
              <boxGeometry args={[0.03, 0.14, 0.03]} />
            </mesh>
          ))}
        </group>
      )}
    </>
  );
}
