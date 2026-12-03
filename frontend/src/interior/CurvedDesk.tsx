// The open desk under the stars: a wide curved desk with a keyboard, and the round pad it stands
// on. Parts come from deskParts.ts. Work units; the parent scales the group by WORK_SCALE.
import { useEffect, useMemo } from "react";
import * as THREE from "three";

import type { BuildingId } from "../api";
import type { Detail } from "../belt/lod";
import { buildCurvedDesk, buildPad, stampBuilding, type DeskMats } from "./deskParts";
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
  mats,
  detail = "near",
}: {
  id: BuildingId;
  tint: string;
  /** The desk's one shared material set (the parent frees it). */
  mats: DeskMats;
  detail?: Detail;
}) {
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
export function DeskPad({ id, mats }: { id: BuildingId; mats: DeskMats }) {
  const pad = useMemo(() => {
    const g = buildPad(mats);
    stampBuilding(g, id);
    return g;
  }, [mats, id]);
  useEffect(() => () => freeAll(pad), [pad]);
  return <primitive object={pad} />;
}
