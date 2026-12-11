// The design kit: the few building blocks every desk-computer app is made from, so
// all screens share one look (blue, grey and black glass) and one spacing scale.
// Styles live in kit.css; wrap a screen in <div className="kit"> to use the tokens.
import { useState, type ButtonHTMLAttributes, type ReactNode, type Ref } from "react";

import { Icon, type IconName } from "./icons";
import { progressPercent, weekStrip, type WeekDay } from "./kitMath";
import "./kit.css";
import "./kitPage.css";

type GlassButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & {
  active?: boolean;
  icon?: ReactNode;
};

/** A frosted rectangle; `active` glows blue with a thin bar on its left edge. */
export function GlassButton({
  active = false,
  icon,
  children,
  className = "",
  ...rest
}: GlassButtonProps) {
  return (
    <button
      type="button"
      className={`kit-btn${active ? " is-active" : ""} ${className}`.trim()}
      aria-current={active ? "page" : undefined}
      {...rest}
    >
      {icon !== undefined && (
        <span className="kit-btn__icon" aria-hidden="true">
          {icon}
        </span>
      )}
      <span className="kit-btn__label">{children}</span>
    </button>
  );
}

/** A glass tile with a small label above a value. */
export function Tile({
  label,
  value,
  children,
}: {
  label: string;
  value?: ReactNode;
  children?: ReactNode;
}) {
  return (
    <div className="kit-tile">
      <span className="kit-tile__label">{label}</span>
      {value !== undefined && <span className="kit-tile__value">{value}</span>}
      {children}
    </div>
  );
}

/** A small rounded label; tone colours it for warnings or good news. */
export function Chip({
  children,
  tone = "default",
}: {
  children: ReactNode;
  tone?: "default" | "warn" | "good";
}) {
  return <span className={`kit-chip kit-chip--${tone}`}>{children}</span>;
}

/** A titled group of content with even spacing. */
export function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="kit-section">
      <h3 className="kit-section__title">{title}</h3>
      {children}
    </section>
  );
}

/** The glossy capsule bar, filled to `value` (0..1). Blue to ice, or gold to ice in the Vault.
 *  Without a `tone` it follows the page's own bar colour. */
export function CapsuleBar({
  value,
  tone,
  label,
}: {
  value: number;
  tone?: "blue" | "gold";
  label?: string;
}) {
  const fill = tone ? `var(--bar-${tone})` : undefined;
  return (
    <div
      className="kit-capsule"
      role="progressbar"
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={Math.round(value * 100)}
      aria-label={label}
    >
      <span
        className="kit-capsule__fill"
        style={{ width: progressPercent(value), ...(fill ? { background: fill } : {}) }}
      />
    </div>
  );
}

/** The old thin bar's name: every existing app now gets the capsule. */
export function ProgressBar({ value, label }: { value: number; label?: string }) {
  return <CapsuleBar value={value} label={label} />;
}

/** A frosted panel. */
export function GlassPanel({
  children,
  className = "",
}: {
  children: ReactNode;
  className?: string;
}) {
  return <div className={`kit-glass ${className}`.trim()}>{children}</div>;
}

/** The big day heading: title and date, a one-line summary, a week capsule bar and the day strip. */
export function Hero({
  title,
  date,
  summary,
  progress,
  days = weekStrip(new Date()),
}: {
  title: string;
  date?: string;
  summary?: string;
  progress?: { value: number; label: string; percentText?: string };
  days?: WeekDay[];
}) {
  return (
    <GlassPanel className="kit-hero">
      <h1 className="kit-hero__title">
        {title}
        {date && <span className="kit-hero__date">{date}</span>}
      </h1>
      {summary && <p className="kit-hero__summary">{summary}</p>}
      {progress && (
        <div className="kit-hero__week">
          <CapsuleBar value={progress.value} label={progress.label} />
          <div className="kit-hero__weekline num">
            <span>{progress.label}</span>
            <span>{progress.percentText ?? progressPercent(progress.value)}</span>
          </div>
        </div>
      )}
      <div className="kit-hero__days" aria-hidden="true">
        {days.map((d) => (
          <span key={d.label} className={`kit-hero__day is-${d.state}`}>
            {d.label} {d.day}
          </span>
        ))}
      </div>
    </GlassPanel>
  );
}

/** One checklist row: icon tile, name with subline, kind chip, round check on the right. */
export function CheckRow({
  icon,
  name,
  sub,
  kind,
  late = false,
  done,
  onToggle,
  onOpen,
  busy = false,
  noCheck = false,
  openRef,
}: {
  icon: IconName;
  name: string;
  sub?: string;
  kind?: string;
  late?: boolean;
  done: boolean;
  onToggle: () => void;
  /** When given, the name is a button that opens the item. */
  onOpen?: () => void;
  busy?: boolean;
  /** No tick circle (an archived item can only be opened). */
  noCheck?: boolean;
  openRef?: Ref<HTMLButtonElement>;
}) {
  const [pulse, setPulse] = useState(0);
  return (
    <div className={`kit-check${done ? " is-done" : ""}`}>
      <span className="kit-check__tile">
        <Icon name={icon} size={18} />
      </span>
      {onOpen ? (
        <button
          type="button"
          ref={openRef}
          className="kit-check__name kit-check__open"
          onClick={onOpen}
          aria-label={`Open “${name}”`}
        >
          {name}
          {sub && <small>{sub}</small>}
        </button>
      ) : (
        <span className="kit-check__name">
          {name}
          {sub && <small>{sub}</small>}
        </span>
      )}
      {kind && <span className={`kit-check__kind${late ? " is-late" : ""}`}>{kind}</span>}
      {noCheck ? (
        <span className="kit-check__box kit-check__box--none" aria-hidden="true" />
      ) : (
        <button
          type="button"
          role="checkbox"
          aria-checked={done}
          disabled={busy}
          aria-label={`${done ? "Untick" : "Tick"} ${name}`}
          className="kit-check__box"
          onClick={() => {
            if (!done) setPulse((n) => n + 1);
            onToggle();
          }}
        >
          {pulse > 0 && <i key={pulse} className="kit-check__ring" aria-hidden="true" />}
        </button>
      )}
    </div>
  );
}

/** Grey placeholder lines shown while data loads. */
export function Skeleton({ lines = 3 }: { lines?: number }) {
  return (
    <div className="kit-skeleton" aria-hidden="true">
      {Array.from({ length: lines }, (_, i) => (
        <span key={i} style={{ width: `${92 - ((i * 17) % 40)}%` }} />
      ))}
    </div>
  );
}

/** A labelled form field wrapper (the input goes inside). */
export function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <label className="kit-field">
      <span className="kit-field__label">{label}</span>
      {children}
    </label>
  );
}
