// The station rooms' control desk as plain three.js objects (no React), so tests can build and
// measure it: a wide rounded desk (a ring sector round the chair, CONSOLE_DESK) with the computer
// built in, a keyboard on a small shelf at its inner edge, a trackpad, and a few lit controls.
// Every control carries `userData.control` and a `userData.purpose` from CONSOLE_PURPOSES: there
// are no decorative buttons. Room coordinates: origin on the floor under the robot, screen toward +z.
import * as THREE from "three";
import { RoundedBoxGeometry } from "three/addons/geometries/RoundedBoxGeometry.js";

import { LOOK } from "../belt/look.ts";
import type { QualityLevel } from "../belt/quality.ts";
import { buildKeyboard, deskMaterials, sectorGeometry } from "./deskParts.ts";
import { SCREEN } from "./deskSize.ts";
import { STATION_POSES } from "./robotPoses.ts";
import { CONSOLE_DESK } from "./stationLayout.ts";

/**
 * What each control is for:
 * - screen: the built-in display (click it to open the building's page);
 * - keyboard: where the robot types;
 * - trackpad: where the robot's mouse hand clicks to switch tabs;
 * - call: the intercom button, lit while the robot is reacting (waving, cheering, spinning);
 * - lights: three sliders showing the room's cove, window and desk-strip light levels (LOOK.interiors.room);
 * - status: three lamps for what the robot is doing (working, reading, idle).
 */
export const CONSOLE_PURPOSES = [
  "screen",
  "keyboard",
  "trackpad",
  "call",
  "lights",
  "status",
] as const;
export type ConsolePurpose = (typeof CONSOLE_PURPOSES)[number];

const LED_COLOURS = { work: 0x30d158, read: 0x64d2ff, idle: 0xffb340, call: 0xff453a } as const;

/** The desk's materials (the asteroid desks' set plus the console's own), in the building's tint. */
export function consoleMaterials(tint: string, level: QualityLevel) {
  const t = new THREE.Color(tint);
  return {
    ...deskMaterials(tint, level),
    body: new THREE.MeshStandardMaterial({ color: 0x232936, roughness: 0.5, metalness: 0.6 }),
    pad: new THREE.MeshStandardMaterial({ color: 0x14181f, roughness: 0.25, metalness: 0.5 }),
    button: new THREE.MeshStandardMaterial({ color: t, roughness: 0.4, metalness: 0.4 }),
    knob: new THREE.MeshStandardMaterial({ color: 0xdfe4ee, roughness: 0.3, metalness: 0.8 }),
    led: {
      work: new THREE.MeshBasicMaterial({ color: LED_COLOURS.work, toneMapped: false }),
      read: new THREE.MeshBasicMaterial({ color: LED_COLOURS.read, toneMapped: false }),
      idle: new THREE.MeshBasicMaterial({ color: LED_COLOURS.idle, toneMapped: false }),
      call: new THREE.MeshBasicMaterial({ color: LED_COLOURS.call, toneMapped: false }),
    },
  };
}
export type ConsoleMats = ReturnType<typeof consoleMaterials>;
export const LED_COLOUR = LED_COLOURS;

/** Frees a console's material set. */
export function disposeConsoleMaterials(mats: ConsoleMats): void {
  const { led, ...rest } = mats;
  for (const m of [...Object.values(led), ...Object.values(rest)]) m.dispose();
}

const named = <T extends THREE.Object3D>(o: T, name: string): T => {
  o.name = name;
  return o;
};
const control = <T extends THREE.Object3D>(o: T, purpose: ConsolePurpose): T => {
  o.traverse((c) => {
    c.userData.control = true;
    c.userData.purpose = purpose;
  });
  return o;
};
const rad = (d: number) => (d * Math.PI) / 180;
/** A point on the desk top: radius from the chair and angle from straight ahead. */
const polar = (r: number, deg: number) => ({
  x: r * Math.sin(rad(deg)),
  z: CONSOLE_DESK.z + r * Math.cos(rad(deg)),
});
const rounded = (w: number, h: number, d: number, r: number, mat: THREE.Material) =>
  new THREE.Mesh(new RoundedBoxGeometry(w, h, d, 3, r), mat);

/**
 * The control desk. `screenMat` is the picture on the built-in display; `view` places it
 * (the same spot the camera and the full-screen overlay line up with). `near` adds the keycaps.
 */
export function buildConsoleDesk(
  mats: ConsoleMats,
  screenMat: THREE.Material,
  view: { screen: THREE.Vector3; turn: THREE.Euler },
  near = true,
): THREE.Group {
  const { innerR, depth, sweepDeg, topY, z } = CONSOLE_DESK;
  const outer = innerR + depth;
  const g = named(new THREE.Group(), "consoleDesk");

  // Top: a rounded slab, a solid plinth under it (stepped in), a toe kick, and light strips.
  const top = named(
    new THREE.Mesh(sectorGeometry(innerR, outer, sweepDeg, 0.05, 0.012, z), mats.top),
    "consoleTop",
  );
  top.position.y = topY - 0.05;
  top.castShadow = top.receiveShadow = true;
  const plinth = named(
    new THREE.Mesh(
      sectorGeometry(innerR + 0.03, outer - 0.03, sweepDeg - 4, topY - 0.15, 0, z),
      mats.body,
    ),
    "consolePlinth",
  );
  plinth.position.y = 0.1;
  plinth.castShadow = plinth.receiveShadow = true;
  const toe = named(
    new THREE.Mesh(
      sectorGeometry(innerR + 0.07, outer - 0.07, sweepDeg - 8, 0.1, 0, z),
      mats.frame,
    ),
    "consoleToe",
  );
  const lip = named(
    new THREE.Mesh(
      sectorGeometry(innerR - 0.016, innerR + 0.05, sweepDeg - 1, 0.012, 0, z),
      mats.trim,
    ),
    "consoleTrim",
  );
  lip.position.y = topY - 0.056;
  const step = named(
    new THREE.Mesh(
      sectorGeometry(innerR + 0.02, innerR + 0.05, sweepDeg - 6, 0.012, 0, z),
      mats.trim,
    ),
    "consoleStepLight",
  );
  step.position.y = 0.1;
  // A low raised bolster along the outer rim, under the screen.
  const spine = named(
    new THREE.Mesh(sectorGeometry(outer - 0.08, outer, 100, 0.07, 0.01, z), mats.body),
    "consoleSpine",
  );
  spine.position.y = topY;
  g.add(top, plinth, toe, lip, step, spine);

  // The keyboard's shelf at the inner edge (the arms reach about 0.55 ahead of the chair).
  const shelf = rounded(1.04, 0.05, 0.36, 0.012, mats.top);
  shelf.name = "consoleShelf";
  shelf.position.set(0.15, topY - 0.023, 0.62);
  shelf.castShadow = shelf.receiveShadow = true;
  g.add(shelf);

  const k = STATION_POSES.keys;
  const keyboard = named(buildKeyboard(mats, near), "consoleKeyboard");
  keyboard.position.set(k.x, topY + 0.012, k.z);
  g.add(control(keyboard, "keyboard"));

  const m = STATION_POSES.mouse;
  const trackpad = named(new THREE.Group(), "consoleTrackpad");
  const padBody = rounded(0.2, 0.012, 0.16, 0.01, mats.pad);
  const padEdge = new THREE.Mesh(new THREE.BoxGeometry(0.17, 0.003, 0.004), mats.keyGlow);
  padEdge.position.set(0, 0.0075, 0.066);
  trackpad.add(padBody, padEdge);
  trackpad.position.set(m.x, topY + 0.006, m.z);
  g.add(control(trackpad, "trackpad"));

  // Status lamps: what the robot is doing (green working, blue reading, amber idle).
  (["work", "read", "idle"] as const).forEach((kind, i) => {
    const p = polar(0.92, 18 + i * 6.5);
    const led = named(
      new THREE.Mesh(new THREE.CylinderGeometry(0.014, 0.014, 0.008, 12), mats.led[kind]),
      `led-${kind}`,
    );
    const bezel = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.022, 0.006, 12), mats.frame);
    bezel.position.y = -0.002;
    const lamp = new THREE.Group();
    lamp.add(bezel, led);
    lamp.name = `led-${kind}-lamp`;
    lamp.position.set(p.x, topY + 0.004, p.z);
    g.add(control(lamp, "status"));
  });

  // The intercom button: lit while the robot is reacting.
  {
    const p = polar(0.92, 50);
    const call = named(new THREE.Group(), "button-call");
    const ring = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, 0.012, 20), mats.button);
    const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.028, 0.028, 0.02, 20), mats.led.call);
    cap.position.y = 0.006;
    call.add(ring, cap);
    call.position.set(p.x, topY + 0.006, p.z);
    g.add(control(call, "call"));
  }

  // Three light sliders: cove, window glow and desk strips, each at its current level.
  const room = LOOK.interiors.room;
  [
    ["cove", room.coveLight],
    ["window", room.windowGlow],
    ["strip", room.stripLight],
  ].forEach(([kind, level], i) => {
    const a = -18 - i * 6.5;
    const p = polar(0.9, a);
    const slider = named(new THREE.Group(), `slider-${kind}`);
    slider.position.set(p.x, topY + 0.003, p.z);
    slider.rotation.y = rad(a);
    const track = new THREE.Mesh(new THREE.BoxGeometry(0.014, 0.006, 0.15), mats.pad);
    const fill = new THREE.Mesh(new THREE.BoxGeometry(0.006, 0.002, 0.15), mats.keyGlow);
    fill.position.y = 0.004;
    const t = THREE.MathUtils.clamp(Number(level) / 1.5, 0, 1);
    const knob = named(
      new THREE.Mesh(new THREE.BoxGeometry(0.034, 0.014, 0.014), mats.knob),
      `knob-${kind}`,
    );
    knob.position.set(0, 0.008, -0.075 + 0.15 * t);
    slider.add(track, fill, knob);
    g.add(control(slider, "lights"));
  });

  // The built-in screen: its bezel sits on the spine, wrapped by a console hood that rises out
  // of the desk (a base block, cheeks and a cap round the bezel, and a shell behind it).
  const { width: w, height: h } = SCREEN;
  const hood = named(new THREE.Group(), "consoleHood");
  const base = rounded(1.5, 0.3, 0.26, 0.03, mats.body);
  base.name = "consoleHoodBase";
  base.position.set(0, topY + 0.07 - 0.15, view.screen.z - 0.03);
  hood.add(base);
  const screenGroup = named(new THREE.Group(), "consoleScreenGroup");
  screenGroup.position.copy(view.screen);
  screenGroup.rotation.copy(view.turn);
  const bezel = rounded(w + 0.06, h + 0.06, 0.04, 0.02, mats.frame);
  bezel.name = "consoleBezel";
  bezel.castShadow = true;
  const picture = named(new THREE.Mesh(new THREE.PlaneGeometry(w, h), screenMat), "consoleScreen");
  picture.position.z = -0.022;
  picture.rotation.y = Math.PI;
  const shell = rounded(w + 0.2, h + 0.16, 0.08, 0.04, mats.body);
  shell.name = "consoleShell";
  shell.position.set(0, 0.04, 0.07);
  for (const s of [-1, 1]) {
    const cheek = rounded(0.07, h + 0.14, 0.12, 0.025, mats.body);
    cheek.name = "consoleHoodCheek";
    cheek.position.set(s * (w / 2 + 0.07), 0.03, 0.02);
    screenGroup.add(cheek);
  }
  const cap = rounded(w + 0.22, 0.07, 0.12, 0.025, mats.body);
  cap.name = "consoleHoodCap";
  cap.position.set(0, h / 2 + 0.065, 0.02);
  const glowBar = new THREE.Mesh(new THREE.BoxGeometry(w * 0.7, 0.008, 0.004), mats.trim);
  glowBar.name = "consoleScreenLight";
  glowBar.position.set(0, h / 2 + 0.03, -0.024);
  screenGroup.add(bezel, picture, shell, cap, glowBar);
  control(picture, "screen");
  hood.add(screenGroup);
  g.add(hood);
  return g;
}
