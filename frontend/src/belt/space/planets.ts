// Distant small worlds and a second galaxy, drawn on the far sky (SPEC section 7).
// Each world has its own colours and character, but they are far away, so the textures
// are small and the shading is cheap. They turn with the far-sky group.
import * as THREE from "three";

import { LOOK } from "../look";
import { qualityPreset } from "../quality";
import { context2d, fbm, makeCanvas, smooth } from "./noise";
import { PLANET_SEED, skyBodies, type SkyBody } from "./skyLayout";
import { SUN_DIR } from "./skyDirections";

/** Inside the stars (7000 to 9500), so the worlds hide the stars behind them. */
const SKY_RADIUS = 6500;
const NIGHT_BOOST = 0.35;

type Rgb = [number, number, number];
const mix = (a: Rgb, b: Rgb, t: number): Rgb => [
  a[0] + (b[0] - a[0]) * t,
  a[1] + (b[1] - a[1]) * t,
  a[2] + (b[2] - a[2]) * t,
];

/** Paint an equirectangular sphere texture; `colour` gets a point on the unit sphere. */
function sphereTexture(
  w: number,
  h: number,
  colour: (x: number, y: number, z: number, lat: number) => Rgb,
): THREE.CanvasTexture {
  const c = makeCanvas(w, h);
  const g = context2d(c);
  const img = g.createImageData(w, h);
  for (let j = 0; j < h; j++) {
    const lat = (0.5 - (j + 0.5) / h) * Math.PI;
    for (let i = 0; i < w; i++) {
      const lon = ((i + 0.5) / w) * Math.PI * 2;
      const [r, gg, b] = colour(
        Math.cos(lat) * Math.cos(lon),
        Math.sin(lat),
        Math.cos(lat) * Math.sin(lon),
        lat,
      );
      const k = (j * w + i) * 4;
      img.data[k] = Math.max(0, Math.min(255, r * 255));
      img.data[k + 1] = Math.max(0, Math.min(255, gg * 255));
      img.data[k + 2] = Math.max(0, Math.min(255, b * 255));
      img.data[k + 3] = 255;
    }
  }
  g.putImageData(img, 0, 0);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = THREE.RepeatWrapping;
  return t;
}

// A rust-orange desert world: long dunes, dark basins, pale polar caps.
function desertTexture(w: number, h: number): THREE.CanvasTexture {
  const basin: Rgb = [0.3, 0.11, 0.07];
  const rust: Rgb = [0.74, 0.33, 0.13];
  const sand: Rgb = [0.93, 0.66, 0.38];
  const cap: Rgb = [0.95, 0.9, 0.84];
  return sphereTexture(w, h, (x, y, z, lat) => {
    const broad = fbm(x * 1.6 + 3, y * 1.6, z * 1.6, 4);
    const dunes = Math.sin((y + fbm(x * 3, y * 3, z * 3, 3) * 0.5) * 38) * 0.5 + 0.5;
    let col = mix(basin, rust, smooth(-0.25, 0.1, broad));
    col = mix(col, sand, smooth(0.05, 0.4, broad) * (0.45 + 0.4 * dunes));
    return mix(col, cap, smooth(1.12, 1.38, Math.abs(lat)));
  });
}

// A muted gold and cream gas giant: soft bands, a darker storm band and one oval storm.
function gasTexture(w: number, h: number): THREE.CanvasTexture {
  const cream: Rgb = [0.93, 0.86, 0.68];
  const gold: Rgb = [0.78, 0.6, 0.3];
  const storm: Rgb = [0.42, 0.26, 0.17];
  return sphereTexture(w, h, (x, y, z, lat) => {
    const warp = fbm(x * 2.2, y * 5, z * 2.2, 3) * 0.12;
    const band = Math.sin((lat + warp) * 17) * 0.5 + 0.5;
    let col = mix(gold, cream, smooth(0.2, 0.8, band));
    col = mix(col, storm, smooth(0.07, 0.0, Math.abs(lat + 0.32 + warp)) * 0.85);
    // the oval storm, near lon 1.2, lat -0.2
    const dx = Math.atan2(z, x) - 1.2;
    const dy = lat + 0.2;
    col = mix(col, [0.72, 0.36, 0.2], smooth(1, 0.35, Math.hypot(dx * 3.2, dy * 7)) * 0.8);
    return col;
  });
}

// A pale blue-white ice moon with craters and a few dark cracks.
function iceTexture(w: number, h: number): THREE.CanvasTexture {
  let s = 17;
  const rnd = () => (s = (s * 16807) % 2147483647) / 2147483647;
  const craters = Array.from({ length: 36 }, () => {
    const v = new THREE.Vector3(rnd() - 0.5, rnd() - 0.5, rnd() - 0.5).normalize();
    return { v, r: 0.05 + rnd() * rnd() * 0.26 };
  });
  const base: Rgb = [0.9, 0.97, 1.0];
  return sphereTexture(w, h, (x, y, z) => {
    const n = fbm(x * 3, y * 3, z * 3, 4);
    let shade = 0.95 + n * 0.4;
    const crack = Math.abs(fbm(x * 2 + 9, y * 2, z * 2, 3));
    shade -= smooth(0.035, 0.0, crack) * 0.28;
    for (const c of craters) {
      const d = Math.acos(Math.min(1, Math.max(-1, c.v.x * x + c.v.y * y + c.v.z * z)));
      if (d < c.r) shade -= smooth(c.r * 0.6, c.r * 0.1, d) * 0.22 - (d > c.r * 0.82 ? 0.14 : 0);
    }
    return mix([base[0] * 0.55, base[1] * 0.62, base[2] * 0.75], base, Math.min(1.2, shade));
  });
}

// A thin ring: soft alpha ramp across a few bands, warm cream.
function ringTexture(size: number): THREE.CanvasTexture {
  const c = makeCanvas(size, size);
  const g = context2d(c);
  const img = g.createImageData(size, size);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const r = Math.hypot((x / size - 0.5) * 2, (y / size - 0.5) * 2); // 0 centre … 1 outer edge
      const u = smooth(0.58, 0.64, r) * smooth(1.0, 0.94, r); // soft inner and outer edges
      const bands = 0.55 + 0.45 * Math.sin(r * 90) * Math.sin(r * 23 + 1);
      const gap = 1 - smooth(0.012, 0, Math.abs(r - 0.82)) * 0.8;
      const a = u * bands * gap;
      const k = (y * size + x) * 4;
      img.data[k] = 236;
      img.data[k + 1] = 218;
      img.data[k + 2] = 178;
      img.data[k + 3] = Math.min(255, a * 190);
    }
  }
  g.putImageData(img, 0, 0);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

// A faint spiral galaxy seen at a slant: warm core, bluish arms. Additive.
function galaxyTexture(size: number): THREE.CanvasTexture {
  const c = makeCanvas(size, size);
  const g = context2d(c);
  const img = g.createImageData(size, size);
  const squash = 0.42;
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const dx = (x / size - 0.5) * 2;
      const dy = ((y / size - 0.5) * 2) / squash;
      const r = Math.hypot(dx, dy);
      const th = Math.atan2(dy, dx);
      const arm = Math.pow(0.5 + 0.5 * Math.cos(2 * (th - 2.6 * Math.log(r + 0.05))), 2.2);
      const dust = 0.75 + 0.5 * fbm(dx * 5, dy * 5, 4.2, 3);
      const edge = smooth(1, 0.35, r);
      const arms = arm * dust * edge * 0.55 * smooth(0.05, 0.3, r);
      const core = Math.exp(-r * r * 22) * 1.1;
      const k = (y * size + x) * 4;
      const a = Math.min(1, arms + core) * smooth(1.0, 0.8, r);
      img.data[k] = 150 + core * 105 + arms * 20;
      img.data[k + 1] = 160 + core * 85;
      img.data[k + 2] = 235 - core * 70;
      img.data[k + 3] = Math.min(255, a * 255);
    }
  }
  g.putImageData(img, 0, 0);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

export type Planets = {
  group: THREE.Group;
  update(t: number): void;
  setNight(amount: number): void;
  dispose(): void;
};

const VERT = `varying vec3 vObj; varying vec3 vViewN; varying vec2 vUv;
  void main(){ vObj = normal; vViewN = normalMatrix * normal; vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`;
const FRAG = `uniform sampler2D map; uniform vec3 sunLocal; uniform float bright; uniform vec3 rimColour; uniform float rim; uniform float scroll;
  varying vec3 vObj; varying vec3 vViewN; varying vec2 vUv;
  void main(){
    vec3 col = texture2D(map, vec2(vUv.x + scroll, vUv.y)).rgb;
    float lit = smoothstep(-0.12, 0.45, dot(normalize(vObj), sunLocal));
    float edge = pow(1.0 - clamp(abs(normalize(vViewN).z), 0.0, 1.0), 3.0);
    vec3 c = col * (0.25 + 0.75 * lit) * bright;
    c += rimColour * edge * rim * (0.25 + 0.75 * lit) * bright;
    gl_FragColor = vec4(c, 1.0);
    #include <colorspace_fragment>
  }`;

export function createPlanets(): Planets {
  const group = new THREE.Group();
  group.name = "planets";
  const disposables: { dispose(): void }[] = [];
  const cfg = LOOK.space.planets;
  if (!cfg.enabled) {
    return { group, update() {}, setNight() {}, dispose() {} };
  }
  const fx = qualityPreset(LOOK.quality.level).effectScale;
  const tex = (n: number) => Math.max(64, Math.round(n * fx));

  type Planet = { pivot: THREE.Group; mat: THREE.ShaderMaterial; speed: number };
  const planets: Planet[] = [];
  const galaxyMats: [THREE.SpriteMaterial, number][] = [];
  const sunLocal = new THREE.Vector3();
  const toward = new THREE.Vector3();
  const perp = new THREE.Vector3();
  const inv = new THREE.Matrix4();
  let night = 0;

  const addPlanet = (body: SkyBody, map: THREE.Texture, rim: number, rimColour: number) => {
    const radius = (body.angularSize * SKY_RADIUS) / 2;
    const mat = new THREE.ShaderMaterial({
      uniforms: {
        map: { value: map },
        sunLocal: { value: new THREE.Vector3(0, 0, 1) },
        bright: { value: cfg.brightness },
        rimColour: { value: new THREE.Color(rimColour) },
        rim: { value: rim },
        scroll: { value: 0 },
      },
      vertexShader: VERT,
      fragmentShader: FRAG,
    });
    const geo = new THREE.SphereGeometry(radius, 32, 20);
    disposables.push(map, mat, geo);
    const pivot = new THREE.Group();
    pivot.position.copy(body.dir).multiplyScalar(SKY_RADIUS);
    pivot.lookAt(0, 0, 0);
    pivot.rotateZ(body.tilt);
    pivot.add(new THREE.Mesh(geo, mat));
    if (body.kind === "ringed-gas") {
      const ringMap = ringTexture(tex(256));
      const ringMat = new THREE.MeshBasicMaterial({
        map: ringMap,
        transparent: true,
        depthWrite: false,
        side: THREE.DoubleSide,
        color: new THREE.Color(cfg.brightness * 0.85, cfg.brightness * 0.85, cfg.brightness * 0.85),
      });
      const ringGeo = new THREE.RingGeometry(radius * 1.2, radius * 2.35, 64);
      disposables.push(ringMap, ringMat, ringGeo);
      const ring = new THREE.Mesh(ringGeo, ringMat);
      ring.rotation.x = Math.PI / 2 - cfg.ringTilt;
      pivot.add(ring);
    }
    group.add(pivot);
    planets.push({ pivot, mat, speed: body.kind === "ringed-gas" ? 0.004 : 0.0015 });
  };

  for (const body of skyBodies(PLANET_SEED)) {
    if (body.kind === "desert") addPlanet(body, desertTexture(tex(256), tex(128)), 0.45, 0xd9803a);
    else if (body.kind === "ringed-gas")
      addPlanet(body, gasTexture(tex(256), tex(128)), 0.2, 0xf0d9a0);
    else if (body.kind === "ice-moon")
      addPlanet(body, iceTexture(tex(192), tex(96)), 0.75, 0xcfe8ff);
    else {
      const map = galaxyTexture(tex(256));
      const mat = new THREE.SpriteMaterial({
        map,
        transparent: true,
        opacity: 0.4 * cfg.brightness,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        rotation: body.tilt,
      });
      disposables.push(map, mat);
      galaxyMats.push([mat, mat.opacity]);
      const sp = new THREE.Sprite(mat);
      sp.position.copy(body.dir).multiplyScalar(SKY_RADIUS);
      sp.scale.setScalar(body.angularSize * SKY_RADIUS);
      group.add(sp);
    }
  }

  return {
    group,
    update(t) {
      for (const p of planets) {
        // Light each world from a key direction on the viewer's side, about 45 degrees round
        // from face-on towards the sun, so every disc is half lit with a visible terminator
        // (the sun itself is always behind them). It is fixed in the world while the far sky
        // turns, so express it in each planet's own frame.
        p.pivot.updateWorldMatrix(true, false);
        toward.setFromMatrixPosition(p.pivot.matrixWorld).normalize();
        perp.copy(SUN_DIR).addScaledVector(toward, -SUN_DIR.dot(toward)).normalize();
        sunLocal.copy(perp).multiplyScalar(0.7).addScaledVector(toward, -0.7);
        inv.copy(p.pivot.matrixWorld).invert();
        sunLocal.transformDirection(inv);
        p.mat.uniforms.sunLocal!.value.copy(sunLocal);
        p.mat.uniforms.scroll!.value = (t * p.speed) % 1;
      }
    },
    setNight(a) {
      night = a;
      const boost = cfg.brightness * (1 + NIGHT_BOOST * night);
      for (const p of planets) p.mat.uniforms.bright!.value = boost;
      for (const [m, base] of galaxyMats) m.opacity = base * (1 + NIGHT_BOOST * 1.5 * night);
    },
    dispose() {
      disposables.forEach((d) => d.dispose());
    },
  };
}
