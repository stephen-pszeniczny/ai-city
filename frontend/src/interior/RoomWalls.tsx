// A station room's shell: light panelled walls with seams, ribs, recessed light strips, skirting,
// warm ceiling coves and framed windows (roomParts.ts builds the shell), plus the flush status
// displays on the walls. The deposit boxes of the Vault are the room's own (ControlStation).
import { useEffect, useMemo } from "react";
import * as THREE from "three";

import { LOOK } from "../belt/look";
import { buildRoomWalls, disposeRoomMaterials, roomMaterials } from "./roomParts";
import { doorSide, FAR_BAYS, ROOM_BACK_PANELS, ROOM_SIZE, roomMidX } from "./stationLayout";
import { ROOM_PANELS } from "./panelKinds";
import { WallPanel } from "./WallPanels";

export function RoomWalls({ id, tint }: { id: "planner" | "finance"; tint: string }) {
  const side = doorSide(id);
  const panels = ROOM_PANELS[id];
  const mid = roomMidX(id);
  const mats = useMemo(() => roomMaterials(id, tint, LOOK.quality.level), [id, tint]);
  useEffect(() => () => disposeRoomMaterials(mats), [mats]);
  const shell = useMemo(() => buildRoomWalls(id, mats, LOOK.quality.level), [id, mats]);
  useEffect(
    () => () =>
      shell.traverse((o) => {
        (o as THREE.Mesh).geometry?.dispose();
      }),
    [shell],
  );
  const farFace = -side * ROOM_SIZE.far + side * 0.05;
  const doorFace = side * ROOM_SIZE.near - side * 0.05;
  return (
    <group>
      <primitive object={shell} />
      {/* Far side wall: three flush displays between the ribs. */}
      {FAR_BAYS.zs.map((z, i) => (
        <WallPanel
          key={z}
          kind={panels.far[i] ?? "bars"}
          width={FAR_BAYS.panelWidth}
          height={FAR_BAYS.panelTop - FAR_BAYS.panelBottom}
          position={[farFace + side * 0.03, (FAR_BAYS.panelBottom + FAR_BAYS.panelTop) / 2, z]}
          rotation={[0, (side * Math.PI) / 2, 0]}
        />
      ))}
      <WallPanel
        kind={panels.door}
        width={0.5}
        height={0.8}
        position={[doorFace - side * 0.03, 1.4, -1.7]}
        rotation={[0, (-side * Math.PI) / 2, 0]}
      />
      {/* Back wall of Mission Control: two displays (the Vault has its deposit boxes). */}
      {panels.back.length > 0 &&
        ROOM_BACK_PANELS.xs.map((x, i) => (
          <WallPanel
            key={x}
            kind={panels.back[i] ?? "orbit"}
            width={ROOM_BACK_PANELS.w}
            height={ROOM_BACK_PANELS.h}
            position={[mid + x, ROOM_BACK_PANELS.y, ROOM_SIZE.back + 0.07]}
          />
        ))}
    </group>
  );
}
