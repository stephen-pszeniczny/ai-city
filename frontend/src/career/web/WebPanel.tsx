// The glass side panel for the clicked orb: short rows, a level bar for a skill, the
// experience ring in the Overview, and Send to to-dos where there is a recommendation.
import { useMutation, useQueryClient } from "@tanstack/react-query";

import {
  ApiError,
  sendRecommendation,
  type CareerOverview,
  type Mode,
  type WebGraph,
  type WebNode,
} from "../../api";
import { CATEGORY_COLOURS, CATEGORY_SHORT, type Category } from "./colours";
import {
  competencyRows,
  evidenceKind,
  evidenceRows,
  grewNote,
  hubRows,
  isAlreadySent,
  overviewRows,
  recToSend,
  refreshAfterSendError,
  ringFraction,
  skillRows,
  type Row,
} from "./panelRows";

interface Props {
  node: WebNode;
  graph: WebGraph;
  overview: CareerOverview | undefined;
  overviewError: Error | null;
  mode: Mode;
  onClose: () => void;
}

export function WebPanel({ node, graph, overview, overviewError, mode, onClose }: Props) {
  return (
    <aside className="web__panel" aria-label="Details">
      <button type="button" className="web__close" onClick={onClose} aria-label="Close details">
        ×
      </button>
      <Body node={node} graph={graph} overview={overview} overviewError={overviewError} />
      <Send node={node} graph={graph} mode={mode} />
    </aside>
  );
}

function Body({
  node,
  graph,
  overview,
  overviewError,
}: Pick<Props, "node" | "graph" | "overview" | "overviewError">) {
  switch (node.kind) {
    case "overview":
      return (
        <>
          <Heading title="Overview" sub="Flight School · all months" />
          {overview ? (
            <>
              <Ring experience={overview.experience} />
              <Rows rows={overviewRows(overview, new Date())} />
            </>
          ) : (
            <p className="web__panel-note" role="status">
              {overviewError ? overviewError.message : "Loading…"}
            </p>
          )}
        </>
      );
    case "hub":
      return (
        <>
          <Heading title={CATEGORY_SHORT[node.category as Category]} sub="Competency category" />
          <Rows rows={hubRows(node, graph)} />
        </>
      );
    case "skill": {
      const note = grewNote(node, graph.latest_month);
      const colour = CATEGORY_COLOURS[node.category as Category];
      return (
        <>
          <Heading title={node.name} sub={CATEGORY_SHORT[node.category as Category]} />
          <p className="web__level">
            Level {node.level} of 5{note && <em> · {note}</em>}
          </p>
          <div className="web__bar" style={{ color: colour }} aria-hidden="true">
            {[1, 2, 3, 4, 5].map((k) => (
              <i key={k} className={k <= node.level ? "is-on" : ""} />
            ))}
          </div>
          <Rows rows={skillRows(node)} />
        </>
      );
    }
    case "competency":
      return (
        <>
          <Heading
            title={node.short}
            sub={`Competency ${node.id.slice(1)} · ${CATEGORY_SHORT[node.category as Category]}`}
          />
          <Rows rows={competencyRows(node, graph)} />
          <p className="web__official">{node.name}</p>
        </>
      );
    case "evidence":
      return (
        <>
          <Heading title={evidenceKind(node.evidence)} sub="Evidence" />
          <Rows rows={evidenceRows(node, graph)} />
        </>
      );
  }
}

const Heading = ({ title, sub }: { title: string; sub: string }) => (
  <header>
    <h3>{title}</h3>
    <p>{sub}</p>
  </header>
);

const Rows = ({ rows }: { rows: Row[] }) => (
  <dl>
    {rows.map((row) => (
      <div key={row.label}>
        <dt>{row.label}</dt>
        <dd>{row.value}</dd>
      </div>
    ))}
  </dl>
);

const RADIUS = 34;
const AROUND = 2 * Math.PI * RADIUS;

/** Months of experience toward the target: the owner's own estimate. */
function Ring({ experience }: { experience: CareerOverview["experience"] }) {
  const fraction = ringFraction(experience);
  if (fraction === null) return <p className="web__chip">No start date</p>;
  return (
    <div className="web__ring">
      <svg viewBox="0 0 80 80" width="72" height="72" aria-hidden="true">
        <circle cx="40" cy="40" r={RADIUS} className="web__ring-track" />
        <circle
          cx="40"
          cy="40"
          r={RADIUS}
          className="web__ring-fill"
          strokeDasharray={`${AROUND * fraction} ${AROUND}`}
          transform="rotate(-90 40 40)"
        />
      </svg>
      <div>
        <b>
          {experience.months} of {experience.target} months
        </b>
        <span className="web__chip">Your own estimate</span>
      </div>
    </div>
  );
}

/** Send to to-dos, once. The panel is rebuilt per node, so the result stays with it. */
function Send({ node, graph, mode }: Pick<Props, "node" | "graph" | "mode">) {
  const client = useQueryClient();
  const refresh = () => {
    void client.invalidateQueries({ queryKey: ["career-web", mode] });
    void client.invalidateQueries({ queryKey: ["tasks", "open"] });
  };
  const send = useMutation({
    // The engine is on this Mac: never held to send later.
    networkMode: "always",
    mutationFn: (id: number) => sendRecommendation(id, mode),
    onSuccess: refresh,
    onError: (err) => {
      if (err instanceof ApiError && refreshAfterSendError(err.status, err.message)) refresh();
    },
  });
  const already =
    send.error instanceof ApiError && isAlreadySent(send.error.status, send.error.message);
  if (send.isSuccess || already) {
    return (
      <button type="button" className="web__send" disabled>
        {already ? "Already in to-dos" : "In to-dos"}
      </button>
    );
  }
  const rec = recToSend(node, graph);
  if (!rec) return null;
  return (
    <>
      <p className="web__rec">{rec.title}</p>
      <button
        type="button"
        className="web__send"
        disabled={send.isPending}
        onClick={() => send.mutate(rec.id)}
      >
        Send to to-dos
      </button>
      {send.isError && (
        <p className="web__error" role="alert">
          {send.error.message}
        </p>
      )}
    </>
  );
}
