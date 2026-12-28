import { describe, expect, it } from 'vitest';
import { crossedCheckpoint } from '../src/game/RaceGame';

describe('checkpoint crossing logic', () => {
  it('detects forward crossings of intermediate checkpoints', () => {
    expect(crossedCheckpoint(0.1, 0.2, 1 / 6)).toBe(true);
    expect(crossedCheckpoint(0.49, 0.7, 0.5)).toBe(true);
    expect(crossedCheckpoint(0.8, 0.9, 5 / 6)).toBe(true);
  });

  it('does not detect reverse crossings or progress that stops short', () => {
    expect(crossedCheckpoint(0.2, 0.1, 1 / 6)).toBe(false);
    expect(crossedCheckpoint(0.1, 0.15, 1 / 6)).toBe(false);
    expect(crossedCheckpoint(0.9, 0.8, 5 / 6)).toBe(false);
  });

  it('detects the finish line only on a forward wrap across progress zero', () => {
    expect(crossedCheckpoint(0.95, 0.02, 0)).toBe(true);
    expect(crossedCheckpoint(0.73, 0.2, 0)).toBe(true);
    expect(crossedCheckpoint(0.5, 0.99, 0)).toBe(false);
    expect(crossedCheckpoint(0.05, 0.95, 0)).toBe(false);
    expect(crossedCheckpoint(0.71, 0.1, 0)).toBe(false);
  });

  it('does not treat a long wrap jump as an intermediate crossing in reverse', () => {
    expect(crossedCheckpoint(0.9, 0.1, 5 / 6)).toBe(false);
    expect(crossedCheckpoint(0.9, 0.1, 0.5)).toBe(false);
  });
});
