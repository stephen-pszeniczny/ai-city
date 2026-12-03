// The desk keyboard: a base, separate keys (near only) and a thin tint backlight.
// Centred on its own origin, lying flat; the parent puts it under the robot's hands.
import { useEffect, useLayoutEffect, useMemo, useRef } from "react";
import * as THREE from "three";

import type { Detail } from "../belt/lod";

const ROWS = 5;
const COLS = 14;

export function Keyboard({
  tint,
  detail,
  position,
}: {
  tint: string;
  detail: Detail;
  position: THREE.Vector3;
}) {
  const mats = useMemo(
    () => ({
      kbBase: new THREE.MeshStandardMaterial({ color: 0x1b1f28, roughness: 0.4, metalness: 0.6 }),
      key: new THREE.MeshStandardMaterial({ color: 0x3d4558, roughness: 0.55, metalness: 0.2 }),
      keyGlow: new THREE.MeshBasicMaterial({
        color: new THREE.Color(tint).multiplyScalar(0.9),
        toneMapped: false,
      }),
    }),
    [tint],
  );
  useEffect(() => () => Object.values(mats).forEach((m) => m.dispose()), [mats]);
  const keyGeo = useMemo(() => new THREE.BoxGeometry(0.034, 0.012, 0.03), []);
  useEffect(() => () => keyGeo.dispose(), [keyGeo]);
  const keys = useRef<THREE.InstancedMesh>(null);
  useLayoutEffect(() => {
    const m = keys.current;
    if (!m) return;
    const o = new THREE.Object3D();
    let i = 0;
    for (let r = 0; r < ROWS; r++) {
      for (let c = 0; c < COLS; c++) {
        o.position.set((c - (COLS - 1) / 2) * 0.04, 0.012, (r - (ROWS - 1) / 2) * 0.036);
        o.scale.set(1, 1, 1);
        o.updateMatrix();
        m.setMatrixAt(i++, o.matrix);
      }
    }
    // Space bar.
    o.position.set(0, 0.012, ((ROWS + 1) / 2) * 0.036);
    o.scale.set(6, 1, 1);
    o.updateMatrix();
    m.setMatrixAt(i, o.matrix);
    m.instanceMatrix.needsUpdate = true;
  }, [detail]);
  return (
    <group position={position}>
      <mesh material={mats.kbBase} castShadow>
        <boxGeometry args={[0.62, 0.018, 0.25]} />
      </mesh>
      {detail === "near" ? (
        <instancedMesh ref={keys} args={[keyGeo, mats.key, ROWS * COLS + 1]} key="keys" />
      ) : null}
      <mesh position={[0, -0.006, -0.126]} material={mats.keyGlow}>
        <boxGeometry args={[0.6, 0.004, 0.003]} />
      </mesh>
    </group>
  );
}
