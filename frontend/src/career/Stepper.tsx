// Write → Review → Done: where the month's log is. Shown on every state of the Monthly log.
import type { LogView } from "../api";
import { stepperState } from "./flightKit";

const NAMES = ["Write", "Review", "Done"];

export function Stepper({ status }: { status: LogView["status"] }) {
  const states = stepperState(status);
  return (
    <ol className="fs-steps" aria-label="Progress of this month's log">
      {NAMES.map((name, i) => (
        <li
          key={name}
          className={`fs-step is-${states[i]}`}
          aria-current={states[i] === "on" ? "step" : undefined}
        >
          <b>{states[i] === "done" ? "✓" : i + 1}</b>
          {name}
        </li>
      ))}
    </ol>
  );
}
