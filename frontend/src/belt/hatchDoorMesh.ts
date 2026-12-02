// The station's hatch door, as seen from outside: two half-disc panels in the
// hatch's mouth that slide sideways into a frame round it (never along the hatch's
// axis, where the camera flies), and the doorway mask that lets the station's
// inside show through the opening while the camera is still outside. Station
// coordinates (the hatch faces +z, centred on the hub's axis at y 0).
import * as THREE from "three";

import type { Kit } from "./materials";

/** The door's measurements (station coordinates). */
export const DOOR = {
  /** Each panel is half a disc of this radius; together they fill the doorway. */
  radius: 0.74,
  /** The panels' centre plane, just inside the hatch's rim. */
  z: 2.895,
  thickness: 0.03,
  /** Half the gap between the closed panels (a fine seam down the middle). */
  seam: 0.003,
  /** How far each panel slides out when fully open (its flat edge clears the doorway). */
  travel: 0.76,
  /** The doorway mask's plane: just behind the panels, so closed panels hide it. */
  maskZ: 2.865,
  /** The frame the panels slide into: half width and height, depth, corner radius. */
  frame: { halfWidth: 1.56, halfHeight: 0.8, back: 2.86, depth: 0.14, corner: 0.3, hole: 0.75 },
} as const;

/** Draw order: the outside first (0), then the mask, the depth reset, and the inside. */
export const DOORWAY_ORDER = { mask: 1, depthReset: 2, inside: 3 } as const;

/** One panel: `edge` is the x of its flat edge, `side` the way it slides open (-1 left, +1 right). */
export type PanelPlace = { side: -1 | 1; edge: number };

/** Where the two panels sit when the door is `amount` open (0 closed to 1 open). */
export function panelLayout(amount: number): PanelPlace[] {
  const a = Number.isNaN(amount) ? 0 : Math.min(1, Math.max(0, amount));
  const out = DOOR.seam + a * DOOR.travel;
  return [
    { side: -1, edge: -out },
    { side: 1, edge: out },
  ];
}

export type HatchDoor = {
  group: THREE.Group;
  /** The two panels, in panelLayout's order. */
  panels: THREE.Mesh[];
  /** Move the panels to `amount` open (0 closed to 1 open). */
  update(amount: number): void;
  /** The doorway mask (and the clear behind it): shown only while the inside shows through. */
  doorway: THREE.Mesh;
};

/** Half a disc with its flat edge on x = 0, bulging toward `side`, `thickness` deep. */
function halfDisc(side: -1 | 1): THREE.ExtrudeGeometry {
  const r = DOOR.radius;
  const shape = new THREE.Shape();
  shape.moveTo(0, -r);
  if (side > 0) shape.absarc(0, 0, r, -Math.PI / 2, Math.PI / 2, false);
  else shape.absarc(0, 0, r, -Math.PI / 2, (-3 * Math.PI) / 2, true);
  shape.lineTo(0, -r);
  const g = new THREE.ExtrudeGeometry(shape, {
    depth: DOOR.thickness,
    bevelEnabled: false,
    curveSegments: 24,
  });
  g.translate(0, 0, -DOOR.thickness / 2);
  return g;
}

/** The frame round the hatch's mouth: a rounded slab with a round hole, hollow enough to hide the open panels. */
function frameGeometry(): THREE.ExtrudeGeometry {
  const { halfWidth: w, halfHeight: h, corner: c, depth, hole } = DOOR.frame;
  const s = new THREE.Shape();
  s.moveTo(-w + c, -h);
  s.lineTo(w - c, -h);
  s.quadraticCurveTo(w, -h, w, -h + c);
  s.lineTo(w, h - c);
  s.quadraticCurveTo(w, h, w - c, h);
  s.lineTo(-w + c, h);
  s.quadraticCurveTo(-w, h, -w, h - c);
  s.lineTo(-w, -h + c);
  s.quadraticCurveTo(-w, -h, -w + c, -h);
  const opening = new THREE.Path();
  opening.absarc(0, 0, hole, 0, Math.PI * 2, true);
  s.holes.push(opening);
  return new THREE.ExtrudeGeometry(s, { depth, bevelEnabled: false, curveSegments: 40 });
}

/**
 * Clears the opening (only where the mask marked it) to what's behind the station
 * from inside: empty space, black (the scene's background) and as far away as can
 * be, so the sky still draws there, as it does when the camera is inside.
 */
const DEPTH_RESET_VERTEX = /* glsl */ `
void main() {
  vec4 p = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  p.z = p.w * 0.99999; // never cut by the near plane
  gl_Position = p;
}`;
const DEPTH_RESET_FRAGMENT = /* glsl */ `
void main() {
  gl_FragDepth = 1.0;
  gl_FragColor = vec4(0.0, 0.0, 0.0, 1.0);
}`;

export function createHatchDoor(kit: Kit): HatchDoor {
  const group = new THREE.Group();
  group.name = "hatch door";

  const panelMat = kit.keep(
    new THREE.MeshStandardMaterial({ color: 0x9aa7c4, roughness: 0.45, metalness: 0.55 }),
  );
  const panels = panelLayout(0).map(({ side }) => {
    const m = new THREE.Mesh(kit.keep(halfDisc(side)), panelMat);
    m.position.z = DOOR.z;
    m.castShadow = true;
    m.receiveShadow = true;
    group.add(m);
    return m;
  });

  const frame = new THREE.Mesh(kit.keep(frameGeometry()), kit.mats.hull);
  frame.position.z = DOOR.frame.back;
  frame.castShadow = true;
  frame.receiveShadow = true;
  group.add(frame);

  // The doorway mask: marks the visible opening in the stencil (no colour, no depth),
  // so the inside draws there only. Panels, rim and glow ring in front of it hide it.
  const discGeo = kit.keep(new THREE.CircleGeometry(DOOR.radius, 48));
  const doorway = new THREE.Mesh(
    discGeo,
    kit.keep(
      new THREE.MeshBasicMaterial({
        colorWrite: false,
        depthWrite: false,
        stencilWrite: true,
        stencilRef: 1,
        stencilFunc: THREE.AlwaysStencilFunc,
        stencilZPass: THREE.ReplaceStencilOp,
      }),
    ),
  );
  doorway.position.z = DOOR.maskZ;
  doorway.renderOrder = DOORWAY_ORDER.mask;
  // Then, inside the marked opening only, clear the hull behind the hatch away (to
  // black, at the far depth) so it can't hide the inside.
  const depthReset = new THREE.Mesh(
    discGeo,
    kit.keep(
      new THREE.ShaderMaterial({
        vertexShader: DEPTH_RESET_VERTEX,
        fragmentShader: DEPTH_RESET_FRAGMENT,
        depthWrite: true,
        depthFunc: THREE.AlwaysDepth,
        stencilWrite: true,
        stencilRef: 1,
        stencilFunc: THREE.EqualStencilFunc,
      }),
    ),
  );
  depthReset.renderOrder = DOORWAY_ORDER.depthReset;
  doorway.add(depthReset);
  for (const m of [doorway, depthReset]) m.raycast = () => {};
  doorway.visible = false;
  group.add(doorway);

  return {
    group,
    panels,
    doorway,
    update(amount) {
      panelLayout(amount).forEach((p, i) => (panels[i]!.position.x = p.edge));
    },
  };
}

const STENCIL_KEYS = [
  "stencilWrite",
  "stencilFunc",
  "stencilRef",
  "stencilFuncMask",
  "stencilWriteMask",
  "stencilFail",
  "stencilZFail",
  "stencilZPass",
] as const;
type Stencil = Pick<THREE.Material, (typeof STENCIL_KEYS)[number]>;
type Hook = THREE.Object3D["onBeforeRender"];

/**
 * Lets everything under a root draw only inside the doorway mask (and after it),
 * while `set(root, true)` is called each frame; `set(root, false)` puts every
 * object back as it was. Done per object, just around its own draw, because the
 * inside shares some materials with the outside, which must keep drawing normally.
 */
export function createDoorwayView() {
  const touched = new Map<THREE.Object3D, { order: number; before: Hook; after: Hook }>();
  let held: { material: THREE.Material; was: Stencil } | null = null;

  const restrict = (material: THREE.Material) => {
    const was = {} as Stencil;
    for (const k of STENCIL_KEYS) (was as Record<string, unknown>)[k] = material[k];
    held = { material, was };
    material.stencilWrite = true;
    material.stencilFunc = THREE.EqualStencilFunc;
    material.stencilRef = 1;
    material.stencilFuncMask = 0xff;
    material.stencilWriteMask = 0xff;
    material.stencilFail = THREE.KeepStencilOp;
    material.stencilZFail = THREE.KeepStencilOp;
    material.stencilZPass = THREE.KeepStencilOp;
  };
  const release = () => {
    if (held) Object.assign(held.material, held.was);
    held = null;
  };

  return {
    set(root: THREE.Object3D, on: boolean) {
      if (!on) {
        for (const [o, s] of touched) {
          o.renderOrder = s.order;
          o.onBeforeRender = s.before;
          o.onAfterRender = s.after;
        }
        touched.clear();
        return;
      }
      root.traverse((o) => {
        if (touched.has(o) || !("material" in o)) return;
        const saved = { order: o.renderOrder, before: o.onBeforeRender, after: o.onAfterRender };
        touched.set(o, saved);
        o.renderOrder = DOORWAY_ORDER.inside;
        o.onBeforeRender = function (renderer, scene, camera, geometry, material, group) {
          saved.before.call(this, renderer, scene, camera, geometry, material, group);
          restrict(material);
        };
        o.onAfterRender = function (renderer, scene, camera, geometry, material, group) {
          release();
          saved.after.call(this, renderer, scene, camera, geometry, material, group);
        };
      });
    },
  };
}
