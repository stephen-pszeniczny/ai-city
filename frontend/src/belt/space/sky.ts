// The far sky: stars (twinkling), the Milky Way band, coloured nebulae and the sun.
import * as THREE from "three";

import { LOOK } from "../look";
import { qualityPreset } from "../quality";
import { paintNebula } from "./nebulaTexture";
import { softGlow } from "./noise";
import { SUN_DIR } from "./skyDirections";
import { nebulaClouds, nebulaPeakAlpha } from "./skyLayout";

export { SUN_DIR };

export type Sky = {
  /** Stars, Milky Way and nebulae: turns slowly as the station spins. */
  far: THREE.Group;
  /** The sun stays put (it lights the scene). */
  sun: THREE.Group;
  update(t: number): void;
  /** 0 day … 1 night: stars brighten and the sun fades out behind Earth. */
  setNight(amount: number): void;
  dispose(): void;
};

const DAY_STARS = 0.75;
/** Behind the planets (6500) and the sun, inside the stars (7000 and beyond). */
const NEBULA_RADIUS = 6800;
const NEBULA_SEED = 184;

export function createSky(pixelRatio: number): Sky {
  const far = new THREE.Group();
  const sun = new THREE.Group();
  const disposables: { dispose(): void }[] = [];
  const uniforms = {
    time: { value: 0 },
    bright: { value: DAY_STARS },
    pixelRatio: { value: pixelRatio },
  };

  const starField = (count: number, band: boolean): THREE.Points => {
    const pos = new Float32Array(count * 3);
    const col = new Float32Array(count * 3);
    const size = new Float32Array(count);
    const phase = new Float32Array(count);
    const bandNormal = new THREE.Vector3(0.35, 0.8, -0.48).normalize();
    const u = new THREE.Vector3(1, 0, 0).cross(bandNormal).normalize();
    const v = bandNormal.clone().cross(u);
    const p = new THREE.Vector3();
    for (let i = 0; i < count; i++) {
      if (band) {
        const a = Math.random() * Math.PI * 2;
        const off = (Math.random() + Math.random() + Math.random() - 1.5) * 0.18;
        p.copy(u)
          .multiplyScalar(Math.cos(a))
          .addScaledVector(v, Math.sin(a))
          .addScaledVector(bandNormal, off)
          .normalize();
      } else {
        p.set(Math.random() * 2 - 1, Math.random() * 2 - 1, Math.random() * 2 - 1).normalize();
      }
      const r = 7000 + Math.random() * 2500;
      pos.set([p.x * r, p.y * r, p.z * r], i * 3);
      const t = Math.random();
      const c = t < 0.15 ? [1.0, 0.82, 0.65] : t < 0.55 ? [1, 0.97, 0.94] : [0.75, 0.85, 1.0];
      const b = band
        ? 0.35 + Math.random() * 0.4
        : Math.random() < 0.03
          ? 2.4
          : 0.6 + Math.random() * 0.7;
      col.set([c[0]! * b, c[1]! * b, c[2]! * b], i * 3);
      size[i] = band ? 1.2 + Math.random() * 1.2 : b > 2 ? 4.5 : 1.4 + Math.random() * 2.2;
      phase[i] = Math.random();
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.BufferAttribute(pos, 3));
    g.setAttribute("color", new THREE.BufferAttribute(col, 3));
    g.setAttribute("size", new THREE.BufferAttribute(size, 1));
    g.setAttribute("phase", new THREE.BufferAttribute(phase, 1));
    const m = new THREE.ShaderMaterial({
      uniforms,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      vertexColors: true,
      vertexShader: `attribute float size; attribute float phase; uniform float time; uniform float bright; uniform float pixelRatio;
        varying vec3 vColor; varying float vA;
        void main(){ vec4 mv = modelViewMatrix * vec4(position, 1.0); gl_Position = projectionMatrix * mv;
          float tw = 0.7 + 0.3 * sin(time * (0.8 + phase * 2.5) + phase * 40.0);
          gl_PointSize = size * pixelRatio * (0.85 + 0.3 * tw); vColor = color; vA = tw * bright; }`,
      fragmentShader: `varying vec3 vColor; varying float vA;
        void main(){ float d = length(gl_PointCoord - 0.5); float a = pow(smoothstep(0.5, 0.0, d), 1.8); gl_FragColor = vec4(vColor * vA * a, a); }`,
    });
    disposables.push(g, m);
    return new THREE.Points(g, m);
  };
  far.add(starField(9000, false), starField(26000, true));

  // Nebulae: a few distinct clouds (shapes, hues and sizes from nebulaClouds), each one
  // canvas texture built once, stacked as a few flat additive layers on the far sky. They are
  // painted a little after the first frames so the scene appears straight away.
  const nebula = LOOK.space.nebula;
  const nebulaSpin: { group: THREE.Group; speed: number; base: number }[] = [];
  const fx = qualityPreset(LOOK.quality.level).effectScale;
  const texSize = Math.max(96, Math.round(288 * fx));
  const clouds = nebulaClouds(NEBULA_SEED);
  let nebulaBuilt = 0;
  let nebulaTimer = 0;
  let disposed = false;
  const buildCloud = () => {
    nebulaTimer = 0;
    if (disposed) return;
    const cloud = clouds[nebulaBuilt]!;
    const paint = paintNebula(
      { ...cloud, saturation: Math.min(0.9, cloud.saturation * nebula.colour) },
      nebulaBuilt,
      texSize,
    );
    const width = 2 * NEBULA_RADIUS * Math.tan(cloud.size / 2);
    const geo = new THREE.PlaneGeometry(width, width / cloud.elongation);
    const pivot = new THREE.Group();
    pivot.position.copy(cloud.dir).multiplyScalar(NEBULA_RADIUS);
    pivot.lookAt(0, 0, 0);
    const spin = new THREE.Group();
    spin.rotation.z = (cloud.hue * 7.7) % Math.PI;
    pivot.add(spin);
    disposables.push(paint.texture, geo);
    const alpha = (nebulaPeakAlpha(cloud) * nebula.brightness) / cloud.layers;
    for (let i = 0; i < cloud.layers; i++) {
      const m = new THREE.MeshBasicMaterial({
        map: paint.texture,
        transparent: true,
        opacity: alpha,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        side: THREE.DoubleSide,
        fog: false,
      });
      disposables.push(m);
      const layer = new THREE.Mesh(geo, m);
      const k = 1 - 0.12 * i;
      layer.scale.set((i % 2 ? -1 : 1) * k, ((i >> 1) % 2 ? -1 : 1) * k, 1);
      layer.position.z = i * 2;
      spin.add(layer);
    }
    const pos = new Float32Array(paint.stars.length * 3);
    const col = new Float32Array(paint.stars.length * 3);
    const tint = new THREE.Color().setHSL(cloud.hue / 360, 0.5, 0.82);
    paint.stars.forEach((st, i) => {
      pos.set([st.x * width, st.y * (width / cloud.elongation), 6], i * 3);
      col.set([tint.r * st.bright, tint.g * st.bright, tint.b * st.bright], i * 3);
    });
    const sg = new THREE.BufferGeometry();
    sg.setAttribute("position", new THREE.BufferAttribute(pos, 3));
    sg.setAttribute("color", new THREE.BufferAttribute(col, 3));
    const sm = new THREE.PointsMaterial({
      size: 3 * pixelRatio,
      sizeAttenuation: false,
      vertexColors: true,
      transparent: true,
      opacity: 0.9,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    disposables.push(sg, sm);
    spin.add(new THREE.Points(sg, sm));
    nebulaSpin.push({
      group: spin,
      speed: 0.0012 * (nebulaBuilt % 2 ? -1 : 1),
      base: spin.rotation.z,
    });
    far.add(pivot);
    nebulaBuilt++;
    if (nebulaBuilt < clouds.length) nebulaTimer = window.setTimeout(buildCloud, 30);
  };
  nebulaTimer = window.setTimeout(buildCloud, 90);

  const sunMats: [THREE.SpriteMaterial, number][] = [];
  const sunPos = SUN_DIR.clone().multiplyScalar(6000);
  const sprite = (k: THREE.Color, scale: number) => {
    const m = new THREE.SpriteMaterial({
      map: softGlow(),
      color: k,
      blending: THREE.AdditiveBlending,
      transparent: true,
      depthWrite: false,
    });
    disposables.push(m);
    sunMats.push([m, m.opacity]);
    const sp = new THREE.Sprite(m);
    sp.position.copy(sunPos);
    sp.scale.setScalar(scale);
    sun.add(sp);
  };
  sprite(new THREE.Color(1, 0.96, 0.9).multiplyScalar(14), 260);
  sprite(new THREE.Color(1, 0.8, 0.6).multiplyScalar(0.75), 2400);

  return {
    far,
    sun,
    update(t) {
      uniforms.time.value = t;
      for (const n of nebulaSpin)
        n.group.rotation.z = n.base + t * n.speed * LOOK.space.nebula.drift;
    },
    setNight(amount) {
      uniforms.bright.value = DAY_STARS * (1 + (LOOK.dayNight.nightStarBrightness - 1) * amount);
      for (const [m, dayOpacity] of sunMats) m.opacity = dayOpacity * (1 - amount);
      sun.visible = amount < 0.999;
    },
    dispose() {
      disposed = true;
      window.clearTimeout(nebulaTimer);
      disposables.forEach((d) => d.dispose());
    },
  };
}
