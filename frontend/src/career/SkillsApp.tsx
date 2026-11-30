// Flight School's front door: the skills web, three numbers, the suggested next
// competency, the colour key, and a side panel for whatever is clicked. Behind
// Flight School's lock.
import { useQuery } from "@tanstack/react-query";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";

import { getCareerOverview, getCareerWeb, getMode, type WebGraph } from "../api";
import { useReducedMotion } from "../ui/useReducedMotion";
import { CareerGate } from "./CareerGate";
import { CATEGORY_COLOURS, CATEGORY_SHORT, type Category } from "./web/colours";
import { monthName, recChip } from "./web/panelRows";
import { WebCanvas, type Pick } from "./web/WebCanvas";
import { WebPanel } from "./web/WebPanel";
import "./web/web.css";

export function SkillsApp() {
  return (
    <CareerGate>
      <Skills />
    </CareerGate>
  );
}

function Skills() {
  const reduceMotion = useReducedMotion();
  const mode = useQuery({ queryKey: ["mode"], queryFn: getMode, retry: false });
  // Keyed by mode, so a mode switch never shows the other mode's web.
  const web = useQuery({
    queryKey: ["career-web", mode.data],
    queryFn: getCareerWeb,
    enabled: mode.data !== undefined,
    retry: false,
  });
  const overview = useQuery({
    queryKey: ["career-overview", mode.data],
    queryFn: getCareerOverview,
    enabled: mode.data !== undefined,
    retry: false,
  });

  const [selected, setSelected] = useState<Pick | null>(null);
  const picks = useRef(0);
  const select = (id: string | null) =>
    setSelected(id === null ? null : { id, nonce: ++picks.current });

  const node = selected ? web.data?.nodes.find((n) => n.id === selected.id) : undefined;
  const panelShown = node !== undefined;
  const [expanded, setExpanded] = useState(false);

  // When each mode's web first opened: kept here, so expanding (which draws the web
  // afresh in the full window) carries on instead of building in again.
  const clocks = useRef<Map<string, { current: number | null }> | null>(null);
  const clockFor = (m: string) => {
    clocks.current ??= new Map();
    let clock = clocks.current.get(m);
    if (!clock) clocks.current.set(m, (clock = { current: null }));
    return clock;
  };

  // The view is drawn afresh on each switch, so keyboard focus goes back to the
  // toggle (not lost behind the full view, nor left on the page).
  const toggle = useRef<HTMLButtonElement>(null);
  const switched = useRef(false);
  useEffect(() => {
    if (!switched.current) return;
    toggle.current?.focus({ preventScroll: true });
  }, [expanded]);

  // Escape closes the panel first, then the full view; only then is it the app's Back.
  // Capture phase, so the app sees it handled. Only while a panel shows: a pick that
  // has left the graph mustn't swallow Escape.
  useEffect(() => {
    if (!panelShown && !expanded) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || e.repeat) return;
      e.preventDefault();
      if (panelShown) setSelected(null);
      else {
        switched.current = true;
        setExpanded(false);
      }
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [panelShown, expanded]);

  if (mode.data === undefined || web.data === undefined) {
    const failed = mode.error ?? web.error;
    return (
      <p className="sw-note web__note" role="status">
        {failed ? (failed instanceof Error ? failed.message : "Error.") : "Loading…"}
      </p>
    );
  }
  const graph = web.data;

  const view = (
    <div className={`web${expanded ? " web--full" : ""}`}>
      <WebCanvas
        key={mode.data}
        graph={graph}
        mode={mode.data}
        selected={selected}
        onSelect={select}
        reduceMotion={reduceMotion}
        clock={clockFor(mode.data)}
      />
      <button
        type="button"
        className="web__expand"
        ref={toggle}
        aria-label={expanded ? "Close full view" : "Expand the skills web"}
        title={expanded ? "Close full view (Escape)" : "Expand"}
        onClick={() => {
          switched.current = true;
          setExpanded((on) => !on);
        }}
      >
        {expanded ? "⤡" : "⤢"}
      </button>
      <Numbers graph={graph} />
      <NextBar graph={graph} onGo={select} />
      <ul className="web__legend" aria-label="Competency categories">
        {(Object.keys(CATEGORY_COLOURS).map(Number) as Category[]).map((c) => (
          <li key={c}>
            {CATEGORY_SHORT[c]}
            <i style={{ background: CATEGORY_COLOURS[c], color: CATEGORY_COLOURS[c] }} />
          </li>
        ))}
      </ul>
      {node && (
        <WebPanel
          key={node.id}
          node={node}
          graph={graph}
          overview={overview.data}
          overviewError={overview.error}
          mode={mode.data}
          onClose={() => setSelected(null)}
        />
      )}
    </div>
  );
  // The desk computer's screen traps fixed positioning, so the full view goes to the
  // page itself. It belongs to this app: leaving the app or the computer closes it.
  return expanded ? <FullView>{view}</FullView> : view;
}

function FullView({ children }: { children: ReactNode }) {
  // A modal view: the app behind it can't be reached by keyboard or pointer while open.
  useEffect(() => {
    const app = document.getElementById("root");
    if (!app) return;
    app.inert = true;
    return () => {
      app.inert = false;
    };
  }, []);
  return createPortal(
    <div className="web-full" role="dialog" aria-modal="true" aria-label="Skills web, full view">
      {children}
    </div>,
    document.body,
  );
}

function Numbers({ graph }: { graph: WebGraph }) {
  const { ready, total, grew, skills } = graph.stats;
  const latest = graph.latest_month;
  return (
    <div className="web__numbers">
      <p>
        <b>
          {ready}
          <small> / {total}</small>
        </b>
        <span>competencies ready</span>
      </p>
      <p>
        <b>
          {grew}
          {latest !== null && <em aria-hidden="true">▲</em>}
        </b>
        <span>
          {latest === null ? "skills grown" : `skills grew in the ${monthName(latest)} log`}
        </span>
      </p>
      <p>
        <b>{skills}</b>
        <span>skills</span>
      </p>
    </div>
  );
}

/** The suggested next competency, bottom left. Click to fly to it. */
function NextBar({ graph, onGo }: { graph: WebGraph; onGo: (id: string) => void }) {
  const next = graph.next;
  if (!next) return null; // every competency is ready
  return (
    <button type="button" className="web__next" onClick={() => onGo(`c${next.competency}`)}>
      <i aria-hidden="true" />
      Next: <b>{next.short}</b>
      {next.rec && <span>· {recChip(next.rec)}</span>}
    </button>
  );
}
