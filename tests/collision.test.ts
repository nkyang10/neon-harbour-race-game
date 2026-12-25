import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { resolveCarCollision, resolveTrackCollision } from '../src/game/collision';

describe('collision escape response', () => {
  it('pushes the car inward without killing forward momentum', () => {
    const body = { position: new THREE.Vector3(), velocity: new THREE.Vector3(0, 0, 10) };
    const collided = resolveTrackCollision(body, new THREE.Vector3(1, 0, 0), 6, 4);
    expect(collided).toBe(true);
    expect(body.position.x).toBe(-2);
    expect(body.velocity.z).toBeCloseTo(9.4);
    expect(body.velocity.x).toBeLessThan(0);
  });

  it('separates overlapping cars with an escape impulse', () => {
    const a = { position: new THREE.Vector3(), velocity: new THREE.Vector3() };
    const b = { position: new THREE.Vector3(2, 0, 0), velocity: new THREE.Vector3() };
    expect(resolveCarCollision(a, b)).toBe(true);
    expect(a.position.distanceTo(b.position)).toBeGreaterThan(2);
    expect(a.velocity.x).toBeLessThan(0);
    expect(b.velocity.x).toBeGreaterThan(0);
  });

  it('handles exact overlap instead of trapping the cars', () => {
    const a = { position: new THREE.Vector3(), velocity: new THREE.Vector3() };
    const b = { position: new THREE.Vector3(), velocity: new THREE.Vector3() };
    expect(resolveCarCollision(a, b)).toBe(true);
    expect(a.position.distanceTo(b.position)).toBeGreaterThan(0);
    expect(a.velocity.x).toBeLessThan(0);
    expect(b.velocity.x).toBeGreaterThan(0);
  });
});
