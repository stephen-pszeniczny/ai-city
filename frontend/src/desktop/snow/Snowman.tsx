// The snowman scene on the snow at the top of the main panel (see snowmanPlan.ts for the
// steps and timing). A small robot with arms pushes a growing ball, rolls a head, adds a face
// and a hat and flies off; later the snowman tips over and melts into the drift.
import { useEffect, useRef, useState, type ReactElement } from "react";

import { LOOK } from "../../belt/look";
import { useReducedMotion } from "../../ui/useReducedMotion";
import {
  faceStep,
  shouldStartSnowman,
  snowmanAt,
  snowmanChunks,
  snowmanStop,
  snowmanTotal,
} from "./snowmanPlan";
import "./snowman.css";

/** True once the scene has played in this visit (until the app is reloaded). */
let playedThisVisit = false;

const ease = (p: number) => (p < 0.5 ? 2 * p * p : 1 - Math.pow(-2 * p + 2, 2) / 2);
const BIG = 28; // the big ball's final radius (px)
const HEAD = 15; // the head's radius (px)

export function Snowman({
  left,
  width,
  groundAt,
  accent,
}: {
  /** The panel's left edge and width, and the snow surface's y at a fraction of the width. */
  left: number;
  width: number;
  groundAt: (fraction: number) => number;
  accent: string;
}) {
  const reduce = useReducedMotion();
  const seed = useRef(Math.floor(Math.random() * 1e6) + 1);
  const stop = useRef(snowmanStop(seed.current));
  const chunks = useRef(snowmanChunks(seed.current));
  const [t, setT] = useState<number | null>(null);
  const [mound, setMound] = useState(0);

  // Start once the page has been open long enough, at most once per visit.
  useEffect(() => {
    if (reduce) return;
    const timer = window.setTimeout(() => {
      if (
        !shouldStartSnowman({
          openSeconds: LOOK.snow.snowman.startAfterSeconds,
          alreadyShown: playedThisVisit,
          reducedMotion: reduce,
        })
      )
        return;
      playedThisVisit = true;
      setT(0);
    }, LOOK.snow.snowman.startAfterSeconds * 1000);
    return () => window.clearTimeout(timer);
  }, [reduce]);

  // One animation loop while the scene runs. A hidden window pauses it (each step is capped).
  const running = t !== null && t < snowmanTotal();
  useEffect(() => {
    if (!running) return;
    let raf = 0;
    let last = performance.now();
    const step = (now: number) => {
      const dt = Math.min((now - last) / 1000, 0.1);
      last = now;
      setT((cur) => (cur === null ? cur : cur + dt));
      raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [running]);

  const { phase, p } = t === null ? { phase: "done" as const, p: 1 } : snowmanAt(t);

  // The mound the melted snowman leaves in the drift grows during the merge and stays.
  useEffect(() => {
    if (phase === "merge") setMound(ease(p));
    else if (phase === "done" && t !== null) setMound(1);
  }, [phase, p, t]);

  const sx = left + width * stop.current; // where the snowman stands
  const g = groundAt(stop.current);
  const el: ReactElement[] = [];

  if (t !== null && phase !== "done") {
    const pushing = phase === "push";
    const R = pushing ? 6 + (BIG - 6) * ease(p) : BIG;
    const startX = left + 20;
    const bx = pushing ? startX + (sx - startX) * ease(p) : sx;
    const bigVisible = phase !== "spread" && phase !== "merge";
    const standing = !["tip", "spread", "merge", "done"].includes(phase);
    // The snowman group rotates about its base while it wobbles and tips.
    let rot = 0;
    if (phase === "wobble") rot = Math.sin(p * Math.PI * 3) * 6;
    if (phase === "tip") rot = -95 * p * p;
    if (phase === "spread" || phase === "merge") rot = -95;

    // The small ball (head).
    let hr = 0,
      hx = 0,
      hy = 0;
    if (["roll", "lift", "settle", "face", "flyOff", "stand", "wobble", "tip"].includes(phase)) {
      const topX = sx,
        topY = g - 2 * BIG - 2 * HEAD + 5;
      if (phase === "roll") {
        hr = 3 + (HEAD - 3) * ease(p);
        hx = sx - BIG - 24 + 10 * ease(p);
        hy = g - 2 * hr;
      } else if (phase === "lift") {
        const e = ease(p),
          fromX = sx - BIG - 14,
          fromY = g - 2 * HEAD;
        hr = HEAD;
        hx = fromX + (topX - fromX) * e;
        hy = fromY + (topY - fromY) * e - Math.sin(e * Math.PI) * 40;
      } else {
        hr = HEAD;
        hx = topX;
        hy = topY;
      }
    }

    // The robot.
    let rx = sx - BIG - 34,
      ry = g - 44,
      armA = 60,
      jet = true;
    if (phase === "push") {
      rx = bx - R - 34;
      ry = g - 44 + Math.sin(p * 30) * 1.5;
    } else if (phase === "pause") {
      rx = sx - BIG - 34;
    } else if (phase === "back") {
      rx = sx - BIG - 34 - 30 * ease(p);
      armA = 60 - 40 * p;
    } else if (phase === "roll") {
      rx = sx - BIG - 64 - 10 * ease(p);
      armA = 40;
    } else if (phase === "lift") {
      rx = hx - 34;
      ry = hy - 26;
      armA = -70;
    } else if (phase === "settle") {
      rx = sx - HEAD - 40;
      ry = g - 2 * BIG - 30;
      armA = -40;
    } else if (phase === "face") {
      rx = sx + HEAD + 8;
      ry = g - 2 * BIG - 28;
      armA = 20 + Math.sin(p * 20) * 25;
    } else if (phase === "flyOff") {
      const fx = sx + HEAD + 8,
        fy = g - 2 * BIG - 28,
        e = ease(p);
      rx = fx + (left + width + 60 - fx) * e;
      ry = fy - (fy + 80) * e * e;
      armA = -30 + Math.sin(p * 18) * 40;
    } else {
      jet = false;
    }
    const robotOn = ["push", "pause", "back", "roll", "lift", "settle", "face", "flyOff"].includes(
      phase,
    );
    const hcy = hy + hr; // the head's centre
    const face = faceStep(
      phase === "face" ? p : ["flyOff", "stand", "wobble", "tip"].includes(phase) ? 1 : 0,
    );

    if (robotOn) {
      el.push(
        <div
          key="robot"
          className="snowman-bot"
          style={{
            left: rx,
            top: ry,
            rotate: phase === "flyOff" ? `${20 * p}deg` : undefined,
            ["--bot" as string]: accent,
          }}
        >
          {jet && <i className="snowman-bot__jet" />}
          <i
            className="snowman-bot__arm snowman-bot__arm--l"
            style={{ transform: `rotate(${armA}deg)` }}
          />
          <i
            className="snowman-bot__arm snowman-bot__arm--r"
            style={{ transform: `rotate(${armA * 0.8}deg)` }}
          />
          <i className="snowman-bot__body" />
          <i className="snowman-bot__visor" />
          <i className="snowman-bot__ant" />
        </div>,
      );
    }
    if (bigVisible) {
      el.push(
        <div
          key="body"
          className="snowman-group"
          style={{ left: sx, top: g, transform: `rotate(${rot}deg)` }}
        >
          <i
            className="snowman-ball"
            style={{
              width: 2 * R,
              height: 2 * R,
              left: bx - sx - R,
              top: -2 * R,
              transform: pushing ? `rotate(${bx * 3}deg)` : undefined,
            }}
          />
          {hr > 0 && (
            <i
              className="snowman-ball"
              style={{ width: 2 * hr, height: 2 * hr, left: hx - sx - hr, top: hy - g }}
            />
          )}
          {(phase === "settle" || standing || phase === "tip") && hr > 0 && (
            <>
              {face.eyeL && (
                <i className="snowman-coal" style={{ left: hx - sx - 6, top: hcy - g - 5 }} />
              )}
              {face.eyeR && (
                <i className="snowman-coal" style={{ left: hx - sx + 3, top: hcy - g - 5 }} />
              )}
              {face.nose && (
                <i className="snowman-nose" style={{ left: hx - sx, top: hcy - g - 1 }} />
              )}
              {face.smile &&
                [-6, -3, 0, 3, 6].map((dx, i) => (
                  <i
                    key={dx}
                    className="snowman-coal snowman-coal--s"
                    style={{
                      left: hx - sx + dx - 1,
                      top: hcy - g + 5 + (i === 0 || i === 4 ? -1 : i === 2 ? 1 : 0),
                    }}
                  />
                ))}
              {face.hat && (
                <i
                  className="snowman-hat"
                  style={{
                    left: hx - sx - 10,
                    top: hcy - g - hr - 14,
                    ["--band" as string]: accent,
                    transform:
                      phase === "tip"
                        ? `translate(${-60 * p}px, ${40 * p}px) rotate(${-120 * p}deg)`
                        : undefined,
                    opacity: phase === "tip" ? 1 - p : 1,
                  }}
                />
              )}
            </>
          )}
        </div>,
      );
    }
    if (phase === "spread" || phase === "merge") {
      chunks.current.forEach((c, i) => {
        const sp = phase === "spread" ? Math.min(1, Math.max(0, (p - c.delay * 0.5) / 0.5)) : 1;
        const shrink = phase === "merge" ? 1 - ease(p) : 1;
        const r = c.r * shrink;
        if (r < 0.3) return;
        el.push(
          <i
            key={`c${i}`}
            className="snowman-ball snowman-chunk"
            style={{
              width: 2 * r,
              height: 2 * r,
              left: sx + c.dx * ease(sp) - r,
              top: g - 2 * r + 2,
            }}
          />,
        );
      });
    }
  }

  if (mound > 0) {
    el.push(
      <i
        key="mound"
        className="snowman-mound"
        style={{ left: sx - 45, top: g - 6 * mound + 2, width: 90, height: 6 * mound + 4 }}
      />,
    );
  }
  return (
    <div className="snowman-layer" aria-hidden="true">
      {el}
    </div>
  );
}
