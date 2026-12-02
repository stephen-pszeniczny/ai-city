// One nebula cloud drawn onto a canvas: an edged shape (ring, ridged filaments or a lane-cut
// blob) in the cloud's own hue, with brighter filaments and darker lanes. Built once.
import * as THREE from "three";

import { mulberry32 } from "../../interior/robotBrain";
import { context2d, fbm, makeCanvas, smooth } from "./noise";
import type { NebulaCloud } from "./skyLayout";

/** hsl (h in degrees, s and l in 0..1) to 0..255 channels, written into `out`. */
function hsl(h: number, s: number, l: number, out: number[]): void {
  const a = s * Math.min(l, 1 - l);
  const f = (n: number) => {
    const k = (n + h / 30) % 12;
    return l - a * Math.max(-1, Math.min(k - 3, 9 - k, 1));
  };
  out[0] = f(0) * 255;
  out[1] = f(8) * 255;
  out[2] = f(4) * 255;
}

export type NebulaPaint = {
  texture: THREE.CanvasTexture;
  /** Star positions inside the cloud, each in -0.5..0.5 of the cloud's width and height. */
  stars: { x: number; y: number; bright: number }[];
};

export function paintNebula(cloud: NebulaCloud, index: number, size: number): NebulaPaint {
  const rng = mulberry32(index * 7919 + Math.round(cloud.hue));
  const seed = rng() * 40 + index * 11.3;
  const shape = index % 3; // 0 ring, 1 ridged filaments, 2 lane-cut blob
  const c = makeCanvas(size, size);
  const g = context2d(c);
  const img = g.createImageData(size, size);
  const rgb = [0, 0, 0];
  const dens = new Float32Array(size * size);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const u = (x / size - 0.5) * 2;
      const v = (y / size - 0.5) * 2;
      const warp = fbm(u * 1.4 + seed, v * 1.4, seed, 3) * 0.5;
      const r = Math.hypot(u, v) + warp * 0.55;
      let env: number;
      if (shape === 0) env = smooth(0.95, 0.8, r) * smooth(0.28, 0.5, r);
      else env = smooth(0.92, 0.55, r);
      const ridged = 1 - Math.abs(fbm(u * 3.1 + seed, v * 3.1, seed + 1, 4) * 2.2);
      const fil = Math.pow(Math.max(0, ridged), shape === 1 ? 2 : 3);
      const lane = smooth(0.1, 0.0, Math.abs(fbm(u * 2.3 + seed + 9, v * 2.3, seed + 4, 3)));
      const d = env * (0.3 + 1.0 * fil) * (1 - (shape === 2 ? 0.85 : 0.6) * lane);
      const a = smooth(0.1, 0.45, d); // a clear edge instead of a soft wash
      dens[y * size + x] = a;
      const hueShift = fbm(u * 1.8 + seed, v * 1.8, seed + 7, 2) * 40;
      hsl(
        cloud.hue + hueShift,
        Math.min(1, cloud.saturation * 1.7),
        0.46 + 0.24 * fil + 0.08 * a * env,
        rgb,
      );
      const k = (y * size + x) * 4;
      img.data[k] = rgb[0]!;
      img.data[k + 1] = rgb[1]!;
      img.data[k + 2] = rgb[2]!;
      img.data[k + 3] = Math.min(255, a * 255);
    }
  }
  g.putImageData(img, 0, 0);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;

  // A few bright stars, in two or three small groups, only where the cloud is thick.
  const stars: NebulaPaint["stars"] = [];
  for (let group = 0; group < 3; group++) {
    let cx = 0;
    let cy = 0;
    for (let tries = 0; tries < 60; tries++) {
      cx = rng() * 0.8 + 0.1;
      cy = rng() * 0.8 + 0.1;
      if (dens[Math.floor(cy * size) * size + Math.floor(cx * size)]! > 0.55) break;
    }
    const n = 4 + Math.floor(rng() * 4);
    for (let i = 0; i < n; i++) {
      const sx = Math.min(0.97, Math.max(0.03, cx + (rng() - 0.5) * 0.12));
      const sy = Math.min(0.97, Math.max(0.03, cy + (rng() - 0.5) * 0.12));
      stars.push({ x: sx - 0.5, y: 0.5 - sy, bright: 0.6 + rng() * 0.8 });
    }
  }
  return { texture: t, stars };
}
