import { CAR_OPTIONS } from './game/Cars';
import type { CarId, Quality, RouteId, TimeOfDay } from './game/types';

export const DEFAULT_VOLUME = 0.65;

export const SETTING_KEYS = {
  quality: 'neon-harbour-quality',
  car: 'neon-harbour-car',
  route: 'neon-harbour-route',
  timeOfDay: 'neon-harbour-time-of-day',
  muted: 'neon-harbour-muted',
  volume: 'neon-harbour-volume',
  voiceLanguage: 'neon-harbour-voice-language',
} as const;

/**
 * Pick a first-run quality tier from the device. Touch/mobile devices get the
 * medium tier (the high tier eagerly requests 96 facade variants, ~30.5 MiB of
 * textures); desktops keep the high tier. Guarded so Node tests and workers
 * without DOM globals stay deterministic.
 */
export function recommendedQuality(): Quality {
  try {
    if (typeof window === 'undefined' || typeof navigator === 'undefined') return 'high';
    const touchDevice = (typeof navigator.maxTouchPoints === 'number' && navigator.maxTouchPoints > 0)
      || (typeof window.matchMedia === 'function' && window.matchMedia('(pointer: coarse)').matches);
    const mobileUserAgent = /Android|iPhone|iPad|iPod|Mobile|Silk|Kindle/i.test(navigator.userAgent ?? '');
    return touchDevice || mobileUserAgent ? 'medium' : 'high';
  } catch {
    return 'high';
  }
}

/** Read a setting without letting unavailable/blocked storage abort startup. */
export function getStoredSetting(key: string): string | null {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage.getItem(key);
  } catch {
    return null;
  }
}

/** Persist a setting without letting quota or privacy-mode errors break the game. */
export function setStoredSetting(key: string, value: string): void {
  try {
    if (typeof localStorage !== 'undefined') localStorage.setItem(key, value);
  } catch {
    // Storage is an enhancement; the in-memory setting still applies.
  }
}

export function parseVolume(raw: string | null): number {
  if (raw === null || raw.trim() === '') return DEFAULT_VOLUME;
  const value = Number(raw);
  return Number.isFinite(value) ? Math.min(1, Math.max(0, value)) : DEFAULT_VOLUME;
}

export function parseQuality(raw: string | null, fallback: Quality = recommendedQuality()): Quality {
  return raw === 'low' || raw === 'medium' || raw === 'high' ? raw : fallback;
}

export function parseCar(raw: string | null): CarId {
  return CAR_OPTIONS.some((option) => option.id === raw) ? raw as CarId : 'neon';
}

export function parseRoute(raw: string | null): RouteId {
  return raw === 'causeway' || raw === 'central' ? raw : 'harbour';
}

export function parseTimeOfDay(raw: string | null): TimeOfDay {
  return raw === 'day' ? 'day' : 'night';
}

export function parseMuted(raw: string | null): boolean {
  return raw === 'true';
}

export function parseVoiceLanguage(raw: string | null, navigatorLanguage: string): 'en' | 'yue' {
  if (raw === 'yue' || raw === 'en') return raw;
  return navigatorLanguage.toLowerCase().startsWith('zh') ? 'yue' : 'en';
}
