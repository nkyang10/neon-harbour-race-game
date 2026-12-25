import { describe, expect, it } from 'vitest';
import { RaceCar } from '../src/game/Car';
import { CAR_OPTIONS, getCarSpec } from '../src/game/Cars';

const controls = { throttle: 1, brake: 0, steer: 0, drift: false, nitro: false };

describe('selectable cars and characters', () => {
  it('provides distinct drivers and handling specifications', () => {
    expect(CAR_OPTIONS).toHaveLength(3);
    expect(new Set(CAR_OPTIONS.map((car) => car.character)).size).toBe(3);
    expect(new Set(CAR_OPTIONS.map((car) => car.topSpeed)).size).toBe(3);
    expect(getCarSpec('drift').acceleration).toBeGreaterThan(getCarSpec('harbour').acceleration);
    expect(getCarSpec('harbour').topSpeed).toBeGreaterThan(getCarSpec('drift').topSpeed);
  });

  it('applies a selected specification to the player physics', () => {
    const harbour = new RaceCar(getCarSpec('harbour').color, true);
    const drift = new RaceCar(getCarSpec('drift').color, true);
    harbour.setSpec(getCarSpec('harbour'));
    drift.setSpec(getCarSpec('drift'));
    for (let index = 0; index < 45; index += 1) {
      harbour.update(1 / 60, controls);
      drift.update(1 / 60, controls);
    }
    expect(drift.velocity.length()).toBeGreaterThan(harbour.velocity.length());
    expect(Number.isFinite(drift.velocity.length())).toBe(true);
  });
});
