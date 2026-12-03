// The open desk under the stars: a wide curved desk with a keyboard, and the round pad it stands
// on. Parts come from deskParts.ts. Work units; the parent scales the group by WORK_SCALE.
import { useEffect, useMemo } from "react";
import * as THREE from "three";

import type { BuildingId } from "../api";
import { LOOK } from "../belt/look";
import type { Detail } from "../belt/lod";
import { buildCurvedDesk, buildPad, deskMaterials, stampBuilding } from "./deskParts";
import { CURVED_DESK } from "./deskLayout";
import { Keyboard } from "./Keyboard";
import { ROBOT } from "./robotPoses";

/** Keyboard centre, just above the desk top, under the robot's hands. */
const KEYBOARD = new THREE.Vector3(ROBOT.keys.x, CURVED_DESK.topY + 0.012, ROBOT.keys.z);

function freeAll(root: THREE.Object3D) {
  root.traverse((o) => (o as THREE.Mesh).geometry?.dispose());
}

export function CurvedDesk({
  id,
  tint,
  detail = "near",
}: {
  id: BuildingId;
  tint: string;
  detail?: Detail;
}) {
  const mats = useMemo(() => deskMaterials(tint, LOOK.quality.level), [tint]);
  useEffect(() => () => Object.values(mats).forEach((m) => m.dispose()), [mats]);
  const desk = useMemo(() => {
    const g = buildCurvedDesk(mats, detail === "near");
    stampBuilding(g, id);
    return g;
  }, [mats, detail, id]);
  useEffect(() => () => freeAll(desk), [desk]);
  return (
    <group>
      <primitive object={desk} />
      <Keyboard tint={tint} detail={detail} position={KEYBOARD} />
    </group>
  );
}

/** The pad under the desk and the chair, with its glowing edge. */
export function DeskPad({ id, tint }: { id: BuildingId; tint: string }) {
  const mats = useMemo(() => deskMaterials(tint, LOOK.quality.level), [tint]);
  useEffect(() => () => Object.values(mats).forEach((m) => m.dispose()), [mats]);
  const pad = useMemo(() => {
    const g = buildPad(mats);
    stampBuilding(g, id);
    return g;
  }, [mats, id]);
  useEffect(() => () => freeAll(pad), [pad]);
  return <primitive object={pad} />;
}
