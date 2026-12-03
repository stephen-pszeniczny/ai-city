// The small glass label that says where a hovered rocket is going. A plain page element:
// Traffic moves it and sets its words each frame. It never takes the pointer.
import type { RefObject } from "react";

export function TrafficHoverLabel({ elRef }: { elRef: RefObject<HTMLDivElement | null> }) {
  return <div ref={elRef} className="traffic-label" aria-hidden="true" />;
}
