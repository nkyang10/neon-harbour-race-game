import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  DEFAULT_VOLUME,
  SETTING_KEYS,
  getStoredSetting,
  parseCar,
  parseMuted,
  parseQuality,
  parseRoute,
  parseTimeOfDay,
  parseVoiceLanguage,
  parseVolume,
  recommendedQuality,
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
    expect(parseQuality('ultra', 'low')).toBe('low');
    expect(parseQuality(null, 'medium')).toBe('medium');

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

  it('defaults quality to high when no DOM is available (Node/tests deterministic)', () => {
    expect(recommendedQuality()).toBe('high');
    expect(parseQuality(null)).toBe('high');
    expect(parseQuality('ultra')).toBe('high');
  });

  it('recommends medium on touch/mobile devices and high on desktop', () => {
    vi.stubGlobal('window', { matchMedia: () => ({ matches: false }) });
    vi.stubGlobal('navigator', {
      maxTouchPoints: 5,
      userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)',
    });
    expect(recommendedQuality()).toBe('medium');
    expect(parseQuality(null)).toBe('medium');

    vi.stubGlobal('navigator', {
      maxTouchPoints: 0,
      userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/120',
    });
    expect(recommendedQuality()).toBe('high');
    expect(parseQuality(null)).toBe('high');

    // Coarse-pointer media query without touch-point data.
    vi.stubGlobal('window', { matchMedia: () => ({ matches: true }) });
    vi.stubGlobal('navigator', { maxTouchPoints: 0, userAgent: 'Desktop' });
    expect(recommendedQuality()).toBe('medium');

    // Mobile user agent without a touch-point count (or matchMedia).
    vi.stubGlobal('window', {});
    vi.stubGlobal('navigator', {
      userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) Mobile/15E148',
    });
    expect(recommendedQuality()).toBe('medium');
  });

  it('honors stored quality values while the default follows the device', () => {
    vi.stubGlobal('window', { matchMedia: () => ({ matches: true }) });
    vi.stubGlobal('navigator', { maxTouchPoints: 5, userAgent: 'iPad' });
    const store = new Map<string, string>();
    vi.stubGlobal('localStorage', {
      getItem: (key: string) => store.get(key) ?? null,
      setItem: (key: string, value: string) => { store.set(key, value); },
    });

    const storedOrDefault = () => parseQuality(getStoredSetting(SETTING_KEYS.quality));
    expect(storedOrDefault()).toBe('medium');
    setStoredSetting(SETTING_KEYS.quality, 'low');
    expect(storedOrDefault()).toBe('low');
    setStoredSetting(SETTING_KEYS.quality, 'high');
    expect(storedOrDefault()).toBe('high');
    setStoredSetting(SETTING_KEYS.quality, 'corrupt');
    expect(storedOrDefault()).toBe('medium');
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
