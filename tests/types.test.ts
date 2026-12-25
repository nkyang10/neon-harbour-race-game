import { describe, expect, it } from 'vitest';
import { DEFAULT_RACE_STATE } from '../src/game/types';

describe('race state defaults', () => {
  it('starts in a safe menu state', () => {
    expect(DEFAULT_RACE_STATE.phase).toBe('menu');
    expect(DEFAULT_RACE_STATE.speed).toBe(0);
    expect(DEFAULT_RACE_STATE.nitro).toBe(100);
    expect(DEFAULT_RACE_STATE.totalLaps).toBeGreaterThan(0);
    expect(DEFAULT_RACE_STATE.totalCheckpoints).toBeGreaterThan(0);
    expect(DEFAULT_RACE_STATE.route).toBe('harbour');
    expect(DEFAULT_RACE_STATE.timeOfDay).toBe('night');
  });

  it('provides independent state copies', () => {
    const first = { ...DEFAULT_RACE_STATE };
    const second = { ...DEFAULT_RACE_STATE };
    first.speed = 120;
    expect(second.speed).toBe(0);
  });
});
