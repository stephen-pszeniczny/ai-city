// The desk keyboard: a base, separate keys (near only) and a thin tint backlight, built by
// buildKeyboard from the desk's shared materials. The parent puts it under the robot's hands.
import { useEffect, useMemo } from "react";
import * as THREE from "three";

import type { Detail } from "../belt/lod";
import { buildKeyboard, disposeParts, type DeskMats } from "./deskParts";

export function Keyboard({
  mats,
  detail,
  position,
}: {
  /** The desk's one shared material set (the parent frees it). */
  mats: DeskMats;
  detail: Detail;
  position: THREE.Vector3;
}) {
  const keyboard = useMemo(() => buildKeyboard(mats, detail === "near"), [mats, detail]);
  useEffect(() => () => disposeParts(keyboard), [keyboard]);
  return <primitive object={keyboard} position={position} />;
}
