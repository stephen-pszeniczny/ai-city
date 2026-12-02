// Earth below the station: procedural continents with relief, oceans that
// catch the sun, city lights clustered along coasts and rivers on the night
// side, drifting clouds, a warm band at dusk and a blue atmosphere glow.
//
// The textures take a moment to make (about 0.2 s measured), so they're made once per session
// and reused (kept even when a scene is disposed).
import * as THREE from "three";

import {
  cityLight,
  cloudDensity,
  dayColor,
  hash,
  HIGH_LAND,
  point,
  SEA,
  SHALLOW_REACH,
  terrain,
  textureWidth,
} from "./earthSurface";
import { context2d, fbm, lerp, makeCanvas, perlin, smooth } from "./noise";
import { LOOK } from "../look";
import { qualityPreset } from "../quality";
import { SUN_DIR } from "./sky";
import { EARTH_POS } from "./skyDirections";
import { fingerprint, rememberEarthMaps, setVersions, storedEarthMaps } from "./stored";

export const EARTH_R = 1091;
export { EARTH_POS };

type EarthTextures = {
  day: THREE.Texture;
  night: THREE.Texture;
  spec: THREE.Texture;
  clouds: THREE.Texture;
};
let cached: EarthTextures | null = null;

/** Texture width: 1536 times the look setting, smaller on Balanced (height is half). */
const earthWidth = () =>
  textureWidth(LOOK.earth.textureScale, qualityPreset(LOOK.quality.level).effectScale);

function earthTextures(): EarthTextures {
  if (cached) return cached;
  const t0 = performance.now();
  // Painted on a previous open? Use those maps (see stored.ts) instead of painting again.
  const kept = storedEarthMaps();
  if (kept) {
    const fromBitmap = (b: ImageBitmap, srgb: boolean) => {
      const t = new THREE.Texture(b);
      t.flipY = false; // already flipped when decoded, to match canvas textures
      if (srgb) t.colorSpace = THREE.SRGBColorSpace;
      t.anisotropy = 8;
      t.needsUpdate = true;
      return t;
    };
    const [day, night, spec, clouds] = kept as [ImageBitmap, ImageBitmap, ImageBitmap, ImageBitmap];
    cached = {
      day: fromBitmap(day, true),
      night: fromBitmap(night, true),
      spec: fromBitmap(spec, false),
      clouds: fromBitmap(clouds, false),
    };
    performance.measure("earth textures (kept)", { start: t0 });
    return cached;
  }
  const W = earthWidth();
  const H = W / 2;
  const CW = W / 2;
  const CH = H / 2;
  const canvases = [0, 1, 2, 3].map((k) => (k === 3 ? makeCanvas(CW, CH) : makeCanvas(W, H)));
  const [dI, nI, sI, cI] = canvases.map((c) => context2d(c).createImageData(c.width, c.height)) as [
    ImageData,
    ImageData,
    ImageData,
    ImageData,
  ];
  for (let y = 0; y < H; y++) {
    const lat = (0.5 - (y + 0.5) / H) * 180;
    for (let x = 0; x < W; x++) {
      const lon = ((x + 0.5) / W) * 360 - 180;
      const ter = terrain(lat, lon);
      const [r, g, b] = dayColor(lat, lon, ter);
      const i = (y * W + x) * 4;
      dI.data[i] = r;
      dI.data[i + 1] = g;
      dI.data[i + 2] = b;
      dI.data[i + 3] = 255;
      // R: ocean (shiny), G: land height (for relief shading in the shader).
      sI.data[i] = ter.land || ter.ice ? 18 : 255;
      sI.data[i + 1] = ter.land ? 40 + Math.min(1, ter.elevation / HIGH_LAND) * 215 : 0;
      sI.data[i + 2] = 0;
      sI.data[i + 3] = 255;
      // City lights: amber for towns, shading to near white in the biggest cities.
      const lv = cityLight(lat, lon, ter);
      nI.data[i] = lv * 255;
      nI.data[i + 1] = lv * (150 + 80 * lv * lv);
      nI.data[i + 2] = lv * (70 + 110 * lv * lv * lv);
      nI.data[i + 3] = 255;
      if (x % 2 === 0 && y % 2 === 0) {
        // Clouds are soft, so half resolution is plenty (and much quicker).
        const ca = cloudDensity(lat, lon, 0) * 255;
        const ci = ((y / 2) * CW + x / 2) * 4;
        cI.data[ci] = cI.data[ci + 1] = cI.data[ci + 2] = ca;
        cI.data[ci + 3] = 255;
      }
    }
  }
  const tex = (k: number, img: ImageData, srgb: boolean) => {
    const c = canvases[k]!;
    const g = context2d(c);
    g.putImageData(img, 0, 0);
    if (k === 1) {
      // City lights: add a soft glow round each cluster.
      g.globalCompositeOperation = "lighter";
      g.filter = "blur(2px)";
      g.globalAlpha = 0.8;
      g.drawImage(c, 0, 0);
      g.filter = "blur(7px)"; // a wider, fainter halo so big cities bloom
      g.globalAlpha = 0.9;
      g.drawImage(c, 0, 0);
      g.filter = "none";
      g.globalAlpha = 1;
      g.globalCompositeOperation = "source-over";
    }
    const t = new THREE.CanvasTexture(c);
    if (srgb) t.colorSpace = THREE.SRGBColorSpace;
    t.anisotropy = 8;
    return t;
  };
  cached = {
    day: tex(0, dI, true),
    night: tex(1, nI, true),
    spec: tex(2, sI, false),
    clouds: tex(3, cI, false),
  };
  rememberEarthMaps(canvases);
  performance.measure("earth textures", { start: t0 }); // see the browser's Performance panel
  return cached;
}

// Stored maps from older versions of this code are ignored (see stored.ts).
setVersions({
  earth: fingerprint(
    earthTextures,
    fbm,
    perlin.noise,
    terrain,
    cityLight,
    cloudDensity,
    dayColor,
    textureWidth,
    hash,
    point,
    smooth,
    lerp,
    String(earthWidth()),
    String([HIGH_LAND, SEA, SHALLOW_REACH]),
  ),
});

export type Earth = {
  group: THREE.Group;
  update(t: number): void;
  /** Point the sunlight (day side, clouds, atmosphere) along this direction. */
  setSunDir(dir: THREE.Vector3): void;
  dispose(): void;
};

export function createEarth(): Earth {
  const tx = earthTextures();
  const group = new THREE.Group();
  group.position.copy(EARTH_POS);
  group.rotation.set(0.25, 0, 1.2);
  const sunDir = { value: SUN_DIR.clone() };

  const surfaceGeo = new THREE.SphereGeometry(EARTH_R, 160, 120);
  const surfaceMat = new THREE.ShaderMaterial({
    uniforms: {
      dayMap: { value: tx.day },
      nightMap: { value: tx.night },
      specMap: { value: tx.spec },
      sunDir,
      cityLights: { value: LOOK.earth.cityLights },
    },
    vertexShader: `varying vec2 vUv; varying vec3 vN; varying vec3 vW;
      void main(){ vUv = uv; vN = normalize(mat3(modelMatrix) * normal); vec4 w = modelMatrix * vec4(position, 1.0); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }`,
    fragmentShader: `uniform sampler2D dayMap; uniform sampler2D nightMap; uniform sampler2D specMap; uniform vec3 sunDir; uniform float cityLights;
      varying vec2 vUv; varying vec3 vN; varying vec3 vW;
      void main(){ vec3 n = normalize(vN); vec3 v = normalize(cameraPosition - vW);
        // Relief: tilt the normal by the slope of the land height (mountains catch the light).
        float hh = texture2D(specMap, vUv).g;
        vec3 sx = dFdx(vW); vec3 sy = dFdy(vW);
        vec3 r1 = cross(sy, n); vec3 r2 = cross(n, sx);
        float det = dot(sx, r1);
        vec3 grad = sign(det) * (dFdx(hh) * r1 + dFdy(hh) * r2);
        n = normalize(abs(det) * n - grad * 14.0);
        float ndl = dot(n, sunDir); float dayAmt = smoothstep(-0.12, 0.22, ndl);
        vec3 day = texture2D(dayMap, vUv).rgb; vec3 lights = texture2D(nightMap, vUv).rgb; float ocean = texture2D(specMap, vUv).r;
        vec3 h = normalize(sunDir + v); float spec = pow(max(dot(n, h), 0.0), 70.0) * ocean * 2.2;
        vec3 col = day * max(ndl, 0.0) * 1.6 + spec * vec3(1.0, 0.88, 0.7) * step(0.0, ndl);
        col += lights * (1.0 - dayAmt) * 3.0 * cityLights;
        // A warm band where day meets night.
        col += vec3(1.0, 0.45, 0.15) * exp(-pow(ndl * 7.0, 2.0)) * 0.12;
        float fres = pow(1.0 - max(dot(n, v), 0.0), 3.0);
        col += vec3(0.22, 0.48, 1.0) * fres * (0.08 + 0.9 * smoothstep(-0.35, 0.4, ndl));
        // A soft pale limb of haze in daylight.
        col += vec3(0.55, 0.75, 1.0) * pow(1.0 - max(dot(n, v), 0.0), 6.0) * dayAmt * 0.22;
        gl_FragColor = vec4(col, 1.0); }`,
  });
  const surface = new THREE.Mesh(surfaceGeo, surfaceMat);

  const cloudGeo = new THREE.SphereGeometry(EARTH_R * 1.006, 160, 120);
  const cloudMat = new THREE.ShaderMaterial({
    uniforms: { map: { value: tx.clouds }, sunDir },
    transparent: true,
    depthWrite: false,
    vertexShader:
      "varying vec2 vUv; varying vec3 vN; void main(){ vUv = uv; vN = normalize(mat3(modelMatrix) * normal); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }",
    fragmentShader: `uniform sampler2D map; uniform vec3 sunDir; varying vec2 vUv; varying vec3 vN;
      void main(){ float a = texture2D(map, vUv).r; float lit = clamp(dot(normalize(vN), sunDir) * 1.3 + 0.05, 0.0, 1.0);
        gl_FragColor = vec4(vec3(1.0) * lit * 1.25 + vec3(0.01, 0.02, 0.05), a * 0.88); }`,
  });
  const clouds = new THREE.Mesh(cloudGeo, cloudMat);

  const atmoGeo = new THREE.SphereGeometry(EARTH_R * 1.035, 128, 96);
  const atmoMat = new THREE.ShaderMaterial({
    uniforms: { sunDir, nightGlow: { value: LOOK.earth.nightGlow } },
    side: THREE.BackSide,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    vertexShader:
      "varying vec3 vNV; varying vec3 vNW; varying vec3 vCentre; void main(){ vNV = normalize(normalMatrix * normal); vNW = normalize(mat3(modelMatrix) * normal); vCentre = modelMatrix[3].xyz; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }",
    // When the sun is behind Earth (night), the edge of the air lights up as a warm ring.
    fragmentShader: `uniform vec3 sunDir; uniform float nightGlow; varying vec3 vNV; varying vec3 vNW; varying vec3 vCentre;
      void main(){ float i = pow(max(0.0, 0.68 - dot(vNV, vec3(0.0, 0.0, 1.0))), 3.2);
        float lit = 0.25 + 0.75 * smoothstep(-0.4, 0.5, dot(vNW, sunDir));
        float behind = smoothstep(0.3, 0.9, dot(normalize(vCentre - cameraPosition), sunDir));
        vec3 col = vec3(0.28, 0.56, 1.0) * i * lit * 2.4 * (1.0 - 0.7 * behind) + vec3(1.0, 0.5, 0.22) * pow(i, 2.2) * behind * 1.2 * (1.0 + behind * (nightGlow - 1.0) * 0.4);
        // At night the whole air layer glows as a cool blue ring under the warm edge.
        col += vec3(0.2, 0.45, 1.0) * pow(i, 1.5) * behind * 0.8 * (nightGlow - 1.0);
        gl_FragColor = vec4(col, 1.0); }`,
  });
  group.add(surface, clouds, new THREE.Mesh(atmoGeo, atmoMat));

  return {
    group,
    update(t) {
      surface.rotation.y = t * 0.0035;
      clouds.rotation.y = t * (0.0035 + 0.0017 * LOOK.earth.cloudSpeed);
    },
    setSunDir(dir) {
      sunDir.value.copy(dir);
    },
    dispose() {
      // Textures stay cached for the session; only per-scene pieces are freed.
      [surfaceGeo, surfaceMat, cloudGeo, cloudMat, atmoGeo, atmoMat].forEach((d) => d.dispose());
    },
  };
}
