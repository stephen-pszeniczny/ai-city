// Everything inside the skills web's 3D canvas: the orbs, links, drifting particles and
// bloom, plus each frame's drift, hover lighting, labels, camera and level-up swell.
// Reproduces the approved mockup (skills-web-v4.html). All per-frame changes go straight
// into typed arrays and label elements, never through React state.
import { OrbitControls } from "@react-three/drei";
import { useFrame, useThree } from "@react-three/fiber";
import { useEffect, useMemo, useRef, type ComponentRef, type RefObject } from "react";
import * as THREE from "three";
import { EffectComposer } from "three/examples/jsm/postprocessing/EffectComposer.js";
import { OutputPass } from "three/examples/jsm/postprocessing/OutputPass.js";
import { RenderPass } from "three/examples/jsm/postprocessing/RenderPass.js";
import { UnrealBloomPass } from "three/examples/jsm/postprocessing/UnrealBloomPass.js";

import { linkColour } from "./colours.ts";
import { MAX_DISTANCE, MIN_DISTANCE, fitDistance } from "./fit.ts";
import type { Scene, SceneNode } from "./graph.ts";
import { IDLE, dimTarget, labelOpacity, linkAlpha } from "./hover.ts";
import { random } from "./layout.ts";
import { SWELL_AFTER, bloomScale, flowLinks, pickNode, swell } from "./motion.ts";
import { LINK_FRAGMENT, LINK_VERTEX, NODE_FRAGMENT, NODE_VERTEX } from "./shaders.ts";

/** The node to fly to; `nonce` changes to fly there again. */
export interface Pick {
  id: string;
  nonce: number;
}

/** The page elements that name orbs, moved by the frame loop. */
export interface LabelRefs {
  fixed: Map<number, HTMLDivElement>; // orbs with a label of their own
  hover: HTMLDivElement | null; // names any other orb under the pointer
  hoverText: (i: number) => string;
}

const START = new THREE.Vector3(80, 170, 560).normalize(); // the mockup's viewpoint
const STILL_T = 101.25; // Reduced Motion's frozen clock: everything built, Next at its brightest
const DRIFT = 1.6;
const CLICK_SLOP = 4; // pixels

interface Props {
  scene: Scene;
  home: Float32Array;
  labels: RefObject<LabelRefs>;
  clock: RefObject<number | null>; // when the web first opened
  swellDueNow: boolean;
  onSwellStart: () => void;
  selected: Pick | null;
  onSelect: (id: string | null) => void;
  reduceMotion: boolean;
}

export function WebScene(props: Props) {
  const { scene, home, labels, clock, reduceMotion, selected } = props;
  const gl = useThree((s) => s.gl);
  const stage = useThree((s) => s.scene);
  const camera = useThree((s) => s.camera);
  const size = useThree((s) => s.size);
  const dpr = useThree((s) => s.viewport.dpr);
  const controls = useRef<ComponentRef<typeof OrbitControls>>(null);

  // In development, React's StrictMode fakes an unmount but keeps these three memos, so
  // web, dust and post are disposed and then used again. That is safe: three allocates
  // their GPU memory afresh the next time they are drawn.
  const web = useMemo(() => buildObjects(scene, home), [scene, home]);
  useEffect(() => () => web.dispose(), [web]);

  const dust = useMemo(buildDust, []);
  useEffect(
    () => () => {
      dust.geometry.dispose();
      dust.material.dispose();
    },
    [dust],
  );

  const post = useMemo(() => {
    const composer = new EffectComposer(gl);
    const render = new RenderPass(stage, camera);
    const bloom = new UnrealBloomPass(new THREE.Vector2(1, 1), 0.7, 0.45, 0.3);
    // The composer sizes each pass in device pixels; the glow is worked out larger on a
    // small screen (bloomScale) so the orbs stay sharp, as in the mockup.
    const sizeBloom = bloom.setSize.bind(bloom);
    bloom.setSize = (width: number, height: number) => {
      const k = bloomScale(height / gl.getPixelRatio());
      sizeBloom(Math.round(width * k), Math.round(height * k));
    };
    const output = new OutputPass();
    composer.addPass(render);
    composer.addPass(bloom);
    composer.addPass(output);
    return { composer, bloom, output };
  }, [gl, stage, camera]);
  useEffect(
    () => () => {
      // The composer doesn't free its passes' own memory.
      post.bloom.dispose();
      post.output.dispose();
      post.composer.dispose();
    },
    [post],
  );
  useEffect(() => {
    post.composer.setPixelRatio(gl.getPixelRatio());
    post.composer.setSize(size.width, size.height);
    web.nodeMaterial.uniforms.uScale!.value = size.height / 900;
  }, [gl, post, web, size.width, size.height, dpr]);

  // The pointer, in the canvas's own pixels (not the screen's: the computer zooms in
  // with a CSS scale).
  const pointer = useRef({ x: -999, y: -999 });
  const hovered = useRef(-1);
  const screen = useRef(new Float32Array(0));
  const sizes = useRef<Float32Array>(web.sizes);
  sizes.current = web.sizes;
  const select = useRef(props.onSelect);
  select.current = props.onSelect;
  const ids = useRef(scene.nodes);
  ids.current = scene.nodes;

  useEffect(() => {
    const el = gl.domElement;
    const local = (e: PointerEvent) => {
      const r = el.getBoundingClientRect();
      return {
        x: ((e.clientX - r.left) * el.clientWidth) / r.width,
        y: ((e.clientY - r.top) * el.clientHeight) / r.height,
      };
    };
    let down: { x: number; y: number } | null = null;
    const move = (e: PointerEvent) => {
      pointer.current = local(e);
    };
    const leave = () => {
      pointer.current = { x: -999, y: -999 };
    };
    const press = (e: PointerEvent) => {
      down = { x: e.clientX, y: e.clientY };
    };
    const release = (e: PointerEvent) => {
      if (!down || Math.hypot(e.clientX - down.x, e.clientY - down.y) > CLICK_SLOP) return;
      const at = local(e);
      const i = pickNode(screen.current, sizes.current, at.x, at.y);
      select.current(i >= 0 ? ids.current[i]!.id : null);
    };
    el.addEventListener("pointermove", move);
    el.addEventListener("pointerleave", leave);
    el.addEventListener("pointerdown", press);
    el.addEventListener("pointerup", release);
    return () => {
      el.removeEventListener("pointermove", move);
      el.removeEventListener("pointerleave", leave);
      el.removeEventListener("pointerdown", press);
      el.removeEventListener("pointerup", release);
      el.style.cursor = "";
    };
  }, [gl]);

  // Fly to the selected node. The camera keeps its angle and closes in.
  const goal = useRef<{ target: THREE.Vector3; camera: THREE.Vector3 } | null>(null);
  const selectedIndex = selected ? scene.nodes.findIndex((n) => n.id === selected.id) : -1;
  // The pick this web opened with (say, when it moves to the full view) doesn't fly:
  // opening shows the whole web, with that node's panel still open.
  const openedWith = useRef(selected?.nonce);
  useEffect(() => {
    const c = controls.current;
    if (!selected || selectedIndex < 0 || !c || selected.nonce === openedWith.current) return;
    c.autoRotate = false; // stays off once the owner starts exploring
    const target = new THREE.Vector3().fromArray(home, selectedIndex * 3);
    const away = camera.position.clone().sub(c.target).normalize();
    const distance = scene.nodes[selectedIndex]!.kind === "evidence" ? 150 : 230;
    const position = target.clone().add(away.multiplyScalar(distance));
    if (reduceMotion) {
      c.target.copy(target);
      camera.position.copy(position);
    } else {
      goal.current = { target, camera: position };
    }
    // Only a new pick flies; a data refresh must not move the camera.
  }, [selected?.id, selected?.nonce]);

  const placed = useRef(false);
  const swellStarted = useRef(false);
  const swellOver = useRef(false);
  const scratch = useRef(new THREE.Vector3());

  useFrame(() => {
    const { nodes } = scene;
    const width = gl.domElement.clientWidth;
    const height = gl.domElement.clientHeight;
    if (!placed.current && width > 0 && height > 0) {
      // Once only, so a resize never undoes the owner's zoom.
      placed.current = true;
      const perspective = camera as THREE.PerspectiveCamera;
      camera.position
        .copy(START)
        .multiplyScalar(fitDistance(home, perspective.fov, width / height));
      controls.current?.update();
    }

    clock.current ??= performance.now();
    const t = reduceMotion ? STILL_T : (performance.now() - clock.current) / 1000;
    web.nodeMaterial.uniforms.uTime!.value = t;
    web.linkMaterial.uniforms.uTime!.value = t;

    // The level-up swell: grown and new skills settle at their new size.
    if (props.swellDueNow && !swellStarted.current && (reduceMotion || t >= SWELL_AFTER)) {
      swellStarted.current = true;
      if (reduceMotion) swellOver.current = true;
      props.onSwellStart();
    }
    const swelling = props.swellDueNow && !swellOver.current && !reduceMotion;
    let allDone = true;

    // Drift gently around the settled layout.
    const drift = reduceMotion ? 0 : DRIFT;
    const P = web.positions;
    for (let i = 0; i < nodes.length; i++) {
      let x = home[i * 3]! + Math.sin(t * 0.21 + i) * drift;
      let y = home[i * 3 + 1]! + Math.cos(t * 0.17 + i * 1.3) * drift;
      let z = home[i * 3 + 2]! + Math.sin(t * 0.19 + i * 0.7) * drift;
      const rise = swelling ? web.swells.get(i) : undefined;
      if (rise) {
        const step = swell(rise.from, nodes[i]!.size, t);
        web.sizes[i] = step.size;
        if (!step.done) allDone = false;
        if (rise.pulledFrom !== null) {
          // A new skill is pulled into place from its category's hub.
          const hub = rise.pulledFrom * 3;
          x = home[hub]! + (x - home[hub]!) * step.ease;
          y = home[hub + 1]! + (y - home[hub + 1]!) * step.ease;
          z = home[hub + 2]! + (z - home[hub + 2]!) * step.ease;
        }
      }
      P[i * 3] = x;
      P[i * 3 + 1] = y;
      P[i * 3 + 2] = z;
    }
    if (swelling) {
      web.sizeAttribute.needsUpdate = true;
      if (allDone && t >= SWELL_AFTER) swellOver.current = true;
    }
    web.positionAttribute.needsUpdate = true;

    scene.links.forEach(({ a, b }, i) => {
      web.linkPositions.set(P.subarray(a * 3, a * 3 + 3), i * 6);
      web.linkPositions.set(P.subarray(b * 3, b * 3 + 3), i * 6 + 3);
    });
    web.linkPositionAttribute.needsUpdate = true;

    web.flow.visible = !reduceMotion;
    if (!reduceMotion) {
      web.streams.forEach(([from, to], i) => {
        for (let k = 0; k < 2; k++) {
          const index = i * 2 + k;
          const f = (web.phases[index]! + t * 0.12) % 1;
          for (let axis = 0; axis < 3; axis++) {
            const start = P[from * 3 + axis]!;
            web.flowPositions[index * 3 + axis] = start + (P[to * 3 + axis]! - start) * f;
          }
        }
      });
      web.flowPositionAttribute.needsUpdate = true;
    }

    // Camera ease to the selection.
    const c = controls.current;
    if (goal.current && c) {
      c.target.lerp(goal.current.target, 0.06);
      camera.position.lerp(goal.current.camera, 0.06);
      if (camera.position.distanceTo(goal.current.camera) < 1) goal.current = null;
    }

    // Where each orb is on screen, then the one under the pointer.
    if (screen.current.length !== nodes.length * 2) {
      screen.current = new Float32Array(nodes.length * 2);
    }
    camera.updateMatrixWorld();
    const v = scratch.current;
    for (let i = 0; i < nodes.length; i++) {
      v.fromArray(P, i * 3).project(camera);
      const behind = v.z > 1;
      screen.current[i * 2] = behind ? Number.NaN : (v.x * 0.5 + 0.5) * width;
      screen.current[i * 2 + 1] = behind ? Number.NaN : (-v.y * 0.5 + 0.5) * height;
    }
    const hover = pickNode(screen.current, web.sizes, pointer.current.x, pointer.current.y);
    if (hover !== hovered.current) {
      hovered.current = hover;
      gl.domElement.style.cursor = hover >= 0 ? "pointer" : "grab";
    }
    const lit = hover >= 0 ? hover : selectedIndex;

    const ease = reduceMotion ? 1 : 0.12;
    for (let i = 0; i < nodes.length; i++) {
      web.dims[i] = web.dims[i]! + (dimTarget(scene, i, lit) - web.dims[i]!) * ease;
    }
    web.dimAttribute.needsUpdate = true;
    for (let i = 0; i < scene.links.length; i++) {
      web.linkAlphas[i * 2] = web.linkAlphas[i * 2 + 1] = linkAlpha(scene, i, lit);
    }
    web.linkAlphaAttribute.needsUpdate = true;

    moveLabels(labels.current, scene, screen.current, P, camera, height, lit, hover, t);
    post.composer.render();
  }, 1); // priority 1: this draws the frame itself, through the bloom

  return (
    <>
      <color attach="background" args={["#03050a"]} />
      <fogExp2 attach="fog" args={["#020306", 0.0011]} />
      <primitive object={dust.points} />
      <primitive object={web.points} />
      <primitive object={web.lines} />
      <primitive object={web.flow} />
      <OrbitControls
        ref={controls}
        enableDamping={!reduceMotion}
        dampingFactor={0.06}
        autoRotate={!reduceMotion}
        autoRotateSpeed={0.22}
        minDistance={MIN_DISTANCE}
        maxDistance={MAX_DISTANCE}
        onStart={() => {
          goal.current = null; // the owner's drag or zoom wins over a flight
        }}
      />
    </>
  );
}

function moveLabels(
  labels: LabelRefs | null,
  scene: Scene,
  screen: Float32Array,
  P: Float32Array,
  camera: THREE.Camera,
  height: number,
  lit: number,
  hover: number,
  t: number,
) {
  if (!labels) return;
  const at = new THREE.Vector3();
  labels.fixed.forEach((el, i) => {
    const n = scene.nodes[i];
    if (!n) return;
    const x = screen[i * 2]!;
    const y = screen[i * 2 + 1]!;
    const distance = camera.position.distanceTo(at.fromArray(P, i * 3));
    const built = THREE.MathUtils.smoothstep(t, n.born + 0.3, n.born + 0.9);
    const opacity = Number.isNaN(x) ? 0 : labelOpacity(scene, i, lit) * built;
    el.style.opacity = opacity.toFixed(2);
    if (!Number.isNaN(x)) {
      // Above the orb, so the pointer resting on it never covers its name.
      const above = n.size * 0.42 * (1250 / distance) * (height / 900) + 4;
      el.style.transform = `translate(${x}px, ${y - above}px) translate(-50%, -100%)`;
    }
  });
  const el = labels.hover;
  if (!el) return;
  if (hover >= 0 && !labels.fixed.has(hover)) {
    const text = labels.hoverText(hover);
    if (el.textContent !== text) el.textContent = text;
    el.style.opacity = "1";
    el.style.transform = `translate(${screen[hover * 2]!}px, ${screen[hover * 2 + 1]! - 14}px) translate(-50%, -100%)`;
  } else {
    el.style.opacity = "0";
  }
}

/** Faint deep-space dust, far behind the web. */
function buildDust() {
  const rnd = random(19);
  const count = 2600;
  const positions = new Float32Array(count * 3);
  const v = new THREE.Vector3();
  for (let i = 0; i < count; i++) {
    v.set(rnd() - 0.5, rnd() - 0.5, rnd() - 0.5)
      .normalize()
      .multiplyScalar(900 + rnd() * 1600);
    v.toArray(positions, i * 3);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.BufferAttribute(positions, 3));
  const material = new THREE.PointsMaterial({
    color: 0x8090b0,
    size: 1.3,
    sizeAttenuation: false,
    transparent: true,
    opacity: 0.35,
    depthWrite: false,
  });
  return { geometry, material, points: new THREE.Points(geometry, material) };
}

/** How a grown or new skill swells; `pulledFrom` is its hub's index for a new one. */
interface Rise {
  from: number;
  pulledFrom: number | null;
}

function riseOf(scene: Scene, n: SceneNode): Rise | null {
  const s = n.src;
  if (s.kind !== "skill" || !(s.grew || s.new)) return null;
  if (!s.new) return { from: 4 + 6 * (s.level - 1), pulledFrom: null };
  const hub = scene.nodes.findIndex((h) => h.kind === "hub" && h.category === n.category);
  return { from: 0, pulledFrom: hub >= 0 ? hub : null };
}

function buildObjects(scene: Scene, home: Float32Array) {
  const { nodes, links } = scene;
  const count = nodes.length;

  const swells = new Map<number, Rise>();
  nodes.forEach((n, i) => {
    const rise = riseOf(scene, n);
    if (rise) swells.set(i, rise);
  });

  const positions = Float32Array.from(home);
  const colours = new Float32Array(count * 3);
  const sizes = new Float32Array(count);
  const shades = new Float32Array(count);
  const dims = new Float32Array(count).fill(IDLE);
  const born = new Float32Array(count);
  nodes.forEach((n, i) => {
    colours.set(n.colour, i * 3);
    sizes[i] = n.size;
    shades[i] = n.shade;
    born[i] = n.born;
  });

  const attribute = (array: Float32Array, itemSize: number) =>
    new THREE.BufferAttribute(array, itemSize);
  const nodeGeometry = new THREE.BufferGeometry();
  const positionAttribute = attribute(positions, 3);
  const sizeAttribute = attribute(sizes, 1);
  const dimAttribute = attribute(dims, 1);
  nodeGeometry.setAttribute("position", positionAttribute);
  nodeGeometry.setAttribute("color", attribute(colours, 3));
  nodeGeometry.setAttribute("size", sizeAttribute);
  nodeGeometry.setAttribute("shade", attribute(shades, 1));
  nodeGeometry.setAttribute("dim", dimAttribute);
  nodeGeometry.setAttribute("born", attribute(born, 1));
  const nodeMaterial = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    vertexColors: true,
    uniforms: { uTime: { value: 0 }, uScale: { value: 1 } },
    vertexShader: NODE_VERTEX,
    fragmentShader: NODE_FRAGMENT,
  });

  const linkPositions = new Float32Array(links.length * 6);
  const linkColours = new Float32Array(links.length * 6);
  const linkAlphas = new Float32Array(links.length * 2);
  const linkBorn = new Float32Array(links.length * 2);
  links.forEach(({ a, b }, i) => {
    linkColours.set(linkColour(nodes[a]!.category), i * 6);
    linkColours.set(linkColour(nodes[b]!.category), i * 6 + 3);
    linkAlphas[i * 2] = linkAlphas[i * 2 + 1] = linkAlpha(scene, i, -1);
    linkBorn[i * 2] = linkBorn[i * 2 + 1] = Math.max(nodes[a]!.born, nodes[b]!.born);
  });
  const linkGeometry = new THREE.BufferGeometry();
  const linkPositionAttribute = attribute(linkPositions, 3);
  const linkAlphaAttribute = attribute(linkAlphas, 1);
  linkGeometry.setAttribute("position", linkPositionAttribute);
  linkGeometry.setAttribute("color", attribute(linkColours, 3));
  linkGeometry.setAttribute("alpha", linkAlphaAttribute);
  linkGeometry.setAttribute("born", attribute(linkBorn, 1));
  const linkMaterial = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    vertexColors: true,
    uniforms: { uTime: { value: 0 } },
    vertexShader: LINK_VERTEX,
    fragmentShader: LINK_FRAGMENT,
  });

  const streams = flowLinks(scene);
  const rnd = random(count + links.length + 1);
  const phases = Array.from({ length: streams.length * 2 }, () => rnd());
  const flowPositions = new Float32Array(streams.length * 6);
  const flowGeometry = new THREE.BufferGeometry();
  const flowPositionAttribute = attribute(flowPositions, 3);
  flowGeometry.setAttribute("position", flowPositionAttribute);
  const flowMaterial = new THREE.PointsMaterial({
    color: 0xcfe0ff,
    size: 1.6,
    transparent: true,
    opacity: 0.55,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });

  const points = new THREE.Points(nodeGeometry, nodeMaterial);
  const lines = new THREE.LineSegments(linkGeometry, linkMaterial);
  const flow = new THREE.Points(flowGeometry, flowMaterial);
  // Positions change every frame, so three's culling by their first bounds would be wrong.
  for (const object of [points, lines, flow]) object.frustumCulled = false;

  return {
    points,
    lines,
    flow,
    nodeMaterial,
    linkMaterial,
    positions,
    positionAttribute,
    sizes,
    sizeAttribute,
    dims,
    dimAttribute,
    linkPositions,
    linkPositionAttribute,
    linkAlphas,
    linkAlphaAttribute,
    flowPositions,
    flowPositionAttribute,
    streams,
    phases,
    swells,
    dispose() {
      for (const geometry of [nodeGeometry, linkGeometry, flowGeometry]) geometry.dispose();
      for (const material of [nodeMaterial, linkMaterial, flowMaterial]) material.dispose();
    },
  };
}
