// The skills web: a 3D canvas (WebScene) with the orbs' names laid over it. The web is
// rebuilt only when its shape changes, so a data refresh (say after Send to to-dos)
// never replays the build-in or moves the camera.
import { Canvas } from "@react-three/fiber";
import { useCallback, useEffect, useMemo, useRef, useState, type RefObject } from "react";

import type { WebGraph } from "../../api.ts";
import { buildScene, type SceneNode } from "./graph.ts";
import { layout, seedFrom } from "./layout.ts";
import { seenKey, swellDue } from "./seen.ts";
import { WebScene, type LabelRefs, type Pick } from "./WebScene.tsx";
import { competencyHover, evidenceKind, monthName } from "./panelRows.ts";

export type { Pick };

type Mode = "personal" | "sample";

interface Props {
  graph: WebGraph;
  mode: Mode;
  selected: Pick | null;
  onSelect: (id: string | null) => void;
  reduceMotion: boolean;
  /** When the web first opened. Kept by the app, so expanding doesn't replay the build-in. */
  clock: RefObject<number | null>;
}

/** Everything that changes what is drawn. Recommendations only change the side panel. */
const shapeOf = (g: WebGraph) =>
  JSON.stringify([
    g.latest_month,
    g.nodes.map((n) => (n.kind === "skill" ? { ...n, top_rec: null } : n)),
    g.links,
  ]);

function readSeen(mode: Mode): string | null {
  try {
    return window.localStorage.getItem(seenKey(mode));
  } catch {
    return null; // storage blocked: the swell just plays again
  }
}

export function WebCanvas({ graph, mode, selected, onSelect, reduceMotion, clock }: Props) {
  const shape = shapeOf(graph);
  const built = useMemo(() => {
    const scene = buildScene(graph);
    return { scene, home: layout(scene, seedFrom(graph)) };
    // `shape` covers every field of `graph` that is drawn.
  }, [shape]);
  const { scene, home } = built;

  // Decided once, when the web opens: has this log month's swell been seen yet?
  const [swellMonth] = useState(() =>
    swellDue(graph.latest_month, readSeen(mode)) ? graph.latest_month : null,
  );
  const onSwellStart = useCallback(() => {
    if (swellMonth === null) return;
    try {
      window.localStorage.setItem(seenKey(mode), swellMonth);
    } catch {
      /* storage blocked: nothing to remember it in */
    }
  }, [mode, swellMonth]);

  const labels = useRef<LabelRefs>({ fixed: new Map(), hover: null, hoverText: () => "" });
  useEffect(() => {
    labels.current.hoverText = (i) => hoverText(scene.nodes, i);
  }, [scene]);

  return (
    <div className="web__stage">
      <Canvas
        dpr={[1, 2]}
        gl={{ antialias: true, alpha: false, powerPreference: "high-performance" }}
        camera={{ fov: 42, near: 1, far: 5000 }}
        onCreated={({ gl }) => {
          gl.toneMappingExposure = 1.05;
        }}
      >
        <WebScene
          scene={scene}
          home={home}
          labels={labels}
          clock={clock}
          swellDueNow={swellMonth !== null}
          onSwellStart={onSwellStart}
          selected={selected}
          onSelect={onSelect}
          reduceMotion={reduceMotion}
        />
      </Canvas>
      <div className="web__labels" aria-hidden="true">
        {scene.nodes.map((n, i) =>
          n.label === null ? null : (
            <div
              key={n.id}
              className={`web__label${n.kind === "hub" || n.kind === "overview" ? " is-hub" : ""}`}
              ref={(el) => {
                if (el) labels.current.fixed.set(i, el);
                else labels.current.fixed.delete(i);
              }}
            >
              {n.label}
            </div>
          ),
        )}
        <div
          className="web__label is-hover"
          ref={(el) => {
            labels.current.hover = el;
          }}
        />
      </div>
    </div>
  );
}

/** The name of an orb with no label of its own: a competency or a point of evidence. */
function hoverText(nodes: SceneNode[], i: number): string {
  const src = nodes[i]?.src;
  if (!src) return "";
  if (src.kind === "competency") return competencyHover(src);
  if (src.kind === "evidence") {
    const kind = evidenceKind(src.evidence);
    return src.month === null ? kind : `${kind} · ${monthName(src.month)}`;
  }
  return "";
}
