// The small personal things on an asteroid's desk (a dish toy, a glowing orb, parcels, a dumbbell...).
// Placement is in deskItems.ts, the models in deskItemModels.ts. They are decorative, belong to
// the building (a click opens it) and share one material set per desk. Work units.
import { useFrame } from "@react-three/fiber";
import { useEffect, useMemo } from "react";
import type { Group, Mesh } from "three";

import type { BuildingId } from "../api";
import type { Detail } from "../belt/lod";
import { LOOK } from "../belt/look";
import { ORB_BOB, ORB_REST_Y, buildDeskItem, orbLift, type DeskItemMats } from "./deskItemModels";
import { deskItemsFor, itemPlace } from "./deskItems";
import { stampBuilding } from "./deskParts";

export function DeskItems({
  id,
  mats,
  detail,
  reducedMotion = false,
}: {
  id: BuildingId;
  /** The desk's one shared item material set (the parent frees it). */
  mats: DeskItemMats;
  detail: Detail;
  reducedMotion?: boolean;
}) {
  const near = detail === "near";
  // The smallest details only up close and on High.
  const fine = near && LOOK.quality.level === "high";
  const items = useMemo(
    () =>
      deskItemsFor(id).map((spot) => {
        const g = buildDeskItem(spot.kind, mats, fine);
        stampBuilding(g, id);
        return { spot, g, place: itemPlace(spot) };
      }),
    [id, mats, fine],
  );
  useEffect(
    () => () => items.forEach(({ g }) => g.traverse((o) => (o as Mesh).geometry?.dispose())),
    [items],
  );
  // the orb's gentle bob (none on reduced motion)
  useFrame((state) => {
    const lift = orbLift(state.clock.elapsedTime, LOOK.interiors.deskItems.orbBob, reducedMotion);
    for (const { g } of items) {
      const orb = g.getObjectByName(ORB_BOB) as Group | undefined;
      if (orb) orb.position.y = ORB_REST_Y + lift;
    }
  });
  if (detail === "far") return null;
  const size = LOOK.interiors.deskItems.size;
  return (
    <group>
      {items.map(({ spot, g, place }) => (
        <group
          key={spot.kind}
          position={[place.x, place.y, place.z]}
          rotation={[0, place.yaw, 0]}
          scale={size}
        >
          <primitive object={g} />
        </group>
      ))}
    </group>
  );
}
