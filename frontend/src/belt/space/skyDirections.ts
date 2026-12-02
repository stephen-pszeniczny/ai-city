// Fixed directions in the far sky, kept apart so tests can use them without the scene code.
import * as THREE from "three";

/** Direction of the sun (also used for lighting and Earth's day side). */
export const SUN_DIR = new THREE.Vector3(-0.36, 0.16, -0.92).normalize();
/** Where Earth sits, far below the station (scene units). */
export const EARTH_POS = new THREE.Vector3(248, -1466, -450);
/** Where the moon hangs at night. */
export const MOON_DIR = new THREE.Vector3(0.22, -0.01, -0.975).normalize();
