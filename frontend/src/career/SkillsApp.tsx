// Flight School's front door: the skills web, three numbers, the suggested next
// competency, the colour key, and a side panel for whatever is clicked. Behind
// Flight School's lock.
import { useQuery } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";

import { getCareerOverview, getCareerWeb, getMode, type WebGraph } from "../api";
import { useReducedMotion } from "../ui/useReducedMotion";
import { CareerGate } from "./CareerGate";
import { CATEGORY_COLOURS, CATEGORY_SHORT, type Category } from "./web/colours";
import { competencyName, monthName, recChip } from "./web/panelRows";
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

  // Escape closes the panel first. Capture phase, so the app's Back sees it handled.
  // Only while a panel shows: a pick that has left the graph mustn't swallow Escape.
  useEffect(() => {
    if (!panelShown) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || e.repeat) return;
      e.preventDefault();
      setSelected(null);
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [panelShown]);

  if (mode.data === undefined || web.data === undefined) {
    const failed = mode.error ?? web.error;
    return (
      <p className="sw-note web__note" role="status">
        {failed ? (failed instanceof Error ? failed.message : "Error.") : "Loading…"}
      </p>
    );
  }
  const graph = web.data;

  return (
    <div className="web">
      <WebCanvas
        key={mode.data}
        graph={graph}
        mode={mode.data}
        selected={selected}
        onSelect={select}
        reduceMotion={reduceMotion}
      />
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
      Next: <b>{competencyName(next.competency)}</b>
      {next.rec && <span>· {recChip(next.rec)}</span>}
    </button>
  );
}
