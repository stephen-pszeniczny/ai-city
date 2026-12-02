// The asteroid belt between the big asteroids: hundreds of small tumbling
// rocks and a band of glowing dust, all orbiting with the buildings.
import * as THREE from "three";

import { noiseTexture } from "./noise";
import { pebbleGeometry } from "./rock";
import { ASTEROIDS, ORBIT_R } from "./orbit";
import {
  GLOW_COLOURS,
  STONE_COLOURS,
  activeGlowColours,
  rockPlacement,
  rockSpecs,
} from "./rockVariety";
import { LOOK } from "../look";
import { qualityPreset } from "../quality";

type Rock = {
  a: number;
  r: number;
  y: number;
  s: number;
  spin: THREE.Vector3;
  sp: number;
  rot: number;
  /** The instanced mesh this rock lives in and its slot there. */
  mesh: THREE.InstancedMesh;
  slot: number;
  /** Glowing rocks only: brightness and pulse offset. */
  glow: number;
  phase: number;
};

export type Belt = {
  group: THREE.Group;
  update(t: number, speed: number): void;
  dispose(): void;
};

export function createBelt(
  count = Math.round(LOOK.belt.rocks * qualityPreset(LOOK.quality.level).particleScale),
): Belt {
  const group = new THREE.Group();
  const bump = noiseTexture(256, 10, 1.2);
  const SHAPES = Math.max(1, LOOK.belt.shapes);
  const specs = rockSpecs(count, 20261202, { shapes: SHAPES, glowShare: LOOK.belt.glowShare });
  // Eight pebble shapes (alternating smoother and more faceted), so the belt
  // doesn't look like copies of one stone.
  const rockGeos = Array.from({ length: SHAPES }, (_, k) =>
    pebbleGeometry(k * 2.9 + 1.7, k % 2 === 0 ? 2 : 1),
  );
  const rockMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    roughness: 0.95,
    metalness: 0.05,
    bumpMap: bump,
    bumpScale: 1.4,
    flatShading: true,
  });
  // Glowing rocks: one material and one instanced mesh per glow colour. The
  // instance colour carries each rock's slow pulse and scales the emissive too
  // (no lights).
  const glowMats = GLOW_COLOURS.map((hex) => {
    const mat = new THREE.MeshStandardMaterial({
      color: 0x4a4440,
      roughness: 0.85,
      metalness: 0.05,
      bumpMap: bump,
      bumpScale: 1.4,
      flatShading: true,
      emissive: new THREE.Color(hex),
      emissiveIntensity: 1.8,
    });
    mat.onBeforeCompile = (shader) => {
      const target = "vec3 totalEmissiveRadiance = emissive;";
      if (!shader.fragmentShader.includes(target)) {
        console.warn("belt: glow pulse patch target not found in the shader; rocks won't pulse");
        return;
      }
      shader.fragmentShader = shader.fragmentShader.replace(
        target,
        "vec3 totalEmissiveRadiance = emissive * vColor.rgb;",
      );
    };
    return mat;
  });
  const shapeCount = new Array<number>(SHAPES).fill(0);
  const glowCount = new Array<number>(GLOW_COLOURS.length).fill(0);
  for (const sp of specs) {
    if (sp.glow > 0) glowCount[sp.glowColour]!++;
    else shapeCount[sp.shape]!++;
  }
  const makeMesh = (geo: THREE.BufferGeometry, mat: THREE.Material, n: number) => {
    const m = new THREE.InstancedMesh(geo, mat, Math.max(1, n));
    m.count = n;
    m.frustumCulled = false; // instances move every frame
    group.add(m);
    return m;
  };
  const meshes = rockGeos.map((geo, k) => makeMesh(geo, rockMat, shapeCount[k]!));
  // A glow mesh with no rocks never gets an instance colour, so its patched
  // shader (which reads vColor) could not compile: only build the used ones.
  const glowByColour = new Map<number, THREE.InstancedMesh>();
  for (const k of activeGlowColours(glowCount)) {
    glowByColour.set(k, makeMesh(rockGeos[1 % SHAPES]!, glowMats[k]!, glowCount[k]!));
  }
  const glowMeshes = [...glowByColour.values()];
  const palette = STONE_COLOURS.map((h) => new THREE.Color(h));
  const tmpC = new THREE.Color();
  const fill = new Array<number>(SHAPES).fill(0);
  const glowFill = new Array<number>(GLOW_COLOURS.length).fill(0);
  const spots = rockPlacement(
    specs,
    ASTEROIDS.map((x) => x.angleDeg),
    20261202,
  );
  const rocks: Rock[] = specs.map((sp, i) => {
    const spot = spots[i]!;
    const glowing = sp.glow > 0;
    const mesh = glowing ? glowByColour.get(sp.glowColour)! : meshes[sp.shape]!;
    const slot = glowing ? glowFill[sp.glowColour]!++ : fill[sp.shape]!++;
    if (glowing) tmpC.setScalar(sp.glow);
    else tmpC.copy(palette[sp.colour]!).multiplyScalar(0.8 + Math.random() * 0.45);
    mesh.setColorAt(slot, tmpC); // also makes the colour buffer exist before the first draw
    const g = spot.spread;
    return {
      a: spot.angle,
      r: ORBIT_R + g * 5,
      y: (Math.random() - 0.5) * 1.6 * (1 - Math.abs(g) / 1.5),
      s: sp.size * LOOK.belt.sizeSpread,
      spin: new THREE.Vector3(Math.random(), Math.random(), Math.random()).normalize(),
      sp: sp.spin,
      rot: Math.random() * 6,
      mesh,
      slot,
      glow: sp.glow,
      phase: Math.random() * Math.PI * 2,
    };
  });

  const n = 5000;
  const pos = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) {
    const a = Math.random() * Math.PI * 2;
    const r = ORBIT_R + (Math.random() + Math.random() - 1) * 6;
    pos.set([Math.cos(a) * r, (Math.random() - 0.5) * 1.2, Math.sin(a) * r], i * 3);
  }
  const dustGeo = new THREE.BufferGeometry();
  dustGeo.setAttribute("position", new THREE.BufferAttribute(pos, 3));
  const dustMat = new THREE.PointsMaterial({
    color: 0x9fb4ff,
    size: 0.09,
    transparent: true,
    opacity: 0.55,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const dust = new THREE.Points(dustGeo, dustMat);
  group.add(dust);

  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const s = new THREE.Vector3();
  const p = new THREE.Vector3();
  const pulse = new THREE.Color();
  return {
    group,
    update(t, speed) {
      for (let i = 0; i < rocks.length; i++) {
        const d = rocks[i]!;
        const ang = d.a + t * speed;
        p.set(Math.cos(ang) * d.r, d.y, Math.sin(ang) * d.r);
        q.setFromAxisAngle(d.spin, d.rot + t * d.sp);
        s.setScalar(d.s);
        m.compose(p, q, s);
        d.mesh.setMatrixAt(d.slot, m);
        if (d.glow > 0) {
          // A slow pulse between dim and full, a different beat for every rock.
          const k = d.glow * (0.35 + 0.65 * (0.5 + 0.5 * Math.sin(t * 0.6 + d.phase)));
          pulse.setScalar(k);
          d.mesh.setColorAt(d.slot, pulse);
        }
      }
      meshes.forEach((x) => (x.instanceMatrix.needsUpdate = true));
      glowMeshes.forEach((x) => {
        x.instanceMatrix.needsUpdate = true;
        if (x.instanceColor) x.instanceColor.needsUpdate = true;
      });
      dust.rotation.y = t * speed;
    },
    dispose() {
      [bump, ...rockGeos, rockMat, ...glowMats, dustGeo, dustMat].forEach((d) => d.dispose());
      [...meshes, ...glowMeshes].forEach((x) => x.dispose());
    },
  };
}
