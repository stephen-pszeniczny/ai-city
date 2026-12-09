// Slowly falling flakes over the page. Not drawn with reduced motion.
import { useMemo } from "react";

import { LOOK } from "../../belt/look";

export function Flakes() {
  const flakes = useMemo(
    () =>
      Array.from({ length: LOOK.snow.flakes }, (_, i) => {
        const size = 1.5 + Math.random() * 3.2;
        return {
          i,
          left: `${Math.random() * 100}%`,
          size,
          opacity: 0.3 + Math.random() * 0.5,
          duration: `${7 + Math.random() * 9}s`,
          delay: `${-Math.random() * 14}s`,
        };
      }),
    [],
  );
  return (
    <div className="snow-flakes" aria-hidden="true">
      {flakes.map((f) => (
        <b
          key={f.i}
          style={{
            left: f.left,
            width: f.size,
            height: f.size,
            opacity: f.opacity,
            animationDuration: f.duration,
            animationDelay: f.delay,
          }}
        />
      ))}
    </div>
  );
}
