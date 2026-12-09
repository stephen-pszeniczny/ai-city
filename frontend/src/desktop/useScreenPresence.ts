// Keeps the computer page's presence (opening, open, closing) next to the URL view, and
// drives its frame with requestAnimationFrame only while it is opening or closing.
import { useEffect, useLayoutEffect, useState } from "react";

import type { View } from "../belt/levels";
import { openingFrame, type OpeningFrame } from "./opening";
import { nextPresence, settlePresence, type Presence } from "./presence";

const seconds = () => performance.now() / 1000;
const NONE: OpeningFrame = { glow: 0, page: 0, sceneVisible: true };

export function useScreenPresence(
  view: View,
  reducedMotion: boolean,
): { presence: Presence; frame: OpeningFrame } {
  const [presence, setPresence] = useState<Presence>(null);
  const [, tick] = useState(0);

  const key = view.level === "screen" ? `screen:${view.id}` : "away";
  useLayoutEffect(() => {
    setPresence((p) => nextPresence(p, view, seconds()));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);

  const moving = presence?.phase === "opening" || presence?.phase === "closing";
  useEffect(() => {
    if (!moving) return;
    let raf = 0;
    const step = () => {
      setPresence((p) => settlePresence(p, seconds(), reducedMotion));
      tick((n) => n + 1);
      raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [moving, presence?.startedAt, reducedMotion]);

  const frame = presence
    ? openingFrame(presence.phase, seconds() - presence.startedAt, reducedMotion)
    : NONE;
  return { presence, frame };
}
