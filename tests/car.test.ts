import { describe, expect, it } from 'vitest';
import { RaceCar } from '../src/game/Car';
import type { CarControls } from '../src/game/Car';

const controls = (overrides: Partial<CarControls> = {}): CarControls => ({
  throttle: 0,
  brake: 0,
  steer: 0,
  drift: false,
  nitro: false,
  ...overrides,
});

describe('RaceCar physics', () => {
  it('accelerates forward under throttle', () => {
    const car = new RaceCar(0x36e6ff, true);
    car.setTransform(car.group.position, 0);
    for (let i = 0; i < 60; i += 1) car.update(1 / 60, controls({ throttle: 1 }));
    expect(car.velocity.z).toBeGreaterThan(5);
    expect(car.group.position.z).toBeGreaterThan(1);
  });

  it('brakes and reverses without producing NaN telemetry', () => {
    const car = new RaceCar(0xff4fa3);
    car.setTransform(car.group.position, 0);
    for (let i = 0; i < 30; i += 1) car.update(1 / 60, controls({ throttle: 1 }));
    for (let i = 0; i < 90; i += 1) car.update(1 / 60, controls({ brake: 1 }));
    const telemetry = car.update(1 / 60, controls());
    expect(Number.isFinite(telemetry.speed)).toBe(true);
    expect(Number.isFinite(telemetry.lateralSpeed)).toBe(true);
    expect(telemetry.forwardSpeed).toBeLessThan(0);
    expect(telemetry.speed).toBeLessThan(30);
  });

  it('steers only with speed and supports drifting', () => {
    const car = new RaceCar(0xffd166);
    car.setTransform(car.group.position, 0);
    const initialHeading = car.heading;
    car.update(1 / 60, controls({ steer: 1 }));
    expect(car.heading).toBe(initialHeading);
    let telemetry = car.update(1 / 60, controls({ throttle: 1, steer: 1, drift: true }));
    for (let i = 0; i < 90; i += 1) telemetry = car.update(1 / 60, controls({ throttle: 1, steer: 1, drift: true }));
    expect(Math.abs(car.heading - initialHeading)).toBeGreaterThan(0.1);
    expect(Number.isFinite(car.velocity.length())).toBe(true);
    expect(telemetry.drifting).toBe(true);
    expect(Math.abs(telemetry.lateralSpeed)).toBeGreaterThan(2.2);
  });

  it('allows low-speed steering to escape an obstacle', () => {
    const car = new RaceCar(0x36e6ff, true);
    car.setTransform(car.group.position, 0);
    const initialHeading = car.heading;
    car.update(1 / 60, controls({ throttle: 1, steer: 1 }));
    expect(Math.abs(car.heading - initialHeading)).toBeGreaterThan(0);
  });
});
