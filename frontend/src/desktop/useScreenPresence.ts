// Keeps the computer page's presence (opening, open, closing) next to the URL view. While it
// opens or closes, the animation frame goes straight to the page's elements through
// `source`, so the app tree is not re-rendered sixty times a second.
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";

import type { View } from "../belt/levels";
import { openingFrame, type OpeningFrame } from "./opening";
import { nextPresence, settlePresence, type Presence } from "./presence";

const seconds = () => performance.now() / 1000;
const NONE: OpeningFrame = { glow: 0, page: 0, sceneVisible: true };

export type FrameSource = {
  get: () => OpeningFrame;
  subscribe: (fn: (f: OpeningFrame) => void) => () => void;
};

export function useScreenPresence(
  view: View,
  reducedMotion: boolean,
): { presence: Presence; sceneVisible: boolean; source: FrameSource } {
  const [presence, setPresence] = useState<Presence>(null);
  const [sceneVisible, setSceneVisible] = useState(true);
  const presenceRef = useRef<Presence>(null);
  const frameRef = useRef<OpeningFrame>(NONE);
  const listeners = useRef(new Set<(f: OpeningFrame) => void>());

  const frameNow = useCallback(
    (p: Presence): OpeningFrame =>
      p ? openingFrame(p.phase, seconds() - p.startedAt, reducedMotion) : NONE,
    [reducedMotion],
  );

  const apply = useCallback(
    (p: Presence) => {
      presenceRef.current = p;
      setPresence(p);
      const f = frameNow(p);
      frameRef.current = f;
      setSceneVisible(f.sceneVisible);
      listeners.current.forEach((l) => l(f));
    },
    [frameNow],
  );

  const key = view.level === "screen" ? `screen:${view.id}` : "away";
  useLayoutEffect(() => {
    apply(nextPresence(presenceRef.current, view, seconds()));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);

  const moving = presence?.phase === "opening" || presence?.phase === "closing";
  useEffect(() => {
    if (!moving) return;
    let raf = 0;
    const step = () => {
      const settled = settlePresence(presenceRef.current, seconds(), reducedMotion);
      if (settled !== presenceRef.current) {
        apply(settled);
      } else {
        const f = frameNow(presenceRef.current);
        frameRef.current = f;
        listeners.current.forEach((l) => l(f));
        setSceneVisible((was) => (was === f.sceneVisible ? was : f.sceneVisible));
      }
      raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [moving, presence?.startedAt, reducedMotion, apply, frameNow]);

  const source = useMemo<FrameSource>(
    () => ({
      get: () => frameRef.current,
      subscribe: (fn) => {
        listeners.current.add(fn);
        return () => listeners.current.delete(fn);
      },
    }),
    [],
  );
  return { presence, sceneVisible, source };
}
