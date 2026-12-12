// The full-screen computer page: aurora glass, a push rail, and the open app. It fades in
// over the dive (see opening.ts) and nothing of the belt shows through once it is opaque.
import { useQuery } from "@tanstack/react-query";
import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties } from "react";

import { getMode, listTasks, type BuildingId } from "../api";
import { overdueCount } from "../belt/badges";
import { LOOK } from "../belt/look";
import { useSampleReminder } from "../todo/useMode";
import { useReducedMotion } from "../ui/useReducedMotion";
import { appsFor, type App } from "./apps";
import { AppView, isFullBleed } from "./AppView";
import { OpenAppContext } from "./DesktopContext";
import type { FrameSource } from "./useScreenPresence";
import { appExists, mayLeaveApp } from "./openApp";
import { pageTheme } from "./pageTheme";
import { Rail } from "./Rail";
import { Flakes } from "./snow/Flakes";
import { SnowLayer } from "./snow/SnowLayer";
import { nextSnowMode, parseSnowMode, snowActive, type SnowMode } from "./snowSeason";
import { appForKey } from "./railKeys";
import { DeskViewButton } from "./DeskViewButton";
import "./desktop.css";
import "./appsOnKit.css";
import "../ui/kitPage.css";
import "./screenPage.css";

const dateLabel = () =>
  new Date().toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric" });

export function ScreenPage({
  id,
  name,
  source,
  interactive,
  onBack,
}: {
  id: BuildingId;
  name: string;
  /** The opening animation's frames, applied straight to the elements (no re-render). */
  source: FrameSource;
  /** Clicks and keys count only while the page is fully open. */
  interactive: boolean;
  onBack: () => void;
}) {
  const sectionRef = useRef<HTMLElement>(null);
  const glowRef = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const paint = (f: { glow: number; page: number }) => {
      if (sectionRef.current) sectionRef.current.style.opacity = String(f.page);
      if (glowRef.current) glowRef.current.style.opacity = String(f.glow);
    };
    paint(source.get());
    return source.subscribe(paint);
  }, [source]);

  const apps = appsFor(id);
  const firstReady = apps.find((a) => a.ready)?.id ?? null;
  const [openApp, setOpenApp] = useState<string>(firstReady ?? "construction");
  const [note, setNote] = useState<string | null>(null);
  const [railOpen, setRailOpen] = useState(false);
  const [snowMode, setSnowMode] = useState<SnowMode>(() => {
    try {
      return parseSnowMode(localStorage.getItem("aicity.snow"));
    } catch {
      return "auto";
    }
  });
  const snow = snowActive(snowMode, new Date());
  const cycleSnow = () => {
    const next = nextSnowMode(snowMode);
    setSnowMode(next);
    try {
      localStorage.setItem("aicity.snow", next);
    } catch {
      // Not saved; it still works for this visit.
    }
  };
  const reduceFlakes = useReducedMotion();
  const fullBleed = isFullBleed(id, openApp);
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
    if (interactive) paneRef.current?.focus({ preventScroll: true });
  }, [openApp, interactive]);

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
    if (!interactive) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.repeat || e.defaultPrevented) return;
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
      ref={sectionRef}
      className="page kit"
      inert={!interactive}
      aria-label={`${name} computer`}
      style={
        {
          "--page-accent": theme.accent,
          "--desk-accent": theme.accent,
          "--page-bar": theme.bar === "gold" ? "var(--bar-gold)" : "var(--bar-blue)",
          backgroundImage: theme.aurora,
          paddingTop: LOOK.screens.pageTop,
        } as CSSProperties
      }
    >
      <div className="page__glow" aria-hidden="true" ref={glowRef} />
      <Rail
        name={name}
        mark={id === "finance" ? "vault" : "station"}
        apps={apps}
        openApp={openApp}
        onPick={launch}
        badges={badges}
        sample={sample}
        dateLabel={dateLabel()}
        open={railOpen}
        onOpenChange={setRailOpen}
        snow={snow}
        snowMode={snowMode}
        onSnowMode={cycleSnow}
      />
      <DeskViewButton open={railOpen} onBack={onBack} />
      <OpenAppContext.Provider value={openById}>
        {/* Rebuilt on a mode change too: nothing typed, uploaded or kept on screen in one
            mode stays in the other. */}
        <div
          key={`${openApp}-${mode}`}
          className={`window__pane page__main window__pane--${reduceMotion ? "instant" : "slide"}${
            isFullBleed(id, openApp) ? " window__pane--full" : ""
          }`}
          data-snow={snow && !fullBleed ? LOOK.snow.maxHeights.main : undefined}
          data-tree={snow && !fullBleed ? "1" : undefined}
          role="region"
          aria-label={title}
          ref={paneRef}
          tabIndex={-1}
        >
          <AppView id={id} name={name} openApp={openApp} />
        </div>
      </OpenAppContext.Provider>
      {snow && (
        <SnowLayer
          rootRef={sectionRef}
          followKey={`${railOpen}-${openApp}`}
          accent={theme.accent}
        />
      )}
      {snow && !reduceFlakes && <Flakes />}
      {note && (
        <p className="desktop__note" role="status">
          {note}
        </p>
      )}
    </section>
  );
}
