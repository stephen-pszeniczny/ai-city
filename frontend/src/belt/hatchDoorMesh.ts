// The station's hatch door, as seen from outside: two half-disc panels in the
// hatch's mouth that slide sideways into the hatch's wall, behind its rim (never
// along the hatch's axis, where the camera flies), and the doorway mask that lets the station's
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
  /** The hatch's wall: any part of a panel further out than this is inside the wall (not drawn). */
  wall: 0.75,
} as const;

/**
 * Draw order: the outside first (0), then the mask, the depth reset, and the inside
 * (each inside object's own order plus `inside`, so they keep their order among themselves).
 */
export const DOORWAY_ORDER = { mask: 1, depthReset: 2, inside: 10 } as const;

/** How far the right panel's flat edge is from the middle when the door is `amount` open (the left one mirrors it). */
export function panelEdge(amount: number): number {
  const a = Number.isNaN(amount) ? 0 : Math.min(1, Math.max(0, amount));
  return DOOR.seam + a * DOOR.travel;
}

/**
 * How lit the hatch's outside glow ring is (0 to 1) for a camera at `cameraZ`: full from
 * z 4.2 out, gone by z 3.3, smooth between. The ring stays drawn while the outside
 * model is still shown, so it must be gone before the camera crosses its plane.
 * `axisDistance` is how far the camera is from the hatch's axis: only a camera near the
 * axis fades the ring (a side or rear view stays fully lit); omitted means on the axis.
 */
export const RING_FADE_RADIUS = 3;
export function hatchRingFade(cameraZ: number, axisDistance = 0): number {
  if (Number.isNaN(cameraZ) || axisDistance > RING_FADE_RADIUS) return 1;
  const t = Math.min(1, Math.max(0, (cameraZ - 3.3) / (4.2 - 3.3)));
  return t * t * (3 - 2 * t);
}

/** One panel: `edge` is the x of its flat edge, `side` the way it slides open (-1 left, +1 right). */
export type PanelPlace = { side: -1 | 1; edge: number };

/** Where the two panels sit when the door is `amount` open (0 closed to 1 open). */
export function panelLayout(amount: number): PanelPlace[] {
  const out = panelEdge(amount);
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
export function halfDisc(side: -1 | 1): THREE.ExtrudeGeometry {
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

  // Each panel's material hides whatever part of it has slid into the hatch's wall,
  // so an opening panel disappears behind the rim (its own offset, kept in a uniform).
  const offsets: { value: number }[] = [];
  const panels = panelLayout(0).map(({ side }) => {
    const offset = { value: 0 };
    offsets.push(offset);
    const mat = kit.keep(
      new THREE.MeshStandardMaterial({ color: 0x9aa7c4, roughness: 0.45, metalness: 0.55 }),
    );
    mat.onBeforeCompile = (shader) => {
      shader.uniforms.uDoorOffset = offset;
      shader.vertexShader = shader.vertexShader
        .replace(
          "#include <common>",
          "#include <common>\nuniform float uDoorOffset;\nvarying vec2 vDoorXY;",
        )
        .replace(
          "#include <begin_vertex>",
          "#include <begin_vertex>\nvDoorXY = position.xy + vec2(uDoorOffset, 0.0);",
        );
      shader.fragmentShader = shader.fragmentShader
        .replace("#include <common>", "#include <common>\nvarying vec2 vDoorXY;")
        .replace(
          "void main() {",
          `void main() {\n  if (dot(vDoorXY, vDoorXY) > ${(DOOR.wall * DOOR.wall).toFixed(4)}) discard;`,
        );
    };
    const m = new THREE.Mesh(kit.keep(halfDisc(side)), mat);
    m.position.z = DOOR.z;
    // No shadow: the shadow pass would draw the hidden part too.
    m.receiveShadow = true;
    group.add(m);
    return m;
  });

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
      const out = panelEdge(amount);
      panels[0]!.position.x = offsets[0]!.value = -out;
      panels[1]!.position.x = offsets[1]!.value = out;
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
 * from `set(root, true)` until `set(root, false)` puts every object back as it was
 * (both may be called every frame: only a change does any work). Done per object, just around its own draw, because the
 * inside shares some materials with the outside, which must keep drawing normally.
 */
export function createDoorwayView() {
  const touched = new Map<THREE.Object3D, { order: number; before: Hook; after: Hook }>();
  let held: { material: THREE.Material; was: Stencil } | null = null;
  let active = false;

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
      if (on === active) return;
      active = on;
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
        o.renderOrder = saved.order + DOORWAY_ORDER.inside;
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
