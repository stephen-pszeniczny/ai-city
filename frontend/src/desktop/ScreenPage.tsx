// The full-screen computer page: aurora glass, a push rail, and the open app. It fades in
// over the dive (see opening.ts) and nothing of the belt shows through once it is opaque.
import { useQuery } from "@tanstack/react-query";
import { useEffect, useRef, useState, type CSSProperties } from "react";

import { getMode, listTasks, type BuildingId } from "../api";
import { overdueCount } from "../belt/badges";
import { LOOK } from "../belt/look";
import { useSampleReminder } from "../todo/useMode";
import { useReducedMotion } from "../ui/useReducedMotion";
import { appsFor, type App } from "./apps";
import { AppView, isFullBleed } from "./AppView";
import { OpenAppContext } from "./DesktopContext";
import type { OpeningFrame } from "./opening";
import { appExists, mayLeaveApp } from "./openApp";
import { pageTheme } from "./pageTheme";
import { Rail } from "./Rail";
import { appForKey } from "./railKeys";
import "./desktop.css";
import "./appsOnKit.css";
import "../ui/kitPage.css";
import "./screenPage.css";

const dateLabel = () =>
  new Date().toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric" });

export function ScreenPage({
  id,
  name,
  frame,
  onBack,
}: {
  id: BuildingId;
  name: string;
  frame: OpeningFrame;
  onBack: () => void;
}) {
  const apps = appsFor(id);
  const firstReady = apps.find((a) => a.ready)?.id ?? null;
  const [openApp, setOpenApp] = useState<string>(firstReady ?? "construction");
  const [note, setNote] = useState<string | null>(null);
  const [railOpen, setRailOpen] = useState(false);
  const sample = useSampleReminder();
  const mode = useQuery({ queryKey: ["mode"], queryFn: getMode, retry: false }).data;
  const reduceMotion = useReducedMotion();
  const theme = pageTheme(id);
  const paneRef = useRef<HTMLDivElement>(null);
  const tasks = useQuery({
    queryKey: ["tasks", "open"],
    queryFn: () => listTasks("open"),
    enabled: id === "planner",
  });
  const badges = id === "planner" && tasks.data ? { todo: overdueCount(tasks.data) } : {};

  // Keyboard and screen-reader focus moves into the open app.
  useEffect(() => {
    paneRef.current?.focus({ preventScroll: true });
  }, [openApp]);

  /** Every way of switching apps: unsaved changes are asked about first. */
  function switchTo(appId: string) {
    if (mayLeaveApp(openApp, appId)) setOpenApp(appId);
  }

  function launch(app: App) {
    if (!app.ready && app.id !== "construction") {
      setNote(`${app.name} arrives in a later phase.`);
      window.setTimeout(() => setNote(null), 2500);
      return;
    }
    switchTo(app.id);
  }

  // Number keys 1 to 9 switch apps, except while typing in a field. Escape stays with App.tsx.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement | null;
      const inTextField =
        !!el && (el.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(el.tagName));
      const target = appForKey(
        { key: e.key, metaKey: e.metaKey, ctrlKey: e.ctrlKey, altKey: e.altKey, inTextField },
        apps,
      );
      if (target) switchTo(target);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  const openById = (appId: string) => {
    if (appExists(apps, appId)) switchTo(appId);
  };
  const title = apps.find((a) => a.id === openApp)?.name ?? "Under construction";

  return (
    <section
      className="page kit"
      aria-label={`${name} computer`}
      style={
        {
          "--page-accent": theme.accent,
          "--desk-accent": theme.accent,
          "--page-bar": theme.bar === "gold" ? "var(--bar-gold)" : "var(--bar-blue)",
          backgroundImage: theme.aurora,
          opacity: frame.page,
          paddingTop: LOOK.screens.pageTop,
        } as CSSProperties
      }
    >
      <div className="page__glow" aria-hidden="true" style={{ opacity: frame.glow }} />
      <Rail
        name={name}
        mark={id === "finance" ? "vault" : "station"}
        apps={apps}
        openApp={openApp}
        onPick={launch}
        onBack={onBack}
        badges={badges}
        sample={sample}
        dateLabel={dateLabel()}
        open={railOpen}
        onOpenChange={setRailOpen}
      />
      <OpenAppContext.Provider value={openById}>
        {/* Rebuilt on a mode change too: nothing typed, uploaded or kept on screen in one
            mode stays in the other. */}
        <div
          key={`${openApp}-${mode}`}
          className={`window__pane page__main window__pane--${reduceMotion ? "instant" : "slide"}${
            isFullBleed(id, openApp) ? " window__pane--full" : ""
          }`}
          role="region"
          aria-label={title}
          ref={paneRef}
          tabIndex={-1}
        >
          <AppView id={id} name={name} openApp={openApp} />
        </div>
      </OpenAppContext.Provider>
      {note && (
        <p className="desktop__note" role="status">
          {note}
        </p>
      )}
    </section>
  );
}
