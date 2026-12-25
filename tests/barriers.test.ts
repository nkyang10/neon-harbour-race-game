import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import {
  barrierWall,
  macauBarrierColor,
  turnBarrierRects,
  turnSignalOn,
} from '../src/game/barriers';

describe('Macau-inspired barrier cues', () => {
  it('alternates red and white bands and preserves green Macau accents', () => {
    expect(macauBarrierColor(0)).toBe(0xff3f3f);
    expect(macauBarrierColor(1)).toBe(0xf8f2e8);
    expect(macauBarrierColor(3)).toBe(0x18836a);
    expect(macauBarrierColor(-1)).toBe(0xf8f2e8);
    expect(macauBarrierColor(6)).toBe(0xff3f3f);
  });

  it('places paired turn walls outside the drivable road edge', () => {
    const rects = turnBarrierRects(new THREE.Vector3(), new THREE.Vector3(1, 0, 0), 0, 16);
    expect(rects).toHaveLength(2);
    expect(rects[0].x).toBeLessThan(-8);
    expect(rects[1].x).toBeGreaterThan(8);
    expect(rects[0].yaw).toBe(0);
  });

  it('creates a striped barrier mesh with a readable name', () => {
    const wall = barrierWall(0.42, 1, 4.4, { x: 8.3, z: 0, halfX: 0.21, halfZ: 2.2, yaw: 0 }, new THREE.MeshStandardMaterial(), 'turn-wall');
    expect(wall.name).toBe('turn-wall');
    expect(wall.position.x).toBe(8.3);
    expect(wall.position.y).toBeGreaterThan(0);
  });

  it('flashes turn warning lamps on and off', () => {
    expect(turnSignalOn(0, 0)).toBe(true);
    expect(turnSignalOn(0.6, 0)).toBe(false);
    expect(turnSignalOn(0.6, 0)).toBe(false);
  });
});
