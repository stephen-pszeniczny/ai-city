// A small Christmas tree with presents: snow on the branches, slowly twinkling lights and a
// softly glowing star. Decoration only.
export const TREE_W = 104;
export const TREE_H = 82;

export function Tree({ left, base }: { left: number; base: number }) {
  return (
    <div className="snow-tree" style={{ left, top: base - 80 }} aria-hidden="true">
      <svg width={TREE_W} height={TREE_H} viewBox="0 -14 104 82" style={{ overflow: "visible" }}>
        <g transform="translate(0,44)">
          <rect x="2" y="6" width="20" height="16" rx="2" fill="#3d6df2" />
          <rect x="10.5" y="6" width="3" height="16" fill="#cfe0ff" />
          <rect x="2" y="12.5" width="20" height="3" fill="#cfe0ff" />
          <path d="M12 6c-4-5-8-2-5 0zM12 6c4-5 8-2 5 0z" fill="#cfe0ff" />
          <path d="M2 7c4-2 16-2 20 0v-1H2z" fill="#fff" />
        </g>
        <g transform="translate(18,50)">
          <rect x="2" y="2" width="16" height="14" rx="2" fill="#e3b23c" />
          <rect x="8.5" y="2" width="3" height="14" fill="#8a1c1c" />
          <path d="M10 2c-3-4-7-1-4 0zM10 2c3-4 7-1 4 0z" fill="#8a1c1c" />
        </g>
        <rect x="61" y="56" width="8" height="10" rx="1.5" fill="#5a3a22" />
        <path d="M65 6 L84 34 H46 Z" fill="#1d6b45" />
        <path d="M65 18 L90 48 H40 Z" fill="#1a5f3e" />
        <path d="M65 30 L95 60 H35 Z" fill="#175538" />
        <path d="M50 34 Q58 31 65 33 Q73 31 80 34 Q72 36 65 35 Q57 37 50 34Z" fill="#f3f7fd" />
        <path d="M44 48 Q55 45 65 47 Q76 45 86 48 Q76 50 65 49 Q54 51 44 48Z" fill="#f3f7fd" />
        <path d="M39 60 Q52 57 65 59 Q78 57 91 60 Q78 62 65 61 Q52 63 39 60Z" fill="#f3f7fd" />
        {LIGHTS.map(([x, y, c, d]) => (
          <circle
            key={`${x}-${y}`}
            className="snow-light"
            cx={x}
            cy={y}
            r="1.6"
            fill={c}
            style={{ animationDelay: `${d}s` }}
          />
        ))}
        <path
          className="snow-star"
          d="M65 0 L66.8 4.2 L71 4.6 L67.8 7.4 L68.8 11.6 L65 9.4 L61.2 11.6 L62.2 7.4 L59 4.6 L63.2 4.2Z"
          fill="#ffd76a"
        />
      </svg>
    </div>
  );
}

const LIGHTS: [number, number, string, number][] = [
  [58, 27, "#7fb0ff", -0.4],
  [72, 25, "#ffd76a", -1.6],
  [52, 42, "#ff7a7a", -2.2],
  [66, 40, "#7fb0ff", -0.9],
  [79, 43, "#ffd76a", -2.7],
  [47, 55, "#ffd76a", -1.2],
  [60, 53, "#ff7a7a", -0.2],
  [73, 54, "#7fb0ff", -1.9],
  [85, 56, "#ff7a7a", -3],
];
