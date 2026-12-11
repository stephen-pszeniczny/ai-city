// The kit's motion pieces: count-through numbers, still blur crossfades, masked rows with a
// rubber-band edge, and the Undo toast. All of them respect Reduce Motion.
import { motion } from "motion/react";
import { createPortal } from "react-dom";
import { useEffect, useRef, useState, type ReactNode } from "react";

import { LOOK } from "../belt/look";
import { countFrame, rubberBand } from "./kitMath";
import { useReducedMotion } from "./useReducedMotion";

/** A number that counts through to its new value (from the number on screen, even mid-count). */
export function CountNumber({
  value,
  format = (n) => String(n),
}: {
  value: number;
  format?: (n: number) => string;
}) {
  const reduce = useReducedMotion();
  const [shown, setShown] = useState(value);
  const shownRef = useRef(value);
  useEffect(() => {
    if (reduce || shownRef.current === value) {
      shownRef.current = value;
      setShown(value);
      return;
    }
    const from = shownRef.current;
    const start = performance.now();
    let raf = 0;
    const step = (now: number) => {
      const next = countFrame(from, value, (now - start) / 1000 / LOOK.screens.countSeconds);
      shownRef.current = next;
      setShown(next);
      if (next !== value) raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [value, reduce]);
  return <span className="num">{format(shown)}</span>;
}

/** Two things stacked in one spot; `show` fades one out and the other in with a blur. Nothing moves. */
export function BlurSwap({ show, a, b }: { show: boolean; a: ReactNode; b: ReactNode }) {
  const style = { transitionDuration: `${LOOK.screens.crossfadeSeconds}s` };
  return (
    <span className="kit-swap">
      <span className={`kit-swap__item${show ? "" : " is-out"}`} style={style}>
        {a}
      </span>
      <span className={`kit-swap__item${show ? " is-out" : ""}`} style={style}>
        {b}
      </span>
    </span>
  );
}

/** A sideways row with soft masked edges; pulling past the end stretches it a little and it springs back. */
export function MaskedRow({ children }: { children: ReactNode }) {
  const reduce = useReducedMotion();
  const ref = useRef<HTMLDivElement>(null);
  const [pull, setPull] = useState(0);
  const timer = useRef(0);
  function onWheel(e: React.WheelEvent) {
    const el = ref.current;
    if (!el || reduce || Math.abs(e.deltaX) < Math.abs(e.deltaY)) return;
    const atStart = el.scrollLeft <= 0 && e.deltaX < 0;
    const atEnd = el.scrollLeft + el.clientWidth >= el.scrollWidth - 1 && e.deltaX > 0;
    if (!atStart && !atEnd) return;
    setPull(
      (p) =>
        Math.sign(e.deltaX) * Math.abs(rubberBand(Math.abs(p) / 0.1 + Math.abs(e.deltaX))) * -1,
    );
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => setPull(0), 140);
  }
  useEffect(() => () => window.clearTimeout(timer.current), []);
  return (
    <div className="kit-masked" ref={ref} onWheel={onWheel}>
      <div className="kit-masked__inner" style={{ transform: `translateX(${pull}px)` }}>
        {children}
      </div>
    </div>
  );
}

/** "Sent. Undo": a toast of about 5 seconds with a big Undo target. */
export function useUndoToast(): {
  show: (message: string, onUndo: () => void) => void;
  node: ReactNode;
} {
  const [toast, setToast] = useState<{ message: string; onUndo: () => void } | null>(null);
  const timer = useRef(0);
  useEffect(() => () => window.clearTimeout(timer.current), []);
  const show = (message: string, onUndo: () => void) => {
    window.clearTimeout(timer.current);
    setToast({ message, onUndo });
    timer.current = window.setTimeout(() => setToast(null), 5000);
  };
  // Rendered on the page itself, so a frosted-glass parent cannot pin it to the wrong box.
  const node = toast ? createPortal(
    <div className="kit-toast" role="status">
      <span>{toast.message}</span>
      <button
        type="button"
        className="kit-toast__undo"
        onClick={() => {
          toast.onUndo();
          setToast(null);
        }}
      >
        Undo
      </button>
    </div>,
    document.body,
  ) : null;
  return { show, node };
}

/** A card that grows in place (the same element expands, nothing opens on top of it). */
export function ExpandCard({ summary, detail }: { summary: ReactNode; detail: ReactNode }) {
  const [open, setOpen] = useState(false);
  const reduce = useReducedMotion();
  return (
    <motion.div
      layout={!reduce}
      transition={{ duration: 0.35, ease: [0.2, 0.8, 0.2, 1] }}
      className="kit-glass kit-expand"
      style={{ borderRadius: 20 }}
    >
      <button
        type="button"
        className="kit-expand__head"
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
      >
        {summary}
      </button>
      {open && <div className="kit-expand__body">{detail}</div>}
    </motion.div>
  );
}
