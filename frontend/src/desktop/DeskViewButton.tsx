// "Desk view": leaves the computer page for the robot's desk. It sits just right of the rail.
import { LOOK } from "../belt/look.ts";
import { Icon } from "../ui/icons.tsx";
import { deskViewLeft } from "./railKeys.ts";

export function DeskViewButton({ open, onBack }: { open: boolean; onBack: () => void }) {
  return (
    <button
      type="button"
      className="page__deskview"
      style={{ left: deskViewLeft(open), transitionDuration: `${LOOK.screens.rail.seconds}s` }}
      onClick={onBack}
      aria-keyshortcuts="Escape"
      title="Esc"
    >
      <Icon name="back" size={16} />
      Desk view
    </button>
  );
}
