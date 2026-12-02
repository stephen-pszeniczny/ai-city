// The inside of the station: the hub (entered through its hatch), a hallway
// to each side, Mission Control's room at the end of one and the Vault (behind
// its round door) at the end of the other. Built once and shown while the
// camera is inside the station. Station coordinates (see stationLayout).
import { useFrame } from "@react-three/fiber";
import { useEffect, useMemo, useRef } from "react";
import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";

import type { BuildingId } from "../api";
import type { InteriorGrowth } from "../belt/growth/applyGrowth";
import type { HallwayRow } from "../belt/hallwayStatus";
import { shouldAnimate } from "../belt/hold";
import { useHold } from "../belt/HoldContext";
import { LOOK, motionScale } from "../belt/look";
import { qualityPreset } from "../belt/quality";
import { ControlStation } from "./ControlStation";
import { Hallway } from "./Hallway";
import {
  CORNER,
  doorFramePieces,
  HALL_FACES,
  HUB_FEATURES,
  SIDE,
  STEP,
  WALL_FACES,
  WALL_PANEL_BANDS,
} from "./hubLayout";
import { FLOOR_Y, HALL, HATCH, HUB, MODULE_X } from "./stationLayout";
import { VaultDoor } from "./VaultDoor";
import { PanelTexturesProvider, WallPanel } from "./WallPanels";

type Module = "planner" | "finance";

export function StationInterior({
  titleOf,
  tintOf,
  built,
  rows,
  summary,
  screenOf,
  onOpenScreen,
  rooms,
  tiers,
}: {
  titleOf: (id: BuildingId) => string;
  tintOf: (id: BuildingId) => string;
  built: ReadonlySet<BuildingId>;
  rows: readonly HallwayRow[];
  summary: string;
  /** Which room's screen is open (its monitor and robot hide), if any. */
  screenOf: Module | null;
  onOpenScreen: (id: Module) => void;
  /** Each control room's upgrades, and the tier it shows. */
  rooms: Record<Module, InteriorGrowth>;
  tiers: Record<Module, number>;
}) {
  return (
    <PanelTexturesProvider>
      <Hub plannerTint={tintOf("planner")} />
      <Hallway
        fromX={-HALL.startX}
        toX={-HALL.endX}
        tint={tintOf("planner")}
        vault={false}
        rows={rows}
        summary={summary}
        tintOf={tintOf}
      />
      <Hallway fromX={HALL.startX} toX={HALL.endX} tint={tintOf("finance")} vault tintOf={tintOf} />
      <VaultDoor finish={rooms.finance.door} />
      {(["planner", "finance"] as const).map((id) => (
        <group key={id} position={[MODULE_X[id], 0, 0]}>
          <ControlStation
            id={id}
            title={titleOf(id)}
            tint={tintOf(id)}
            built={built.has(id)}
            atScreen={screenOf === id}
            onOpenScreen={() => onOpenScreen(id)}
            interior={rooms[id]}
            tier={tiers[id]}
          />
        </group>
      ))}
    </PanelTexturesProvider>
  );
}

// ---------------------------------------------------------------------------
// The hub. Every solid piece takes its size and place from HUB_FEATURES
// (hubLayout.ts), which the camera routes are tested against. Static pieces are
// merged into a few meshes per material; everything is built once (the doorway
// view over the open hatch masks the inside's meshes when it switches on, so
// nothing may be added later).

/** A face-local placement (u along the face, y above the floor, w out from the centre). */
const onFace = (face: number, u: number, y: number, w: number) =>
  new THREE.Matrix4()
    .makeRotationY(face * STEP)
    .multiply(new THREE.Matrix4().makeTranslation(u, y, w));

const placed = (g: THREE.BufferGeometry, m: THREE.Matrix4) => g.applyMatrix4(m);

/** Merge geometries (all indexed, position + normal + uv) into one. */
function merge(parts: THREE.BufferGeometry[]): THREE.BufferGeometry {
  const g = mergeGeometries(parts);
  parts.forEach((p) => p.dispose());
  if (!g) throw new Error("Hub pieces could not be merged.");
  return g;
}

/** A flat ring on the floor (or ceiling), facing up. */
const flatRing = (inner: number, outer: number, segs: number, y: number) =>
  new THREE.RingGeometry(inner, outer, segs).rotateX(-Math.PI / 2).translate(0, y, 0);

/** A chevron pointing along +u, lying flat (face-local u, w). */
function chevron(size: number) {
  const s = new THREE.Shape();
  const t = size * 0.35;
  s.moveTo(-size / 2, -size / 2);
  s.lineTo(-size / 2 + t, -size / 2);
  s.lineTo(size / 2, 0);
  s.lineTo(-size / 2 + t, size / 2);
  s.lineTo(-size / 2, size / 2);
  s.lineTo(size / 2 - t, 0);
  s.closePath();
  return new THREE.ShapeGeometry(s).rotateX(-Math.PI / 2);
}

/** The floor's plates: concentric and radial seams round the column, drawn once. */
function floorTexture(): THREE.CanvasTexture {
  const n = 512;
  const c = document.createElement("canvas");
  c.width = c.height = n;
  const g = c.getContext("2d");
  if (!g) throw new Error("This browser can't draw 2D canvases.");
  g.fillStyle = "#1a1e27";
  g.fillRect(0, 0, n, n);
  const mid = n / 2;
  const scale = mid / (HUB.radius / Math.cos(Math.PI / 8));
  // Plates: alternate shades between the inlay rings.
  const rings = [0, ...HUB_FEATURES.floor.rings, HUB.radius * 1.2];
  for (let k = rings.length - 2; k >= 0; k--) {
    g.fillStyle = k % 2 ? "#1d222c" : "#171b23";
    g.beginPath();
    g.arc(mid, mid, (rings[k + 1] ?? 0) * scale, 0, Math.PI * 2);
    g.fill();
  }
  g.strokeStyle = "rgba(0, 0, 0, 0.55)";
  g.lineWidth = 2;
  for (const r of rings.slice(1)) {
    g.beginPath();
    g.arc(mid, mid, r * scale + 3, 0, Math.PI * 2);
    g.stroke();
  }
  // Radial seams between the plates, offset half a step from the inlay lines.
  for (let i = 0; i < 16; i++) {
    const a = ((i + 0.5) / 16) * Math.PI * 2;
    g.beginPath();
    g.moveTo(mid + Math.cos(a) * 0.8 * scale, mid + Math.sin(a) * 0.8 * scale);
    g.lineTo(mid + Math.cos(a) * mid * 1.5, mid + Math.sin(a) * mid * 1.5);
    g.stroke();
  }
  // Fine wear: a little speckle so the plates aren't flat colour.
  let seed = 7;
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  for (let i = 0; i < 2200; i++) {
    g.fillStyle = `rgba(255, 255, 255, ${0.015 + rnd() * 0.03})`;
    g.fillRect(rnd() * n, rnd() * n, 1.5, 1.5);
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

/**
 * A round doorway badge: Mission Control's is a checklist with a tick in its tint,
 * the Vault's a gold ring with three rising bars. A chevron points through the door.
 */
function glyphTexture(kind: "planner" | "finance", colour: string): THREE.CanvasTexture {
  const n = 256;
  const c = document.createElement("canvas");
  c.width = c.height = n;
  const g = c.getContext("2d");
  if (!g) throw new Error("This browser can't draw 2D canvases.");
  const m = n / 2;
  g.fillStyle = "#0a0e18";
  g.beginPath();
  g.arc(m, m, m - 4, 0, Math.PI * 2);
  g.fill();
  g.strokeStyle = colour;
  g.lineWidth = 10;
  g.beginPath();
  g.arc(m, m, m - 12, 0, Math.PI * 2);
  g.stroke();
  g.fillStyle = colour;
  g.strokeStyle = colour;
  g.lineCap = "round";
  g.lineJoin = "round";
  if (kind === "planner") {
    // Three list lines, the first ticked.
    g.lineWidth = 12;
    for (let i = 0; i < 3; i++) {
      g.beginPath();
      g.moveTo(m - 22, m - 40 + i * 40);
      g.lineTo(m + 52, m - 40 + i * 40);
      g.stroke();
    }
    g.beginPath();
    g.moveTo(m - 70, m - 42);
    g.lineTo(m - 58, m - 30);
    g.lineTo(m - 38, m - 56);
    g.stroke();
    for (let i = 1; i < 3; i++) {
      g.beginPath();
      g.arc(m - 54, m - 40 + i * 40, 7, 0, Math.PI * 2);
      g.fill();
    }
  } else {
    // A thin ring with three rising bars (the Vault's emblem family).
    g.lineWidth = 6;
    g.beginPath();
    g.arc(m, m, 66, 0, Math.PI * 2);
    g.stroke();
    [28, 48, 70].forEach((h, i) => g.fillRect(m - 40 + i * 30, m + 34 - h, 20, h));
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

/** A soft round dot, so the star map's points aren't squares. */
function dotTexture(): THREE.CanvasTexture {
  const n = 32;
  const c = document.createElement("canvas");
  c.width = c.height = n;
  const g = c.getContext("2d");
  if (!g) throw new Error("This browser can't draw 2D canvases.");
  const grad = g.createRadialGradient(n / 2, n / 2, 0, n / 2, n / 2, n / 2);
  grad.addColorStop(0, "rgba(255, 255, 255, 1)");
  grad.addColorStop(0.4, "rgba(255, 255, 255, 0.8)");
  grad.addColorStop(1, "rgba(255, 255, 255, 0)");
  g.fillStyle = grad;
  g.fillRect(0, 0, n, n);
  return new THREE.CanvasTexture(c);
}

/** Soft blue and warm white points in a slowly turning spiral: the column's star map. */
function starMap(count: number) {
  const { radius, base, top } = HUB_FEATURES.holo;
  const mid = (base + top) / 2;
  const pos = new Float32Array(count * 3);
  const col = new Float32Array(count * 3);
  const blue = new THREE.Color(0x7fe8ff);
  const warm = new THREE.Color(0xffe2b0);
  let seed = 11;
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  for (let i = 0; i < count; i++) {
    const arm = i % 3;
    const r = 0.04 + Math.pow(rnd(), 0.7) * (radius - 0.06);
    const a = arm * ((Math.PI * 2) / 3) + r * 7 + (rnd() - 0.5) * 0.6;
    pos.set(
      [Math.cos(a) * r, mid + (rnd() - 0.5) * 0.04 * (1 - r / radius), Math.sin(a) * r],
      i * 3,
    );
    const c = rnd() < 0.3 ? warm : blue;
    const k = 0.6 + rnd() * 0.6;
    col.set([c.r * k, c.g * k, c.b * k], i * 3);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.BufferAttribute(pos, 3));
  g.setAttribute("color", new THREE.BufferAttribute(col, 3));
  return g;
}

/** The hub: an eight-sided room with the hatch (+z) and the two hallway openings (±x). */
function Hub({ plannerTint }: { plannerTint: string }) {
  const reducedMotion = useMemo(() => matchMedia("(prefers-reduced-motion: reduce)").matches, []);
  const hold = useHold();
  const hubRef = useRef<THREE.Group>(null);
  const holoRef = useRef<THREE.Group>(null);
  const starsRef = useRef<THREE.Points>(null);
  const ringRefs = useRef<(THREE.Mesh | null)[]>([]);

  const built = useMemo(() => {
    const F = HUB_FEATURES;
    const R = HUB.radius;
    const Ht = HUB.height;
    const wallIn = R - F.wall / 2;
    const fine = qualityPreset(LOOK.quality.level).particleScale >= 1;
    const seg = (n: number) => Math.max(8, Math.round(n * (fine ? 1 : 0.6)));
    const glowColour = (hex: THREE.ColorRepresentation, k: number) =>
      new THREE.MeshBasicMaterial({
        color: new THREE.Color(hex).multiplyScalar(k),
        toneMapped: false,
      });
    const holoMat = (hex: number, opacity: number) =>
      new THREE.MeshBasicMaterial({
        color: hex,
        transparent: true,
        opacity,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        toneMapped: false,
      });
    const floorMap = floorTexture();
    const dot = dotTexture();
    const textures = [
      floorMap,
      dot,
      glyphTexture("planner", plannerTint),
      glyphTexture("finance", "#e2b04a"),
    ];

    const mats = {
      wall: new THREE.MeshStandardMaterial({ color: 0x252b38, roughness: 0.65, metalness: 0.45 }),
      panel: new THREE.MeshStandardMaterial({ color: 0x2e3546, roughness: 0.6, metalness: 0.35 }),
      rib: new THREE.MeshStandardMaterial({ color: 0x3a4152, roughness: 0.4, metalness: 0.8 }),
      floor: new THREE.MeshStandardMaterial({
        map: floorMap,
        color: 0x9aa2b4,
        roughness: 0.82,
        metalness: 0.35,
      }),
      ceiling: new THREE.MeshStandardMaterial({ color: 0x1c212b, roughness: 0.7, metalness: 0.4 }),
      light: glowColour(0xeaf0ff, 1.35),
      warm: glowColour(0xffe2b0, 1.2),
      accent: glowColour(0x4169e1, 1.6),
      inlay: glowColour(0x4169e1, 0.9),
      glass: glowColour(0x1b2c66, 1),
      plannerGlow: glowColour(plannerTint, 1.3),
      gold: glowColour(0xd19a35, 1.4),
      status: glowColour(0x30d158, 1.3),
      plannerBadge: new THREE.MeshBasicMaterial({
        map: textures[2],
        transparent: true,
        toneMapped: false,
      }),
      financeBadge: new THREE.MeshBasicMaterial({
        map: textures[3],
        transparent: true,
        toneMapped: false,
      }),
      holoBlue: holoMat(0x7fe8ff, 0.8),
      holoWarm: holoMat(0xffe2b0, 0.75),
      beam: holoMat(0x7fb4ff, 0.07),
      halo: holoMat(0xffe2b0, 0.25),
      stars: new THREE.PointsMaterial({
        size: 0.022,
        map: dot,
        vertexColors: true,
        transparent: true,
        opacity: 0.95,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        toneMapped: false,
      }),
    };
    mats.beam.side = THREE.DoubleSide;

    // Walls: a slab on each solid face, and the strip of wall above each hallway's lintel.
    const lintelTop = HALL.height + F.doorFrame.gap + F.doorFrame.lintel;
    const wallParts: THREE.BufferGeometry[] = [];
    for (const face of WALL_FACES)
      wallParts.push(placed(new THREE.BoxGeometry(SIDE, Ht, F.wall), onFace(face, 0, Ht / 2, R)));
    for (const face of HALL_FACES)
      wallParts.push(
        placed(
          new THREE.BoxGeometry(SIDE, Ht - lintelTop, F.wall),
          onFace(face, 0, (Ht + lintelTop) / 2, R),
        ),
      );

    // Raised panels with seams between them: low, behind the screens, and high.
    const panelParts: THREE.BufferGeometry[] = [];
    const bands = WALL_PANEL_BANDS;
    for (const face of WALL_FACES)
      for (const [y0, y1] of bands)
        panelParts.push(
          placed(
            new THREE.BoxGeometry(SIDE - 0.3, y1 - y0, 0.03),
            onFace(face, 0, (y0 + y1) / 2, wallIn - 0.015),
          ),
        );

    // Metal trim: corner ribs, the strips' channels, doorway frames, ceiling ribs,
    // the hatch frame and its bolts, and the column's pedestal.
    const ribParts: THREE.BufferGeometry[] = [];
    const { ribWidth } = F.panels;
    F.panels.ribAngles.forEach((a) => {
      const r = CORNER - 0.02;
      ribParts.push(
        new THREE.BoxGeometry(ribWidth, Ht, ribWidth)
          .rotateY(a)
          .translate(Math.sin(a) * r, Ht / 2, Math.cos(a) * r),
      );
    });
    for (const face of WALL_FACES)
      for (const h of F.lightStrips.heights)
        ribParts.push(
          placed(new THREE.BoxGeometry(SIDE - 0.12, 0.08, 0.02), onFace(face, 0, h, wallIn - 0.01)),
        );
    for (const face of HALL_FACES)
      for (const p of doorFramePieces())
        ribParts.push(
          placed(
            new THREE.BoxGeometry(p.u[1] - p.u[0], p.y[1] - p.y[0], p.w[1] - p.w[0]),
            onFace(face, (p.u[0] + p.u[1]) / 2, (p.y[0] + p.y[1]) / 2, (p.w[0] + p.w[1]) / 2),
          ),
        );
    const em = F.ceilingEmitter;
    ribParts.push(
      new THREE.CylinderGeometry(em.radius, em.radius * 0.9, em.depth, seg(40)).translate(
        0,
        Ht - em.depth / 2,
        0,
      ),
    );
    for (let i = 0; i < 8; i++) {
      const a = (i + 0.5) * STEP;
      const len = CORNER - em.radius;
      ribParts.push(
        new THREE.BoxGeometry(0.08, 0.06, len)
          .translate(0, Ht - 0.03, em.radius + len / 2)
          .rotateY(a),
      );
    }
    const hatchY = HATCH.centreY - FLOOR_Y;
    const hz = R - F.wall / 2;
    ribParts.push(
      new THREE.TorusGeometry(F.hatch.frameRadius, F.hatch.frameTube, seg(12), seg(56)).translate(
        0,
        hatchY,
        hz,
      ),
    );
    for (let i = 0; i < F.hatch.bolts; i++) {
      const a = (i / F.hatch.bolts) * Math.PI * 2;
      const r = F.hatch.frameRadius + F.hatch.frameTube + 0.07;
      ribParts.push(
        new THREE.CylinderGeometry(0.03, 0.03, 0.04, 10)
          .rotateX(Math.PI / 2)
          .translate(Math.cos(a) * r, hatchY + Math.sin(a) * r, hz - 0.02),
      );
    }
    // Pedestal: a flared base, a slim waist and a lipped top, turned on a lathe.
    const { radius: cr, height: ch } = F.column;
    const profile = [
      [0, 0],
      [cr, 0],
      [cr, 0.08],
      [cr * 0.86, 0.12],
      [cr * 0.66, 0.42],
      [cr * 0.7, 0.62],
      [cr * 0.9, ch - 0.08],
      [cr, ch - 0.05],
      [cr, ch],
      [0, ch],
    ].map(([x, y]) => new THREE.Vector2(x, y));
    ribParts.push(new THREE.LatheGeometry(profile, seg(40)));

    // Glowing pieces.
    const stripParts = WALL_FACES.flatMap((face) =>
      F.lightStrips.heights.map((h) =>
        placed(
          new THREE.BoxGeometry(SIDE - 0.2, F.lightStrips.thickness, 0.01),
          onFace(face, 0, h, wallIn - 0.022),
        ),
      ),
    );
    const { rings, ringWidth, radialLines, lineWidth } = F.floor;
    const inlayParts = [
      ...rings.map((r) => flatRing(r - ringWidth / 2, r + ringWidth / 2, seg(72), 0.004)),
      ...Array.from({ length: radialLines }, (_, i) => {
        const first = rings[0];
        const len = Math.max(...rings) - first;
        return new THREE.BoxGeometry(lineWidth, 0.004, len)
          .translate(0, 0.004, first + len / 2)
          .rotateY(i * STEP);
      }),
    ];
    const ceilingLights = merge([
      flatRing(0.9, 1.04, seg(64), Ht - 0.012)
        .rotateX(Math.PI)
        .translate(0, 2 * Ht - 0.024, 0),
      new THREE.CircleGeometry(em.radius * 0.72, seg(40))
        .rotateX(Math.PI / 2)
        .translate(0, Ht - em.depth - 0.002, 0),
    ]);
    // Chevrons on the floor leading into each hallway (u along the face points sideways,
    // so the chevrons are laid out along w, toward the doorway).
    const chevrons = (face: number) =>
      merge(
        [1.7, 2.05, 2.4].map((w) =>
          chevron(0.22)
            .rotateY(-Math.PI / 2)
            .applyMatrix4(onFace(face, 0, 0.006, w)),
        ),
      );
    // Lit trim under each lintel, in the colour of the room it leads to.
    const lintelStrip = (face: number) =>
      placed(
        new THREE.BoxGeometry(HALL.width, 0.03, 0.01),
        onFace(face, 0, HALL.height + 0.06, R - F.doorFrame.depth / 2 - 0.006),
      );
    // The hatch bulkhead: the +z face with a round opening.
    const bulkShape = new THREE.Shape();
    bulkShape.moveTo(-SIDE / 2, 0);
    bulkShape.lineTo(SIDE / 2, 0);
    bulkShape.lineTo(SIDE / 2, Ht);
    bulkShape.lineTo(-SIDE / 2, Ht);
    bulkShape.closePath();
    const hole = new THREE.Path();
    hole.absarc(0, hatchY, F.hatch.openingRadius, 0, Math.PI * 2, true);
    bulkShape.holes.push(hole);
    const bulkhead = new THREE.ExtrudeGeometry(bulkShape, {
      depth: F.wall,
      bevelEnabled: false,
      curveSegments: seg(48),
    }).translate(0, 0, R - F.wall / 2);

    const geos = {
      floor: new THREE.CylinderGeometry(CORNER, CORNER, 0.1, 8).rotateY(Math.PI / 8),
      ceiling: new THREE.CylinderGeometry(CORNER, CORNER, 0.1, 8).rotateY(Math.PI / 8),
      walls: merge(wallParts),
      bulkhead,
      panels: merge(panelParts),
      ribs: merge(ribParts),
      strips: merge(stripParts),
      inlays: merge(inlayParts),
      ceilingLights,
      plannerChevrons: chevrons(6),
      financeChevrons: chevrons(2),
      plannerLintel: lintelStrip(6),
      financeLintel: lintelStrip(2),
      badge: new THREE.CircleGeometry(0.13, seg(40)),
      litRing: new THREE.TorusGeometry(F.hatch.ringRadius, F.hatch.ringTube, 8, seg(72)),
      statusLight: merge(
        [-1, 1].map((s) =>
          new THREE.SphereGeometry(0.025, 10, 8).translate(
            s * (F.hatch.ringRadius + 0.14),
            hatchY + 0.55,
            hz - 0.02,
          ),
        ),
      ),
      columnBand: new THREE.CylinderGeometry(cr * 0.88, cr * 0.88, 0.025, seg(40), 1, true),
      columnTop: new THREE.CylinderGeometry(cr - 0.08, cr - 0.08, 0.012, seg(40)),
      columnRim: flatRing(cr - 0.075, cr - 0.035, seg(48), 0),
      beam: new THREE.CylinderGeometry(F.holo.radius, cr - 0.09, F.holo.top - ch, seg(32), 1, true),
      orbit: [0.17, 0.26, 0.35].map((r) => new THREE.TorusGeometry(r, 0.004, 6, seg(64))),
      star: new THREE.SphereGeometry(0.03, 16, 12),
      halo: new THREE.SphereGeometry(0.07, 16, 12),
      stars: starMap(Math.round(150 * qualityPreset(LOOK.quality.level).particleScale)),
    };
    const dispose = () => {
      Object.values(mats).forEach((m) => m.dispose());
      Object.values(geos).forEach((g) => (Array.isArray(g) ? g : [g]).forEach((x) => x.dispose()));
      textures.forEach((t) => t.dispose());
    };
    return { mats, geos, dispose };
  }, [plannerTint]);
  useEffect(() => built.dispose, [built]);

  useFrame((_, delta) => {
    const speed = LOOK.station.hub.holoMotion * motionScale(reducedMotion);
    // Visible only if it and every group above it are (the parent hides the interior).
    let inView = !!hubRef.current;
    for (let o: THREE.Object3D | null = hubRef.current; o && inView; o = o.parent) {
      inView = o.visible;
    }
    if (!speed || !shouldAnimate({ hold, inView, keepMoving: false })) return;
    const dt = Math.min(delta, 0.1) * speed;
    if (starsRef.current) starsRef.current.rotation.y += dt * 0.12;
    ringRefs.current.forEach((r, i) => {
      if (r) r.rotation.z += dt * (0.25 - i * 0.07) * (i % 2 ? -1 : 1);
    });
    if (holoRef.current) holoRef.current.rotation.y -= dt * 0.04;
  });

  const { mats, geos } = built;
  const F = HUB_FEATURES;
  const R = HUB.radius;
  const holoMid = (F.holo.base + F.holo.top) / 2;
  const hatchY = HATCH.centreY - FLOOR_Y;
  const lintelMid = HALL.height + F.doorFrame.gap + F.doorFrame.lintel / 2;
  const badgeAt = (face: number) => {
    const p = new THREE.Vector3(0, lintelMid, R - F.doorFrame.depth / 2 - 0.004).applyMatrix4(
      new THREE.Matrix4().makeRotationY(face * STEP),
    );
    return [p.x, p.y, p.z] as [number, number, number];
  };
  return (
    <group ref={hubRef} name="hub" position={[0, FLOOR_Y, 0]}>
      <mesh position={[0, -0.05, 0]} geometry={geos.floor} material={mats.floor} receiveShadow />
      <mesh position={[0, HUB.height + 0.05, 0]} geometry={geos.ceiling} material={mats.ceiling} />
      <mesh geometry={geos.walls} material={mats.wall} />
      <mesh geometry={geos.bulkhead} material={mats.wall} />
      <mesh geometry={geos.panels} material={mats.panel} />
      <mesh geometry={geos.ribs} material={mats.rib} />
      {LOOK.station.hub.lightStrips && <mesh geometry={geos.strips} material={mats.light} />}
      <mesh geometry={geos.inlays} material={mats.inlay} />
      <mesh geometry={geos.ceilingLights} material={mats.light} />
      <mesh geometry={geos.plannerChevrons} material={mats.plannerGlow} />
      <mesh geometry={geos.financeChevrons} material={mats.gold} />
      <mesh geometry={geos.plannerLintel} material={mats.plannerGlow} />
      <mesh geometry={geos.financeLintel} material={mats.gold} />
      <mesh
        geometry={geos.badge}
        material={mats.plannerBadge}
        position={badgeAt(6)}
        rotation={[0, 6 * STEP + Math.PI, 0]}
      />
      <mesh
        geometry={geos.badge}
        material={mats.financeBadge}
        position={badgeAt(2)}
        rotation={[0, 2 * STEP + Math.PI, 0]}
      />
      {/* The hatch's lit ring and its two status lights. */}
      <mesh
        geometry={geos.litRing}
        material={mats.accent}
        position={[0, hatchY, R - F.wall / 2 - 0.01]}
      />
      <mesh geometry={geos.statusLight} material={mats.status} />
      {F.screens.map((s, i) => (
        <group key={i} rotation={[0, s.face * STEP, 0]}>
          <WallPanel
            kind={s.kind}
            width={s.width}
            height={s.height}
            position={[s.along, s.y, R - F.wall / 2 - F.screenInset.gap - 0.025]}
            rotation={[0, Math.PI, 0]}
          />
        </group>
      ))}
      {/* The navigation column: pedestal trim, then the hologram above it. */}
      <mesh geometry={geos.columnBand} material={mats.accent} position={[0, 0.13, 0]} />
      <mesh
        geometry={geos.columnBand}
        material={mats.warm}
        position={[0, F.column.height - 0.13, 0]}
        scale={[0.97, 0.6, 0.97]}
      />
      <mesh
        geometry={geos.columnTop}
        material={mats.glass}
        position={[0, F.column.height + 0.006, 0]}
      />
      <mesh
        geometry={geos.columnRim}
        material={mats.warm}
        position={[0, F.column.height + 0.002, 0]}
      />
      <mesh
        geometry={geos.beam}
        material={mats.beam}
        position={[0, (F.column.height + F.holo.top) / 2, 0]}
      />
      <group ref={holoRef}>
        <points ref={starsRef} geometry={geos.stars} material={mats.stars} />
        {geos.orbit.map((g, i) => (
          <group
            key={i}
            position={[0, holoMid, 0]}
            rotation={[Math.PI / 2 + (i - 1) * 0.22, i * 0.9, 0, "YXZ"]}
          >
            <mesh
              ref={(m) => {
                ringRefs.current[i] = m;
              }}
              geometry={g}
              material={i === 1 ? mats.holoWarm : mats.holoBlue}
            />
          </group>
        ))}
        <mesh geometry={geos.star} material={mats.warm} position={[0, holoMid, 0]} />
        <mesh geometry={geos.halo} material={mats.halo} position={[0, holoMid, 0]} />
      </group>
      <pointLight position={[0, HUB.height - 0.5, 0]} intensity={4} distance={6} color={0xdfe8ff} />
    </group>
  );
}
