// The computer page's slim push rail: icons collapsed, names on hover or focus.
import { Icon } from "../ui/icons.tsx";
import { LOOK } from "../belt/look.ts";
import type { SnowMode } from "./snowSeason.ts";
import type { App } from "./apps.ts";
import { railGroups, railWidth, shortcutLabel } from "./railKeys.ts";
import "./rail.css";

type Props = {
  name: string;
  /** The building mark: the Vault gets its own. */
  mark: "station" | "vault";
  apps: readonly App[];
  openApp: string;
  onPick: (app: App) => void;
  onBack: () => void;
  /** Counts only, per app id. */
  badges: Partial<Record<string, number>>;
  sample: boolean;
  dateLabel: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Whether snow is showing (the rail then carries snow too), and the toggle's state. */
  snow: boolean;
  snowMode: SnowMode;
  onSnowMode: () => void;
};

export function Rail({
  name,
  mark,
  apps,
  openApp,
  onPick,
  onBack,
  badges,
  sample,
  dateLabel,
  open,
  onOpenChange,
  snow,
  snowMode,
  onSnowMode,
}: Props) {
  const { now, later } = railGroups(apps);
  return (
    <nav
      className={`rail${open ? " rail--open" : ""}`}
      aria-label="Apps"
      data-snow={snow ? LOOK.snow.maxHeights.rail : undefined}
      data-snow-mound={snow ? "1" : undefined}
      style={{ width: railWidth(open), transitionDuration: `${LOOK.screens.rail.seconds}s` }}
      onPointerEnter={() => onOpenChange(true)}
      onPointerLeave={() => onOpenChange(false)}
      onFocus={() => onOpenChange(true)}
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) onOpenChange(false);
      }}
    >
      <div className="rail__brand">
        <span className="rail__mark">
          <Icon name={mark} size={18} />
        </span>
        <span className="rail__name rail__fade">
          {name}
          <small>
            {dateLabel}
            {sample ? " · Sample" : ""}
          </small>
        </span>
      </div>
      {now.map((app, i) => {
        const count = badges[app.id] ?? 0;
        const key = shortcutLabel(i);
        return (
          <button
            key={app.id}
            type="button"
            className={`rail__row${app.id === openApp ? " is-on" : ""}`}
            aria-current={app.id === openApp ? "page" : undefined}
            onClick={() => onPick(app)}
          >
            <span className="rail__ico">
              <Icon name={app.icon} />
              {count > 0 && (
                <span className="rail__badge num" aria-label={`${count} overdue`}>
                  {count}
                </span>
              )}
            </span>
            <span className="rail__lbl rail__fade">{app.name}</span>
            {key && <kbd className="rail__kbd rail__fade num">{key}</kbd>}
          </button>
        );
      })}
      {later.length > 0 && <div className="rail__group rail__fade">Coming later</div>}
      {later.map((app) => (
        <button
          key={app.id}
          type="button"
          className="rail__row is-later"
          onClick={() => onPick(app)}
        >
          <span className="rail__ico">
            <Icon name={app.icon} />
          </span>
          <span className="rail__lbl rail__fade">{app.name}</span>
        </button>
      ))}
      <div className="rail__spacer" />
      <div className="rail__foot">
        <button
          type="button"
          className="rail__row"
          onClick={onSnowMode}
          aria-label={`Snow: ${snowMode}`}
        >
          <span className="rail__ico">
            <Icon name="snow" />
          </span>
          <span className="rail__lbl rail__fade">
            Snow: {snowMode === "auto" ? "Auto" : snowMode === "on" ? "On" : "Off"}
          </span>
        </button>
        <button type="button" className="rail__row" onClick={onBack}>
          <span className="rail__ico">
            <Icon name="back" />
          </span>
          <span className="rail__lbl rail__fade">Back to the room</span>
          <kbd className="rail__kbd rail__fade">Esc</kbd>
        </button>
      </div>
    </nav>
  );
}
