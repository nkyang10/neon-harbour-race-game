import type { GameEvent, GameMode } from './types';

/** Copy used by the mode-selection and race-briefing screens. */
export interface RaceBriefing {
  readonly title: string;
  readonly subtitle: string;
  readonly objective: string;
  readonly tip: string;
}

export const RACE_BRIEFINGS: Readonly<Record<GameMode, RaceBriefing>> = {
  street: {
    title: 'STREET RACE',
    subtitle: 'Harbour Pack // 香港夜街',
    objective: 'Outrun the rivals and clear all 6 checkpoints.',
    tip: 'Save nitro for the long straight. Keep it clean.',
  },
  time: {
    title: 'TIME ATTACK',
    subtitle: 'Beat the Clock // 逐分',
    objective: 'Set the fastest lap and own the harbour record.',
    tip: 'Brake late, drift early, and protect your line.',
  },
  drift: {
    title: 'DRIFT',
    subtitle: 'Style Points // 靚車',
    objective: 'Link slides and build the biggest combo.',
    tip: 'Hold the angle through the corner; do not scrub speed.',
  },
};

/** Hong Kong-inspired sectors, in race order. */
export const CHECKPOINT_NAMES = [
  'Causeway Bay · 銅鑼灣',
  'Tsim Sha Tsui · 尖沙咀',
  'Central · 中環',
  'Wan Chai · 湾仔',
  'Mong Kok · 旺角',
  'Sky100 · 天際100',
] as const;

export const MODE_TAGLINES: Readonly<Record<GameMode, string>> = {
  street: 'Own the night. Outrun the city.',
  time: 'One clock. One clean line.',
  drift: 'Style is the fastest line. 靚到爆!',
};

export function getRaceBriefing(mode: GameMode): RaceBriefing {
  return RACE_BRIEFINGS[mode];
}

export function getModeTagline(mode: GameMode): string {
  return MODE_TAGLINES[mode];
}

/** Return a checkpoint name for a 1-based race checkpoint (1–6). */
export function getCheckpointName(checkpoint: number): string {
  const safeCheckpoint = Number.isFinite(checkpoint)
    ? Math.min(CHECKPOINT_NAMES.length, Math.max(1, Math.round(checkpoint)))
    : 1;
  return CHECKPOINT_NAMES[safeCheckpoint - 1];
}

function finiteNumber(value: GameEvent['value']): number | null {
  if (typeof value === 'number') {
    return Number.isFinite(value) ? value : null;
  }
  if (typeof value === 'string' && value.trim().length > 0) {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : null;
  }
  return null;
}

function positiveInteger(value: GameEvent['value'], fallback: number): number {
  const number = finiteNumber(value);
  return number === null ? fallback : Math.max(1, Math.round(number));
}

function formatRaceTime(seconds: number): string {
  const totalMilliseconds = Math.max(0, Math.round(seconds * 1000));
  const minutes = Math.floor(totalMilliseconds / 60000);
  const secs = Math.floor((totalMilliseconds % 60000) / 1000);
  const milliseconds = totalMilliseconds % 1000;
  return `${minutes}:${secs.toString().padStart(2, '0')}.${milliseconds.toString().padStart(3, '0')}`;
}

export function countdownCommentary(value?: GameEvent['value']): string {
  const count = finiteNumber(value);
  if (count === null || count <= 0) return 'GO! 快啲!';
  const rounded = Math.min(3, Math.max(1, Math.ceil(count)));
  if (rounded === 3) return '3 — HOLD THE LINE';
  if (rounded === 2) return '2 — ENGINES READY';
  return '1 — FINAL CALL';
}

export function checkpointCommentary(value?: GameEvent['value']): string {
  const checkpoint = Math.min(CHECKPOINT_NAMES.length, positiveInteger(value, 1));
  return `CHECKPOINT ${checkpoint}/${CHECKPOINT_NAMES.length} — ${getCheckpointName(checkpoint)}`;
}

export function lapCommentary(value?: GameEvent['value'], totalLaps = 2): string {
  const lap = positiveInteger(value, 1);
  const total = positiveInteger(totalLaps, 2);
  const message = lap >= total ? 'FINAL LAP. MAKE IT COUNT.' : 'KEEP THE LINE CLEAN.';
  return `LAP ${lap}/${total} — ${message}`;
}

export function crashCommentary(): string {
  return 'CRASH! SHAKE IT OFF // 冇問題';
}

export function nitroCommentary(): string {
  return 'NITRO — HARBOUR BURN!';
}

export function finishCommentary(value?: GameEvent['value']): string {
  const seconds = finiteNumber(value);
  return seconds === null
    ? 'FINISH — HARBOUR CONQUERED!'
    : `FINISH — ${formatRaceTime(seconds)}`;
}

export function positionCommentary(position: number, totalRacers = 4): string {
  const place = positiveInteger(position, 1);
  const total = Math.max(place, positiveInteger(totalRacers, 4));
  if (place === 1) return 'P1 — LEAD THE PACK // 領先!';
  if (place === total) return `P${place} — LAST, BUT STILL RACING.`;
  return `P${place} — KEEP THE PRESSURE ON.`;
}

export function driftComboCommentary(combo: number, score?: number): string {
  const multiplier = positiveInteger(combo, 1);
  const scoreText = score !== undefined && Number.isFinite(score)
    ? ` • ${Math.max(0, Math.round(score))} PTS`
    : '';
  if (multiplier === 1) return `DRIFT — FIND YOUR ANGLE${scoreText}`;
  if (multiplier === 2) return `DRIFT ×2 — NICE SLIDE!${scoreText}`;
  return `DRIFT ×${multiplier} — 靚到爆!${scoreText}`;
}

/** Translate a RaceGame event into display-ready commentary. */
export function eventCommentary(event: GameEvent): string {
  switch (event.type) {
    case 'countdown':
      return countdownCommentary(event.value);
    case 'go':
      return countdownCommentary(0);
    case 'checkpoint':
      return checkpointCommentary(event.value);
    case 'lap':
      return lapCommentary(event.value);
    case 'crash':
      return crashCommentary();
    case 'nitro':
      return nitroCommentary();
    case 'finish':
      return finishCommentary(event.value);
    case 'click':
      return 'SELECTED // 確定';
    default:
      return '';
  }
}

/** Alias for callers that prefer a getter-style name. */
export const getEventCommentary = eventCommentary;
