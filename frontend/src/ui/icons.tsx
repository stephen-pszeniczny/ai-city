// The one line-icon set for the computer pages: monochrome, 24x24, drawn in currentColor.
import type { ReactNode } from "react";
import type { IconName } from "./iconNames.ts";
export { ICON_NAMES, type IconName } from "./iconNames.ts";

const PATHS = {
  check: <><rect x="3.5" y="3.5" width="17" height="17" rx="5" /><path d="M8 12.5l2.8 2.8L16.5 9" /></>,
  sun: <><circle cx="12" cy="12" r="4" /><path d="M12 2.5v2M12 19.5v2M2.5 12h2M19.5 12h2M5.3 5.3l1.4 1.4M17.3 17.3l1.4 1.4M5.3 18.7l1.4-1.4M17.3 6.7l1.4-1.4" /></>,
  calendar: <><rect x="3.5" y="5" width="17" height="15.5" rx="4" /><path d="M3.5 10h17M8 3v4M16 3v4M8 14h2M14 14h2" /></>,
  cart: <><path d="M3 4h2.5l2.2 10.5a2 2 0 0 0 2 1.5h7.6a2 2 0 0 0 2-1.6L20.5 8H6.5" /><circle cx="10" cy="20" r="1.3" /><circle cx="17" cy="20" r="1.3" /></>,
  tools: <><path d="M14.5 6.5a4 4 0 0 0 5 5L12 19a2.1 2.1 0 0 1-3-3l7.5-7.5" /><path d="M4 4l4 4M3 7l4-4" /></>,
  dollar: <><circle cx="12" cy="12" r="8.5" /><path d="M14.8 9.2c-.4-1-1.4-1.6-2.8-1.6-1.6 0-2.8.8-2.8 2s1 1.7 2.8 2.1 2.8.9 2.8 2.1-1.2 2-2.8 2c-1.4 0-2.4-.6-2.8-1.6M12 6v1.6M12 16.4V18" /></>,
  timer: <><circle cx="12" cy="13.5" r="7" /><path d="M12 13.5V9.5M9.5 3h5M12 3v3.5M18.5 6.5l1.2 1.2" /></>,
  statement: <><rect x="4" y="3.5" width="16" height="17" rx="3.5" /><path d="M8 8.5h8M8 12h8M8 15.5h5" /></>,
  satellite: <><rect x="9.5" y="9.5" width="5" height="5" rx="1" transform="rotate(45 12 12)" /><path d="M4.5 9.5l3 3M16.5 4.5l3 3M3 13a8 8 0 0 0 8 8M14 3a8 8 0 0 1 7 7" /></>,
  pencil: <><path d="M15 4.5l4.5 4.5L8.5 20H4v-4.5L15 4.5z" /><path d="M13 6.5l4.5 4.5" /></>,
  spark: <><path d="M12 3l1.9 5.6L19.5 10.5l-5.6 1.9L12 18l-1.9-5.6L4.5 10.5l5.6-1.9L12 3z" /><path d="M18.5 16.5v3M17 18h3" /></>,
  target: <><circle cx="12" cy="12" r="8.5" /><circle cx="12" cy="12" r="4.5" /><circle cx="12" cy="12" r="1" /></>,
  archive: <><rect x="3.5" y="4" width="17" height="5" rx="2" /><path d="M5 9v8.5A2.5 2.5 0 0 0 7.5 20h9a2.5 2.5 0 0 0 2.5-2.5V9M9.5 13h5" /></>,
  lines: <><path d="M5 6.5h14M5 12h14M5 17.5h9" /></>,
  clock: <><circle cx="12" cy="12" r="8.5" /><path d="M12 7.5V12l3 2" /></>,
  construction: <><path d="M12 3.5l9 16H3l9-16z" /><path d="M12 10v4.5M12 17v.2" /></>,
  back: <path d="M14.5 6l-6 6 6 6" />,
  station: <><circle cx="12" cy="12" r="3.2" /><ellipse cx="12" cy="12" rx="9.5" ry="4" transform="rotate(-25 12 12)" /></>,
  snow: <path d="M12 3v18M4.2 7.5l15.6 9M4.2 16.5l15.6-9M9.5 4.5L12 6.5l2.5-2M9.5 19.5L12 17.5l2.5 2" />,
  vault: <><rect x="3.5" y="4.5" width="17" height="15" rx="3.5" /><circle cx="12" cy="12" r="3.4" /><path d="M12 8.6v1.6M12 13.8v1.6M8.6 12h1.6M13.8 12h1.6" /></>,
} satisfies Record<IconName, ReactNode>;

export function Icon({ name, size = 22 }: { name: IconName; size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.7}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      {PATHS[name]}
    </svg>
  );
}
