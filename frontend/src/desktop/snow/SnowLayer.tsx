// Draws the snow on every panel marked `data-snow` inside `rootRef`, and the tree on the one
// marked `data-tree`. It measures the panels, so the snow follows them when they resize, and
// rebuilds every frame while the rail slides (the `followKey` changes when it does).
import { useCallback, useId, useLayoutEffect, useRef, useState, type RefObject } from "react";

import { LOOK } from "../../belt/look";
import { useReducedMotion } from "../../ui/useReducedMotion";
import { snowShape, surfaceAt, type SnowShape } from "./snowShape";
import { Snowman } from "./Snowman";
import { Tree } from "./Tree";
import "./snow.css";

type PanelSnow = {
  key: number;
  left: number;
  top: number;
  width: number;
  shape: SnowShape;
  tree: { left: number; base: number } | null;
};

export function SnowLayer({
  rootRef,
  followKey,
  accent,
}: {
  rootRef: RefObject<HTMLElement | null>;
  followKey: unknown;
  /** The building's colour: the snowman's robot and hat band. */
  accent: string;
}) {
  const reduce = useReducedMotion();
  const uid = useId().replace(/:/g, "");
  const baseSeed = useRef(Math.floor(Math.random() * 1e6) + 1);
  const [panels, setPanels] = useState<PanelSnow[]>([]);

  const measure = useCallback(() => {
    const root = rootRef.current;
    if (!root) return;
    const A = root.getBoundingClientRect();
    const next: PanelSnow[] = [];
    root.querySelectorAll<HTMLElement>("[data-snow]").forEach((el, i) => {
      const R = el.getBoundingClientRect();
      if (R.width < 8) return;
      const radius = parseFloat(getComputedStyle(el).borderTopLeftRadius) || 20;
      const shape = snowShape({
        width: R.width,
        radius,
        maxH: Number(el.dataset.snow) || 16,
        seed: baseSeed.current + i * 101,
        mound: el.dataset.snowMound === "1",
      });
      const left = R.left - A.left,
        top = R.top - A.top;
      let tree: PanelSnow["tree"] = null;
      if (el.dataset.tree) {
        const x = shape.margin + R.width * LOOK.snow.treeAt;
        tree = {
          left: left + R.width * LOOK.snow.treeAt,
          base: top - surfaceAt(shape, x + 65) + 3,
        };
      }
      next.push({ key: i, left, top, width: R.width, shape, tree });
    });
    setPanels(next);
  }, [rootRef]);

  useLayoutEffect(() => {
    const root = rootRef.current;
    if (!root) return;
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(root);
    // The page's pane slides in for a moment when opened: measure again once it has settled.
    const settle = window.setTimeout(measure, 260);
    return () => {
      ro.disconnect();
      window.clearTimeout(settle);
    };
  }, [rootRef, measure]);

  // While the rail slides, rebuild every frame so the rail's snow stretches with it. With
  // reduced motion the rail jumps, so one rebuild at the end is enough.
  useLayoutEffect(() => {
    const ms = LOOK.screens.rail.seconds * 1000 + 100;
    if (reduce) {
      const t = window.setTimeout(measure, 60);
      return () => window.clearTimeout(t);
    }
    const t0 = performance.now();
    let raf = 0;
    const step = (now: number) => {
      measure();
      if (now - t0 < ms) raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [followKey, reduce, measure]);

  return (
    <div className="snow-layer" aria-hidden="true">
      {panels.map((p) => {
        const { shape } = p;
        const id = `${uid}-g${p.key}`;
        return (
          <svg
            key={p.key}
            className="snow-svg"
            width={p.width + 2 * shape.margin}
            height={shape.top + 130}
            style={{ left: p.left - shape.margin, top: p.top - shape.top }}
          >
            <defs>
              <linearGradient
                id={id}
                gradientUnits="userSpaceOnUse"
                x1="0"
                y1="0"
                x2="0"
                y2={shape.top + 60}
              >
                <stop offset="0" stopColor="#ffffff" />
                <stop offset=".45" stopColor="#f1f5fc" />
                <stop offset="1" stopColor="#d9e3f4" />
              </linearGradient>
            </defs>
            <path d={shape.topPath} fill={`url(#${id})`} />
            <path d={shape.lipPath} fill={`url(#${id})`} />
            <path d={shape.cornerPaths[0]} fill={`url(#${id})`} />
            <path d={shape.cornerPaths[1]} fill={`url(#${id})`} />
          </svg>
        );
      })}
      {panels.map((p) =>
        p.tree ? <Tree key={`t${p.key}`} left={p.tree.left} base={p.tree.base} /> : null,
      )}
      {panels.map((p) =>
        p.tree ? (
          <Snowman
            key={`s${p.key}`}
            left={p.left}
            width={p.width}
            groundAt={(f) => p.top - surfaceAt(p.shape, p.shape.margin + p.width * f) + 3}
            accent={accent}
          />
        ) : null,
      )}
    </div>
  );
}
