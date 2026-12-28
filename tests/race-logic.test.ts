import { describe, expect, it } from 'vitest';
import { MAX_CHECKPOINT_STEP, crossedCheckpoint } from '../src/game/RaceGame';

describe('checkpoint crossing logic', () => {
  it('detects forward crossings of intermediate checkpoints', () => {
    expect(crossedCheckpoint(0.1, 0.2, 1 / 6)).toBe(true);
    expect(crossedCheckpoint(0.49, 0.7, 0.5)).toBe(true);
    expect(crossedCheckpoint(0.8, 0.9, 5 / 6)).toBe(true);
    // A forward wrap across progress zero can cross a high checkpoint too.
    expect(crossedCheckpoint(0.82, 0.04, 5 / 6)).toBe(true);
  });

  it('does not detect reverse crossings, stops short or zero-length motion', () => {
    expect(crossedCheckpoint(0.2, 0.1, 1 / 6)).toBe(false);
    expect(crossedCheckpoint(0.1, 0.15, 1 / 6)).toBe(false);
    expect(crossedCheckpoint(0.9, 0.8, 5 / 6)).toBe(false);
    expect(crossedCheckpoint(0.3, 0.2, 1 / 6)).toBe(false);
    expect(crossedCheckpoint(0.5, 0.4, 1 / 3)).toBe(false);
    expect(crossedCheckpoint(0.5, 0.5, 0.5)).toBe(false);
  });

  it('detects the finish line only on a reachable forward wrap across progress zero', () => {
    expect(crossedCheckpoint(0.95, 0.02, 0)).toBe(true);
    expect(crossedCheckpoint(0.93, 0.03, 0)).toBe(true);
    expect(crossedCheckpoint(0.5, 0.99, 0)).toBe(false);
    expect(crossedCheckpoint(0.05, 0.95, 0)).toBe(false);
    // Reverse wrap (backwards over the line) is not a finish.
    expect(crossedCheckpoint(0.02, 0.95, 0)).toBe(false);
  });

  it('rejects implausible jumps larger than the per-frame guard', () => {
    // The production loop rejects deltas over MAX_CHECKPOINT_STEP before calling
    // the helper; the helper enforces the same contract on its own.
    expect(MAX_CHECKPOINT_STEP).toBe(0.25);
    expect(crossedCheckpoint(0.73, 0.2, 0)).toBe(false);
    expect(crossedCheckpoint(0.71, 0.1, 0)).toBe(false);
    expect(crossedCheckpoint(0.1, 0.7, 0.5)).toBe(false);
    expect(crossedCheckpoint(0.1, 0.1 + MAX_CHECKPOINT_STEP, 0.3)).toBe(true);
    expect(crossedCheckpoint(0.1, 0.1 + MAX_CHECKPOINT_STEP + 0.001, 0.3)).toBe(false);
  });

  it('does not treat a long wrap jump as an intermediate crossing', () => {
    expect(crossedCheckpoint(0.9, 0.1, 5 / 6)).toBe(false);
    expect(crossedCheckpoint(0.9, 0.1, 0.5)).toBe(false);
  });
});
