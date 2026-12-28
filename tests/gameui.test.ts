// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_RACE_STATE } from '../src/game/types';
import type { RaceState } from '../src/game/types';
import { GameUI } from '../src/ui/GameUI';

interface UiHarness {
  ui: GameUI;
  root: HTMLDivElement;
  callbacks: {
    onStart: ReturnType<typeof vi.fn>;
    onResume: ReturnType<typeof vi.fn>;
    onRestart: ReturnType<typeof vi.fn>;
    onQuit: ReturnType<typeof vi.fn>;
    onPause: ReturnType<typeof vi.fn>;
    onQualityChange: ReturnType<typeof vi.fn>;
    onCarChange: ReturnType<typeof vi.fn>;
    onRouteChange: ReturnType<typeof vi.fn>;
    onTimeOfDayChange: ReturnType<typeof vi.fn>;
    onGyroToggle: ReturnType<typeof vi.fn>;
    onVolumeChange: ReturnType<typeof vi.fn>;
    onMuteChange: ReturnType<typeof vi.fn>;
    onUiSound: ReturnType<typeof vi.fn>;
    onTouch: ReturnType<typeof vi.fn>;
  };
}

let harness: UiHarness | null = null;

function setupUi(): UiHarness {
  const root = document.createElement('div');
  document.body.append(root);
  const callbacks = {
    onStart: vi.fn(),
    onResume: vi.fn(),
    onRestart: vi.fn(),
    onQuit: vi.fn(),
    onPause: vi.fn(),
    onQualityChange: vi.fn(),
    onCarChange: vi.fn(),
    onRouteChange: vi.fn(),
    onTimeOfDayChange: vi.fn(),
    onGyroToggle: vi.fn(),
    onVolumeChange: vi.fn(),
    onMuteChange: vi.fn(),
    onUiSound: vi.fn(),
    onTouch: vi.fn(),
  };
  const ui = new GameUI(root, callbacks);
  harness = { ui, root, callbacks };
  return harness;
}

function racingState(): RaceState {
  return { ...DEFAULT_RACE_STATE, phase: 'racing', mode: 'street' };
}

function dispatchPointer(
  type: 'pointerdown' | 'pointerup' | 'pointercancel' | 'pointermove',
  target: EventTarget,
  pointerId: number,
  options: { pointerType?: string; x?: number; y?: number } = {},
): void {
  const event = new Event(type, { bubbles: true, cancelable: true });
  Object.defineProperties(event, {
    pointerId: { value: pointerId },
    pointerType: { value: options.pointerType ?? 'touch' },
    button: { value: 0 },
    clientX: { value: options.x ?? 0 },
    clientY: { value: options.y ?? 0 },
  });
  target.dispatchEvent(event);
}

function dispatchKey(key: string, repeat = false): void {
  const event = new Event('keydown', { bubbles: true, cancelable: true });
  Object.defineProperties(event, {
    key: { value: key },
    repeat: { value: repeat },
  });
  document.dispatchEvent(event);
}

afterEach(() => {
  harness?.ui.destroy();
  harness?.root.remove();
  harness = null;
  document.body.replaceChildren();
});

describe('GameUI touch controls', () => {
  it('allows throttle, nitro and drift to be held simultaneously with separate pointers', () => {
    const { ui, root, callbacks } = setupUi();
    ui.update(racingState());
    const throttle = root.querySelector<HTMLButtonElement>('[data-touch="throttle"]');
    const nitro = root.querySelector<HTMLButtonElement>('[data-touch="nitro"]');
    const drift = root.querySelector<HTMLButtonElement>('[data-touch="drift"]');
    expect(throttle && nitro && drift).not.toBeNull();
    if (!throttle || !nitro || !drift) return;

    dispatchPointer('pointerdown', throttle, 1);
    expect(callbacks.onTouch).toHaveBeenLastCalledWith('throttle', true);
    callbacks.onTouch.mockClear();

    dispatchPointer('pointerdown', nitro, 2);
    expect(callbacks.onTouch).toHaveBeenLastCalledWith('nitro', true);
    expect(throttle.classList.contains('is-active')).toBe(true);
    expect(throttle.getAttribute('aria-pressed')).toBe('true');
    callbacks.onTouch.mockClear();

    dispatchPointer('pointerdown', drift, 3);
    expect(callbacks.onTouch).toHaveBeenLastCalledWith('drift', true);
    expect(throttle.classList.contains('is-active')).toBe(true);
    expect(nitro.classList.contains('is-active')).toBe(true);
    expect(drift.classList.contains('is-active')).toBe(true);
    callbacks.onTouch.mockClear();

    dispatchPointer('pointerup', document, 2);
    expect(callbacks.onTouch).toHaveBeenLastCalledWith('nitro', false);
    expect(throttle.classList.contains('is-active')).toBe(true);
    expect(drift.classList.contains('is-active')).toBe(true);
    callbacks.onTouch.mockClear();

    dispatchPointer('pointerup', document, 3);
    dispatchPointer('pointerup', document, 1);
    expect(callbacks.onTouch).toHaveBeenCalledWith('drift', false);
    expect(callbacks.onTouch).toHaveBeenCalledWith('throttle', false);
    expect(throttle.classList.contains('is-active')).toBe(false);
  });

  it('keeps the pause button clickable while a pedal is being held', () => {
    const { ui, root, callbacks } = setupUi();
    ui.update(racingState());
    const throttle = root.querySelector<HTMLButtonElement>('[data-touch="throttle"]');
    const pause = root.querySelector<HTMLButtonElement>('[data-action="pause"]');
    expect(throttle && pause).not.toBeNull();
    if (!throttle || !pause) return;

    dispatchPointer('pointerdown', throttle, 1);
    pause.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
    expect(callbacks.onPause).toHaveBeenCalledTimes(1);

    dispatchPointer('pointerup', document, 1);
  });

  it('releases active touches and buttons when the race leaves the racing phase', () => {
    const { ui, root, callbacks } = setupUi();
    ui.update(racingState());
    const throttle = root.querySelector<HTMLButtonElement>('[data-touch="throttle"]');
    if (!throttle) return;
    dispatchPointer('pointerdown', throttle, 1);
    callbacks.onTouch.mockClear();

    ui.update({ ...racingState(), phase: 'paused' });
    expect(callbacks.onTouch).toHaveBeenCalledWith('throttle', false);
    expect(throttle.classList.contains('is-active')).toBe(false);
    expect(throttle.getAttribute('aria-pressed')).toBe('false');
  });
});

describe('GameUI turn cue', () => {
  it('shows the turn cue for keyboard or gyro steering during a race', () => {
    const { ui, root } = setupUi();
    ui.update(racingState());
    const cue = root.querySelector<HTMLElement>('.nh-turn-cue');
    expect(cue).not.toBeNull();
    if (!cue) return;

    ui.setSteer(0);
    expect(cue.hidden).toBe(true);

    ui.setSteer(0.8);
    expect(cue.hidden).toBe(false);
    expect(cue.classList.contains('nh-turn-cue--right')).toBe(true);

    ui.setSteer(-0.8);
    expect(cue.hidden).toBe(false);
    expect(cue.classList.contains('nh-turn-cue--left')).toBe(true);
  });
});

describe('GameUI keyboard escape handling', () => {
  it('pauses from the countdown and ignores auto-repeat', () => {
    const { ui, callbacks } = setupUi();
    ui.update({ ...racingState(), phase: 'countdown' });

    dispatchKey('Escape');
    expect(callbacks.onPause).toHaveBeenCalledTimes(1);

    dispatchKey('Escape', true);
    expect(callbacks.onPause).toHaveBeenCalledTimes(1);
  });

  it('resumes from paused once per Escape press', () => {
    const { ui, callbacks } = setupUi();
    ui.update({ ...racingState(), phase: 'paused' });

    dispatchKey('Escape');
    expect(callbacks.onResume).toHaveBeenCalledTimes(1);
  });
});
