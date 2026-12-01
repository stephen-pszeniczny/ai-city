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
import { CATEGORY_COLOURS, CATEGORY_SHORT, type Category } from "../web/colours";
import { monthName } from "../web/panelRows";
import {
  afterExampleChange,
  dotLabel,
  dotState,
  examplesFor,
  fillLevel,
  headerChips,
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
  // The open sheet remembers the mode it was opened in. It lives here, outside the
  // list that's drawn afresh for each mode, so a mode change can't drop typed text.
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
          <p className="comps__note" role="status">
            {failed ? failed.message : "Loading…"}
          </p>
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
  const [first, ...chips] = headerChips(view);
  const shown = selected ? examplesFor(view, selected) : [];

  return (
    <>
      <header className="comps__top">
        <h2>{first}</h2>
        {chips.map((chip) => (
          <span key={chip} className="comps__chip">
            {chip}
          </span>
        ))}
      </header>
      <div
        className="comps__coverage"
        role="progressbar"
        aria-label="Competencies ready"
        aria-valuemin={0}
        aria-valuemax={view.total}
        aria-valuenow={view.ready}
      >
        <i style={{ width: `${view.total ? (view.ready / view.total) * 100 : 0}%` }} />
      </div>
      <ul className="comps__rows">
        {view.categories.map(({ category, competencies }) => {
          const rowOn = selected !== null && "category" in selected;
          const on = rowOn && selected.category === category;
          return (
            <li
              key={category}
              className={`comps__row${on ? " is-on" : ""}`}
              style={categoryColour(category)}
            >
              <button
                type="button"
                className="comps__name"
                aria-pressed={on}
                onClick={() => setSelected({ category })}
              >
                {CATEGORY_SHORT[category as Category]}
              </button>
              <span className="comps__dots">
                {competencies.map((c) => {
                  const picked =
                    selected !== null && "competency" in selected && selected.competency === c.id;
                  return (
                    <button
                      key={c.id}
                      type="button"
                      className={`comps__dot is-${dotState(c)}${picked ? " is-on" : ""}`}
                      aria-label={dotLabel(c)}
                      aria-pressed={picked}
                      onClick={() => setSelected({ competency: c.id })}
                    >
                      <span className="comps__tip" aria-hidden="true">
                        {c.short}
                      </span>
                    </button>
                  );
                })}
              </span>
            </li>
          );
        })}
      </ul>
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
    </>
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
