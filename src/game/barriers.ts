import * as THREE from 'three';

export const MACAU_BARRIER_COLOR_RED = 0xff3b3b;
export const MACAU_BARRIER_COLOR_WHITE = 0xf7f1e6;
export const MACAU_BARRIER_COLOR_GREEN = 0x18836a;
export const RISK_RED = 0xff3f3f;
export const ARMCO_BLACK = 0x0d121e;
export const MACAU_BARRIER_COLORS = [
  RISK_RED,
  0xf8f2e8,
  0xf8f2e8,
  0x18836a,
  RISK_RED,
  0xf8f2e8,
] as const;

/** Three-colour Armco bands are Macau-inspired, with the user's red-white pairing lead. */
export function macauBarrierColor(index: number): number {
  const wrapped = ((Math.trunc(index) % MACAU_BARRIER_COLORS.length) + MACAU_BARRIER_COLORS.length) % MACAU_BARRIER_COLORS.length;
  return MACAU_BARRIER_COLORS[wrapped];
}

export interface BarrierRect {
  x: number;
  z: number;
  halfX: number;
  halfZ: number;
  yaw: number;
}

/** Build a single readable barrier wall across an open gap or turn. */
export function barrierWall(
  width: number,
  height: number,
  depth: number,
  rect: BarrierRect,
  material: THREE.Material,
  name: string,
): THREE.Mesh {
  const wall = new THREE.Mesh(new THREE.BoxGeometry(width, height, depth), material);
  wall.name = name;
  wall.position.set(rect.x, height / 2 + 0.2, rect.z);
  wall.rotation.y = rect.yaw;
  wall.castShadow = true;
  wall.receiveShadow = true;
  return wall;
}

/** Turn cue; both barriers stay outside the player's collision limit. */
export function turnBarrierRects(
  center: THREE.Vector3,
  right: THREE.Vector3,
  heading: number,
  roadWidth: number,
  wallDepth = 0.42,
  wallLength = 4.4,
): BarrierRect[] {
  return [-1, 1].map((side) => ({
    x: center.x + right.x * side * (roadWidth / 2 + wallDepth / 2),
    z: center.z + right.z * side * (roadWidth / 2 + wallDepth / 2),
    halfX: wallDepth / 2,
    halfZ: wallLength / 2,
    yaw: heading,
  }));
}

/** Animation phase for red-white rotating hazard lamps along an Armco fence. */
export function turnSignalOn(elapsedSeconds: number, index: number): boolean {
  return Math.floor(Math.max(0, elapsedSeconds) * 2 + index) % 2 === 0;
}
