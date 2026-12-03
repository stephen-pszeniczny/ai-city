// The small personal things on an asteroid's desk (a dish toy, a rocket, parcels, a dumbbell...).
// Placement is in deskItems.ts, the models in deskItemModels.ts. They are decorative, belong to
// the building (a click opens it) and share one material set per desk. Work units.
import { useEffect, useMemo } from "react";
import type { Mesh } from "three";

import type { BuildingId } from "../api";
import type { Detail } from "../belt/lod";
import { LOOK } from "../belt/look";
import { buildDeskItem, type DeskItemMats } from "./deskItemModels";
import { deskItemsFor, itemPlace } from "./deskItems";
import { stampBuilding } from "./deskParts";

export function DeskItems({
  id,
  mats,
  detail,
}: {
  id: BuildingId;
  /** The desk's one shared item material set (the parent frees it). */
  mats: DeskItemMats;
  detail: Detail;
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
