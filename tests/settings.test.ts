import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  DEFAULT_VOLUME,
  getStoredSetting,
  parseCar,
  parseMuted,
  parseQuality,
  parseRoute,
  parseTimeOfDay,
  parseVoiceLanguage,
  parseVolume,
  setStoredSetting,
} from '../src/settings';

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('stored settings validation', () => {
  it('falls back to the default for missing, empty, corrupt and non-finite volumes', () => {
    expect(parseVolume(null)).toBe(DEFAULT_VOLUME);
    expect(parseVolume('')).toBe(DEFAULT_VOLUME);
    expect(parseVolume('abc')).toBe(DEFAULT_VOLUME);
    expect(parseVolume('NaN')).toBe(DEFAULT_VOLUME);
    expect(parseVolume('Infinity')).toBe(DEFAULT_VOLUME);
  });

  it('clamps valid volume values to the mixer range', () => {
    expect(parseVolume('0')).toBe(0);
    expect(parseVolume('0.4')).toBe(0.4);
    expect(parseVolume('1')).toBe(1);
    expect(parseVolume('-2')).toBe(0);
    expect(parseVolume('9')).toBe(1);
  });

  it('validates every enumerated setting', () => {
    expect(parseQuality('low')).toBe('low');
    expect(parseQuality('medium')).toBe('medium');
    expect(parseQuality('high')).toBe('high');
    expect(parseQuality('ultra')).toBe('high');
    expect(parseQuality(null)).toBe('high');

    expect(parseCar('harbour')).toBe('harbour');
    expect(parseCar('drift')).toBe('drift');
    expect(parseCar('nonexistent')).toBe('neon');

    expect(parseRoute('causeway')).toBe('causeway');
    expect(parseRoute('central')).toBe('central');
    expect(parseRoute('unknown')).toBe('harbour');

    expect(parseTimeOfDay('day')).toBe('day');
    expect(parseTimeOfDay('dusk')).toBe('night');
    expect(parseMuted('true')).toBe(true);
    expect(parseMuted('false')).toBe(false);
    expect(parseMuted('yes')).toBe(false);
  });

  it('chooses Cantonese for Chinese browsers unless a valid preference exists', () => {
    expect(parseVoiceLanguage('yue', 'en-US')).toBe('yue');
    expect(parseVoiceLanguage('en', 'zh-HK')).toBe('en');
    expect(parseVoiceLanguage(null, 'zh-HK')).toBe('yue');
    expect(parseVoiceLanguage(null, 'en-GB')).toBe('en');
    expect(parseVoiceLanguage('fr', 'zh-CN')).toBe('yue');
  });

  it('survives blocked storage and round-trips available storage', () => {
    vi.stubGlobal('localStorage', {
      getItem: () => {
        throw new Error('blocked');
      },
      setItem: () => {
        throw new Error('quota');
      },
    });
    expect(getStoredSetting('anything')).toBeNull();
    expect(() => setStoredSetting('anything', 'value')).not.toThrow();

    const store = new Map<string, string>();
    vi.stubGlobal('localStorage', {
      getItem: (key: string) => store.get(key) ?? null,
      setItem: (key: string, value: string) => { store.set(key, value); },
    });
    setStoredSetting('volume', '0.35');
    expect(getStoredSetting('volume')).toBe('0.35');
    expect(parseVolume(getStoredSetting('volume'))).toBe(0.35);
  });
});
