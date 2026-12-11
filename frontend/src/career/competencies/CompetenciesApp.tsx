// Flight School's Competencies: the 34 as dots in seven rows. A row or a dot shows its
// examples as cards, with limit bars and no text; the text is only in the editor sheet.
// Behind Flight School's lock.
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState, type CSSProperties } from "react";

import {
  getCompetencies,
  getMode,
  setExampleStatus,
  type CompetencyView,
  type ExampleStatus,
  type Mode,
} from "../../api";
import { CareerGate } from "../CareerGate";
import { percent, segments, sinceText, sparkHeights } from "../flightKit";
import { CapsuleBar, Chip, GlassPanel, Skeleton } from "../../ui/Kit";
import { CountNumber } from "../../ui/KitMotion";
import "../flightPage.css";
import { CATEGORY_COLOURS, CATEGORY_SHORT, type Category } from "../web/colours";
import { monthName } from "../web/panelRows";
import {
  afterExampleChange,
  dotLabel,
  dotState,
  examplesFor,
  fillLevel,
  PART_NAMES,
  PARTS,
  withExampleStatus,
  type Selection,
  type ShownExample,
} from "./competencyView";
import { ExampleSheet } from "./ExampleSheet";
import "./competencies.css";

export function CompetenciesApp() {
  return (
    <CareerGate>
      <Competencies />
    </CareerGate>
  );
}

const categoryColour = (category: number) =>
  ({ "--c": CATEGORY_COLOURS[category as Category] }) as CSSProperties;

function Competencies() {
  const mode = useQuery({ queryKey: ["mode"], queryFn: getMode, retry: false });
  const list = useQuery({
    queryKey: ["career-competencies", mode.data],
    queryFn: getCompetencies,
    enabled: mode.data !== undefined,
    retry: false,
  });
  // The open sheet remembers the mode it was opened in, and its save says so.
  const [sheet, setSheet] = useState<{ id: number; mode: Mode } | null>(null);

  // Keyboard focus goes back to the button that opened the sheet, once the list
  // behind it can take focus again.
  const opener = useRef<HTMLElement | null>(null);
  useEffect(() => {
    if (sheet) return;
    opener.current?.focus({ preventScroll: true });
    opener.current = null;
  }, [sheet]);

  const failed = mode.error ?? list.error;
  return (
    <div className="comps">
      <div className="comps__main" inert={sheet !== null}>
        {mode.data === undefined || list.data === undefined ? (
          failed ? (
            <p className="comps__chip is-warn" role="alert">
              {failed.message}
            </p>
          ) : (
            <Skeleton lines={6} />
          )
        ) : (
          <List
            key={mode.data}
            view={list.data}
            mode={mode.data}
            onOpen={(id, button) => {
              opener.current = button;
              setSheet({ id, mode: mode.data });
            }}
          />
        )}
      </div>
      {sheet && (
        <ExampleSheet
          key={`${sheet.mode}-${sheet.id}`}
          id={sheet.id}
          mode={sheet.mode}
          currentMode={mode.data}
          onClose={() => setSheet(null)}
        />
      )}
    </div>
  );
}

type OnOpen = (id: number, button: HTMLElement) => void;

function List({ view, mode, onOpen }: { view: CompetencyView; mode: Mode; onOpen: OnOpen }) {
  const [selected, setSelected] = useState<Selection | null>(null);
  const shown = selected ? examplesFor(view, selected) : [];

  return (
    <div className="sw fs-page cx">
      <GlassPanel className="fs-hero">
        <h1 className="kit-hero__title">Competencies</h1>
        <div className="fs-hero__mid">
          <span className="fs-sub">
            <b className="fs-big num">
              <CountNumber value={view.ready} /> of {view.total}
            </b>{" "}
            ready
          </span>
          <CapsuleBar value={view.total ? view.ready / view.total : 0} label="Competencies ready" />
        </div>
        <div className="cx__legend">
          <Chip tone="good">✓ ready</Chip>
          <Chip tone={view.drafts > 0 ? "warn" : "default"}>
            ✎ {view.drafts} {view.drafts === 1 ? "draft" : "drafts"}
          </Chip>
          <Chip>○ not started</Chip>
        </div>
      </GlassPanel>
      {view.categories.map(({ category, name, history, competencies }) => {
        const ready = competencies.filter((c) => c.status === "ready").length;
        const drafts = competencies.filter((c) => c.status === "draft").length;
        const since = sinceText(history, view.history_months);
        const on = selected !== null && "category" in selected && selected.category === category;
        return (
          <GlassPanel key={category} className="cx__cat">
            <div className="cx__head" style={categoryColour(category)}>
              <span className="cx__dot" />
              <button
                type="button"
                className="cx__name"
                aria-pressed={on}
                onClick={() => setSelected({ category })}
              >
                {CATEGORY_SHORT[category as Category] ?? name}
              </button>
              <span className="fs-seg" role="img" aria-label={`${ready} of ${competencies.length} ready`}>
                {segments(competencies.length, ready, drafts).map((state, i) => (
                  <i key={i} className={`is-${state}`} />
                ))}
              </span>
              <span className="cx__prog">
                <Chip tone={since.good ? "good" : "default"}>{since.text}</Chip>
                <span className="fs-spark" role="img" aria-label="Last six months">
                  {sparkHeights(history, competencies.length).map((h, i) => (
                    <i key={i} style={{ height: h }} />
                  ))}
                </span>
                <span className="cx__pc num">{percent(ready, competencies.length)}%</span>
                <span className="cx__ct num">
                  {ready} of {competencies.length}
                </span>
              </span>
            </div>
            <div className="cx__tiles" style={categoryColour(category)}>
              {competencies.map((c, i) => {
                const picked =
                  selected !== null && "competency" in selected && selected.competency === c.id;
                return (
                  <button
                    key={c.id}
                    type="button"
                    className={`cx__tile is-${dotState(c)}${picked ? " is-on" : ""}`}
                    aria-label={dotLabel(c)}
                    aria-pressed={picked}
                    onClick={() => setSelected({ competency: c.id })}
                  >
                    <i aria-hidden="true">
                      {c.status === "ready" ? "✓" : c.status === "draft" ? "✎" : i + 1}
                    </i>
                    {c.short}
                  </button>
                );
              })}
            </div>
          </GlassPanel>
        );
      })}
      {selected &&
        (shown.length === 0 ? (
          <p className="comps__empty" role="status">
            <span className="comps__chip">No example yet</span>
          </p>
        ) : (
          <ul className="comps__cards" aria-label="Examples">
            {shown.map((item) => (
              <ExampleCard
                key={item.example.id}
                item={item}
                limits={view.limits}
                mode={mode}
                onOpen={onOpen}
              />
            ))}
          </ul>
        ))}
    </div>
  );
}

function ExampleCard({
  item,
  limits,
  mode,
  onOpen,
}: {
  item: ShownExample;
  limits: CompetencyView["limits"];
  mode: Mode;
  onOpen: OnOpen;
}) {
  const client = useQueryClient();
  const { example } = item;
  const refetch = () => {
    for (const queryKey of afterExampleChange(mode)) {
      void client.invalidateQueries({ queryKey });
    }
  };
  // Set at the click itself: "pending" reaches the screen a moment later.
  const sending = useRef(false);
  const mark = useMutation({
    // The engine is on this Mac: a browser that thinks it's offline mustn't hold this.
    networkMode: "always",
    mutationFn: (status: ExampleStatus) => setExampleStatus(example.id, status, mode),
    onSuccess: async ({ status }) => {
      const key = ["career-competencies", mode];
      // A fetch already under way would bring back the old status.
      await client.cancelQueries({ queryKey: key });
      client.setQueryData<CompetencyView>(
        key,
        (view) => view && withExampleStatus(view, example.id, status),
      );
      refetch();
    },
    onError: refetch, // the list may be out of date
    onSettled: () => {
      sending.current = false;
    },
  });
  const ready = example.status === "ready";

  return (
    <li className="comps__card" style={categoryColour(item.category)}>
      <p className="comps__title">
        <b>
          {item.competency} {item.short}
        </b>
        <span className={`comps__chip${ready ? " is-good" : ""}`}>{ready ? "Ready" : "Draft"}</span>
        <span className="comps__muted">
          {example.month ? `from ${monthName(example.month)}` : "no month"}
        </span>
      </p>
      {PARTS.map((part) => {
        const length = example.lengths[part];
        const { fraction, tone } = fillLevel(length, limits[part]);
        return (
          <p key={part} className="comps__limit">
            <span>{PART_NAMES[part]}</span>
            <span className={`comps__bar is-${tone}`} aria-hidden="true">
              <i style={{ width: `${fraction * 100}%` }} />
            </span>
            <em className={`comps__count is-${tone}`}>
              {length}/{limits[part]}
            </em>
          </p>
        );
      })}
      <div className="comps__acts">
        <button
          type="button"
          className="comps__btn"
          onClick={(e) => onOpen(example.id, e.currentTarget)}
        >
          Open to edit
        </button>
        <button
          type="button"
          className={`comps__btn${ready ? "" : " is-good"}`}
          aria-disabled={mark.isPending}
          onClick={() => {
            if (sending.current) return;
            sending.current = true;
            mark.mutate(ready ? "draft" : "ready");
          }}
        >
          {ready ? "Back to draft" : "Mark ready"}
        </button>
      </div>
      {mark.isError && (
        <span className="comps__chip is-warn" role="alert">
          {mark.error.message}
        </span>
      )}
    </li>
  );
}
