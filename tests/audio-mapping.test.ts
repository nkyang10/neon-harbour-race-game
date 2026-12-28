import { describe, expect, it } from 'vitest';
import { ambienceTrackFor } from '../src/audio/GameAudioManager';

describe('audio mapping coverage', () => {
  it('documents the current ambience fallbacks for incomplete route/time beds', () => {
    expect(ambienceTrackFor('harbour', 'day')).toBe('ambience_causeway_day.wav');
    expect(ambienceTrackFor('causeway', 'day')).toBe('ambience_causeway_day.wav');
    expect(ambienceTrackFor('central', 'day')).toBe('ambience_causeway_day.wav');
    expect(ambienceTrackFor('harbour', 'night')).toBe('ambience_harbour_night.wav');
    expect(ambienceTrackFor('causeway', 'night')).toBe('ambience_harbour_night.wav');
    expect(ambienceTrackFor('central', 'night')).toBe('ambience_central_night.wav');
  });
});
