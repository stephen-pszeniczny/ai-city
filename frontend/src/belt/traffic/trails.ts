// An instanced fire-and-smoke trail for the rockets. Fire is a short additive
// orange-to-white core at the nozzle; smoke is a soft grey puff that grows and
// fades. One InstancedMesh draws every particle of every rocket: slots are pooled
// (the oldest is reused when full), nothing is allocated while it runs, and the
// slot logic lives in TrailPool so it can be tested without a GPU.
import * as THREE from "three";

import type { Kit } from "../materials.ts";
import { LOOK } from "../look.ts";
import { qualityPreset } from "../quality.ts";

type Vec3 = { x: number; y: number; z: number };

const FIRE = 0;
const SMOKE = 1;

/** The data rocket's colour as 0..1 channels, as written straight to the screen (the trail shader does no colour conversion). */
const DATA_RGB: [number, number, number] = [
  parseInt(LOOK.traffic.dataColor.slice(1, 3), 16) / 255,
  parseInt(LOOK.traffic.dataColor.slice(3, 5), 16) / 255,
  parseInt(LOOK.traffic.dataColor.slice(5, 7), 16) / 255,
];

export class TrailPool {
  readonly capacity: number;
  readonly px: Float32Array;
  readonly py: Float32Array;
  readonly pz: Float32Array;
  readonly vx: Float32Array;
  readonly vy: Float32Array;
  readonly vz: Float32Array;
  readonly age: Float32Array;
  readonly life: Float32Array;
  readonly size0: Float32Array;
  readonly size1: Float32Array;
  readonly kind: Uint8Array;
  readonly heat: Float32Array;
  /** 0 for a plain puff; up to 1 for a puff tinted toward the data rocket's colour. */
  readonly tone: Float32Array;
  /** Particles alive now. */
  live = 0;
  private seed = 1;

  constructor(capacity: number) {
    this.capacity = Math.max(1, Math.floor(capacity));
    const n = this.capacity;
    this.px = new Float32Array(n);
    this.py = new Float32Array(n);
    this.pz = new Float32Array(n);
    this.vx = new Float32Array(n);
    this.vy = new Float32Array(n);
    this.vz = new Float32Array(n);
    this.age = new Float32Array(n).fill(Infinity);
    this.life = new Float32Array(n);
    this.size0 = new Float32Array(n);
    this.size1 = new Float32Array(n);
    this.kind = new Uint8Array(n);
    this.heat = new Float32Array(n);
    this.tone = new Float32Array(n);
  }

  isLive(i: number): boolean {
    return this.age[i]! < this.life[i]!;
  }

  /** A free slot, or the oldest live one when every slot is taken. */
  private slot(): number {
    let oldest = 0;
    let oldestAge = -1;
    for (let i = 0; i < this.capacity; i++) {
      if (!this.isLive(i)) return i;
      if (this.age[i]! > oldestAge) {
        oldestAge = this.age[i]!;
        oldest = i;
      }
    }
    return oldest;
  }

  spawn(
    kind: number,
    x: number,
    y: number,
    z: number,
    vx: number,
    vy: number,
    vz: number,
    heat: number,
    life: number,
    size0: number,
    size1: number,
    tone = 0,
  ): void {
    const i = this.slot();
    if (!this.isLive(i)) this.live++;
    this.px[i] = x;
    this.py[i] = y;
    this.pz[i] = z;
    this.vx[i] = vx;
    this.vy[i] = vy;
    this.vz[i] = vz;
    this.age[i] = 0;
    this.life[i] = Math.min(life, LOOK.traffic.smokeLife);
    this.size0[i] = size0;
    this.size1[i] = size1;
    this.kind[i] = kind;
    this.heat[i] = heat;
    this.tone[i] = tone;
  }

  /** A small deterministic wobble in [-1, 1] (no Math.random in the hot path). */
  private jitter(): number {
    this.seed = (this.seed * 16807) % 2147483647;
    return (this.seed / 2147483647) * 2 - 1;
  }

  /** One fire core and one smoke puff at `at`, drifting along `back` (unit vector, away from the nose). */
  emit(at: Vec3, back: Vec3, heat: number, tone = 0): void {
    const h = Math.min(1, Math.max(0, heat));
    const t = LOOK.traffic;
    this.spawn(
      FIRE,
      at.x,
      at.y,
      at.z,
      back.x * t.fireSpeed,
      back.y * t.fireSpeed,
      back.z * t.fireSpeed,
      h,
      t.trailLife * t.fireShare,
      t.fireSize * (0.7 + 0.7 * h),
      t.fireSize * 0.18,
      tone,
    );
    const j = t.smokeWobble;
    this.spawn(
      SMOKE,
      at.x + back.x * 0.15,
      at.y + back.y * 0.15,
      at.z + back.z * 0.15,
      back.x * t.smokeSpeed + this.jitter() * j,
      back.y * t.smokeSpeed + this.jitter() * j,
      back.z * t.smokeSpeed + this.jitter() * j,
      h,
      t.smokeLife,
      t.smokeSize * 0.22,
      t.smokeSize,
      tone,
    );
  }

  update(dt: number): void {
    const max = LOOK.traffic.smokeLife;
    for (let i = 0; i < this.capacity; i++) {
      if (!this.isLive(i)) continue;
      const a = this.age[i]! + dt;
      this.age[i] = a;
      if (a >= this.life[i]! || a > max) {
        this.age[i] = Infinity;
        this.live--;
        continue;
      }
      this.px[i]! += this.vx[i]! * dt;
      this.py[i]! += this.vy[i]! * dt;
      this.pz[i]! += this.vz[i]! * dt;
    }
  }
}

const VERT = /* glsl */ `
  attribute vec4 aColor;
  varying vec4 vColor;
  varying vec2 vUv;
  void main() {
    vColor = aColor;
    vUv = position.xy * 2.0;
    // Billboard: take the instance's centre and scale, then offset in view space.
    vec4 centre = modelViewMatrix * instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0);
    float s = length(instanceMatrix[0].xyz);
    centre.xy += position.xy * s;
    gl_Position = projectionMatrix * centre;
  }
`;
// Colour is premultiplied: fire writes alpha 0 (it adds light), smoke writes its
// alpha (it covers). One blend mode, (1, 1 - srcAlpha), draws both.
const FRAG = /* glsl */ `
  varying vec4 vColor;
  varying vec2 vUv;
  void main() {
    float d = length(vUv);
    float f = smoothstep(1.0, 0.0, d);
    f *= f;
    gl_FragColor = vColor * f;
  }
`;

export function createTrails(capacity: number, kit: Kit) {
  const n = Math.max(1, Math.round(capacity * qualityPreset(LOOK.quality.level).particleScale));
  const pool = new TrailPool(n);
  const geometry = kit.keep(new THREE.PlaneGeometry(1, 1));
  const colors = new Float32Array(n * 4);
  geometry.setAttribute("aColor", new THREE.InstancedBufferAttribute(colors, 4));
  const material = kit.keep(
    new THREE.ShaderMaterial({
      vertexShader: VERT,
      fragmentShader: FRAG,
      transparent: true,
      depthWrite: false,
      toneMapped: false,
      blending: THREE.CustomBlending,
      blendEquation: THREE.AddEquation,
      blendSrc: THREE.OneFactor,
      blendDst: THREE.OneMinusSrcAlphaFactor,
    }),
  );
  const mesh = new THREE.InstancedMesh(geometry, material, n);
  mesh.name = "rocketTrails";
  mesh.frustumCulled = false;
  mesh.raycast = () => {};
  mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  const m = mesh.instanceMatrix.array as Float32Array;
  const colorAttr = geometry.getAttribute("aColor") as THREE.InstancedBufferAttribute;
  colorAttr.setUsage(THREE.DynamicDrawUsage);

  const fireBright = LOOK.traffic.fireBrightness * qualityPreset(LOOK.quality.level).effectScale;
  const write = () => {
    for (let i = 0; i < n; i++) {
      const o = i * 16;
      let s = 0;
      let r = 0;
      let g = 0;
      let b = 0;
      let a = 0;
      if (pool.isLive(i)) {
        const k = pool.age[i]! / pool.life[i]!;
        s = pool.size0[i]! + (pool.size1[i]! - pool.size0[i]!) * k;
        if (pool.kind[i]! === FIRE) {
          // Orange at the edge of the flame, white-hot near the nozzle.
          const hot = (1 - k) * (0.5 + 0.5 * pool.heat[i]!);
          const bright = fireBright * (1 - k) * (0.4 + 0.6 * pool.heat[i]!);
          r = bright;
          g = bright * (0.45 + 0.5 * hot);
          b = bright * (0.12 + 0.7 * hot);
          const tone = pool.tone[i]!;
          if (tone > 0) {
            // A data rocket's flame: its colour at the edge, white-hot near the nozzle.
            const c = Math.min(1, tone);
            // Only half as white as the plain flame, so it reads cyan right from the nozzle.
            const w = hot * 0.5;
            r += (bright * (DATA_RGB[0] * (1 - w) + w) - r) * c;
            g += (bright * (DATA_RGB[1] * (1 - w) + w) - g) * c;
            b += (bright * (DATA_RGB[2] * (1 - w) + w) - b) * c;
          }
        } else {
          // Grey puff: fades in fast, then out; premultiplied by its alpha.
          a = LOOK.traffic.smokeAlpha * Math.min(1, k * 8) * (1 - k) * (1 - k);
          r = g = 0.62 * a;
          b = 0.66 * a;
          const tone = pool.tone[i]!;
          if (tone > 0) {
            // A faint cyan smoke behind a data rocket.
            const c = Math.min(1, tone);
            r += (0.5 * DATA_RGB[0] * a - r) * c;
            g += (0.8 * DATA_RGB[1] * a - g) * c;
            b += (0.85 * DATA_RGB[2] * a - b) * c;
          }
        }
      }
      m[o] = s;
      m[o + 5] = s;
      m[o + 10] = s;
      m[o + 12] = pool.px[i]!;
      m[o + 13] = pool.py[i]!;
      m[o + 14] = pool.pz[i]!;
      m[o + 15] = 1;
      colors[i * 4] = r;
      colors[i * 4 + 1] = g;
      colors[i * 4 + 2] = b;
      colors[i * 4 + 3] = a;
    }
    mesh.instanceMatrix.needsUpdate = true;
    colorAttr.needsUpdate = true;
  };
  write();

  return {
    mesh,
    emit(at: Vec3, back: Vec3, heat: number, tone = 0) {
      pool.emit(at, back, heat, tone);
    },
    update(dt: number) {
      pool.update(dt);
      write();
    },
    dispose() {
      geometry.dispose();
      material.dispose();
      mesh.dispose();
    },
  };
}
