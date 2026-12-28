import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { RaceCar } from '../src/game/Car';
import type { CarControls } from '../src/game/Car';
import { chaseCameraDesired, keyboardSteer } from '../src/game/RaceGame';

const drive = (steer: number): CarControls => ({
  throttle: 1,
  brake: 0,
  steer,
  drift: false,
  nitro: false,
});

function chaseCameraAt(position: THREE.Vector3, heading: number, speed: number): THREE.PerspectiveCamera {
  const pose = chaseCameraDesired(position, heading, speed);
  const camera = new THREE.PerspectiveCamera(62, 16 / 9, 0.1, 1200);
  camera.position.copy(pose.desired);
  camera.lookAt(pose.target);
  camera.updateMatrixWorld(true);
  camera.updateProjectionMatrix();
  return camera;
}

function projectNdcX(camera: THREE.PerspectiveCamera, point: THREE.Vector3): number {
  camera.updateMatrixWorld(true);
  camera.updateProjectionMatrix();
  return point.clone().project(camera).x;
}

/**
 * Accelerate straight from the origin, snapshot the chase view at the moment
 * steering starts, then hold one steering input for 20 frames.
 */
function steerFromChaseView(steer: number) {
  const car = new RaceCar(0x36e6ff, true);
  car.setTransform(new THREE.Vector3(0, 0, 0), 0);
  for (let frame = 0; frame < 45; frame += 1) car.update(1 / 60, drive(0));

  const startHeading = car.heading;
  const startForward = new THREE.Vector3(Math.sin(startHeading), 0, Math.cos(startHeading));
  // Screen-right basis of the chase camera (up = +Y): cross(up, -forward).
  const screenRight = new THREE.Vector3(-Math.cos(startHeading), 0, Math.sin(startHeading));
  const view = chaseCameraAt(car.group.position.clone(), startHeading, car.velocity.length());

  for (let frame = 0; frame < 20; frame += 1) car.update(1 / 60, drive(steer));

  const forward = new THREE.Vector3(Math.sin(car.heading), 0, Math.cos(car.heading));
  const ahead = car.group.position.clone().addScaledVector(forward, 2);
  ahead.y = 1;
  return {
    car,
    view,
    startHeading,
    startForward,
    screenRight,
    forward,
    ahead,
  };
}

describe('keyboard steering convention', () => {
  it('maps A/ArrowLeft to +1 (screen-left) and D/ArrowRight to -1 (screen-right)', () => {
    expect(keyboardSteer(new Set(['a']))).toBe(1);
    expect(keyboardSteer(new Set(['arrowleft']))).toBe(1);
    expect(keyboardSteer(new Set(['d']))).toBe(-1);
    expect(keyboardSteer(new Set(['arrowright']))).toBe(-1);
    expect(keyboardSteer(new Set(['a', 'd']))).toBe(0);
    expect(keyboardSteer(new Set(['w', ' ']))).toBe(0);
    expect(keyboardSteer(new Set())).toBe(0);
  });

  it('D / ArrowRight projects to the screen-right side of the chase camera', () => {
    const { car, view, startHeading, startForward, screenRight, forward, ahead } = steerFromChaseView(
      keyboardSteer(new Set(['d'])),
    );

    // Steering +1 increases heading, which rotates forward toward +X. At
    // heading 0 that is screen-left, so D must decrease heading to go right.
    expect(car.heading).toBeLessThan(startHeading);
    expect(forward.clone().sub(startForward).dot(screenRight)).toBeGreaterThan(0.05);
    expect(projectNdcX(view, ahead)).toBeGreaterThan(0.02);
  });

  it('A / ArrowLeft projects to the screen-left side of the chase camera', () => {
    const { car, view, startHeading, startForward, screenRight, forward, ahead } = steerFromChaseView(
      keyboardSteer(new Set(['a'])),
    );

    expect(car.heading).toBeGreaterThan(startHeading);
    expect(forward.clone().sub(startForward).dot(screenRight)).toBeLessThan(-0.05);
    expect(projectNdcX(view, ahead)).toBeLessThan(-0.02);
  });

  it('projects the car straight ahead when no steering key is held', () => {
    const { ahead, view } = steerFromChaseView(0);
    expect(Math.abs(projectNdcX(view, ahead))).toBeLessThan(0.02);
  });
});
