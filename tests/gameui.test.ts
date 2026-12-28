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

function dispatchClick(
  target: EventTarget,
  options: { detail?: number; pointerId?: number } = {},
): MouseEvent {
  const event = new MouseEvent('click', { bubbles: true, cancelable: true, detail: options.detail ?? 1 });
  if (options.pointerId !== undefined) {
    Object.defineProperty(event, 'pointerId', { value: options.pointerId });
  }
  target.dispatchEvent(event);
  return event;
}

function dispatchKey(key: string, repeat = false, target: EventTarget = document): KeyboardEvent {
  const event = new KeyboardEvent('keydown', { key, repeat, bubbles: true, cancelable: true });
  target.dispatchEvent(event);
  return event;
}

afterEach(() => {
  vi.useRealTimers();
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

  it('allows a pause tap from another pointer while a pedal is held and rolled', () => {
    const { ui, root, callbacks } = setupUi();
    ui.update(racingState());
    const throttle = root.querySelector<HTMLButtonElement>('[data-touch="throttle"]');
    const pause = root.querySelector<HTMLButtonElement>('[data-action="pause"]');
    expect(throttle && pause).not.toBeNull();
    if (!throttle || !pause) return;

    dispatchPointer('pointerdown', throttle, 1, { x: 20, y: 20 });
    // A rolling thumb (normal while holding GO) moves well past the tap threshold.
    dispatchPointer('pointermove', throttle, 1, { x: 44, y: 24 });
    callbacks.onTouch.mockClear();

    dispatchPointer('pointerdown', pause, 2);
    dispatchPointer('pointerup', document, 2);
    dispatchClick(pause);

    expect(callbacks.onPause).toHaveBeenCalledTimes(1);
    expect(callbacks.onTouch).not.toHaveBeenCalled();
    expect(throttle.classList.contains('is-active')).toBe(true);

    dispatchPointer('pointerup', document, 1);
  });

  it('suppresses the click generated by a dragged pointer but not a fresh tap', () => {
    const { ui, root, callbacks } = setupUi();
    ui.update(racingState());
    const throttle = root.querySelector<HTMLButtonElement>('[data-touch="throttle"]');
    const pause = root.querySelector<HTMLButtonElement>('[data-action="pause"]');
    expect(throttle && pause).not.toBeNull();
    if (!throttle || !pause) return;

    dispatchPointer('pointerdown', throttle, 1, { x: 20, y: 20 });
    dispatchPointer('pointermove', throttle, 1, { x: 44, y: 24 });
    dispatchPointer('pointerup', document, 1);
    const dragClick = dispatchClick(pause);
    expect(dragClick.defaultPrevented).toBe(true);
    expect(callbacks.onPause).not.toHaveBeenCalled();

    // A separate tap right afterwards still reaches the pause button.
    dispatchPointer('pointerdown', pause, 2);
    dispatchPointer('pointerup', document, 2);
    dispatchClick(pause);
    expect(callbacks.onPause).toHaveBeenCalledTimes(1);
  });

  it('does not let a new pointer clear drag suppression owned by another pointer', () => {
    const { ui, root, callbacks } = setupUi();
    ui.update(racingState());
    const throttle = root.querySelector<HTMLButtonElement>('[data-touch="throttle"]');
    const nitro = root.querySelector<HTMLButtonElement>('[data-touch="nitro"]');
    const pause = root.querySelector<HTMLButtonElement>('[data-action="pause"]');
    expect(throttle && nitro && pause).not.toBeNull();
    if (!throttle || !nitro || !pause) return;

    dispatchPointer('pointerdown', throttle, 1, { x: 20, y: 20 });
    dispatchPointer('pointermove', throttle, 1, { x: 44, y: 24 });
    dispatchPointer('pointerup', document, 1);

    // Finger 2 presses NITRO before the click synthesized for finger 1 arrives.
    dispatchPointer('pointerdown', nitro, 2);
    const dragClick = dispatchClick(pause);
    expect(dragClick.defaultPrevented).toBe(true);
    expect(callbacks.onPause).not.toHaveBeenCalled();

    dispatchPointer('pointerup', document, 2);
    dispatchClick(pause);
    expect(callbacks.onPause).toHaveBeenCalledTimes(1);
  });

  it('matches drag suppression to the pointer id carried by the click', () => {
    const { ui, root, callbacks } = setupUi();
    ui.update(racingState());
    const throttle = root.querySelector<HTMLButtonElement>('[data-touch="throttle"]');
    const nitro = root.querySelector<HTMLButtonElement>('[data-touch="nitro"]');
    const pause = root.querySelector<HTMLButtonElement>('[data-action="pause"]');
    expect(throttle && nitro && pause).not.toBeNull();
    if (!throttle || !nitro || !pause) return;

    dispatchPointer('pointerdown', throttle, 1, { x: 20, y: 20 });
    dispatchPointer('pointermove', throttle, 1, { x: 44, y: 24 });
    dispatchPointer('pointerup', document, 1);
    dispatchPointer('pointerdown', nitro, 2);
    dispatchPointer('pointerup', document, 2);

    // Both releases are recent, but pointer ids distinguish the tap from the drag click.
    const tapClick = dispatchClick(pause, { pointerId: 2 });
    expect(tapClick.defaultPrevented).toBe(false);
    expect(callbacks.onPause).toHaveBeenCalledTimes(1);

    const dragClick = dispatchClick(pause, { pointerId: 1 });
    expect(dragClick.defaultPrevented).toBe(true);
    expect(callbacks.onPause).toHaveBeenCalledTimes(1);
  });

  it('never suppresses keyboard-driven button activation after a drag', () => {
    const { ui, root, callbacks } = setupUi();
    ui.update(racingState());
    const throttle = root.querySelector<HTMLButtonElement>('[data-touch="throttle"]');
    const pause = root.querySelector<HTMLButtonElement>('[data-action="pause"]');
    expect(throttle && pause).not.toBeNull();
    if (!throttle || !pause) return;

    dispatchPointer('pointerdown', throttle, 1, { x: 20, y: 20 });
    dispatchPointer('pointermove', throttle, 1, { x: 44, y: 24 });
    dispatchPointer('pointerup', document, 1);

    // Enter/Space activation and element.click() report detail 0.
    pause.focus();
    const keyboardClick = dispatchClick(pause, { detail: 0 });
    expect(keyboardClick.defaultPrevented).toBe(false);
    expect(callbacks.onPause).toHaveBeenCalledTimes(1);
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

describe('GameUI transient message lifecycle', () => {
  it('hides the message and clears its timer when the state message empties', () => {
    vi.useFakeTimers();
    const { ui, root } = setupUi();
    const message = root.querySelector<HTMLElement>('.nh-message');
    expect(message).not.toBeNull();
    if (!message) return;

    ui.update({ ...racingState(), phase: 'paused', message: 'PAUSED' });
    expect(message.hidden).toBe(false);
    expect(message.textContent).toBe('PAUSED');
    expect(message.classList.contains('is-visible')).toBe(true);

    // Resume: the controller clears state.message before the 2.4s UI timer expires.
    vi.advanceTimersByTime(1000);
    ui.update(racingState());
    expect(message.hidden).toBe(true);
    expect(message.classList.contains('is-visible')).toBe(false);
    expect(message.textContent).toBe('');

    // The cancelled timer must not cut a later message short.
    vi.advanceTimersByTime(1);
    ui.update({ ...racingState(), message: 'LAP 2' });
    expect(message.hidden).toBe(false);
    expect(message.textContent).toBe('LAP 2');
    vi.advanceTimersByTime(2000);
    expect(message.hidden).toBe(false);
    vi.advanceTimersByTime(1500);
    expect(message.hidden).toBe(true);
  });

  it('clears the pending timer when showMessage is called with an empty string', () => {
    vi.useFakeTimers();
    const { ui, root } = setupUi();
    const message = root.querySelector<HTMLElement>('.nh-message');
    expect(message).not.toBeNull();
    if (!message) return;

    ui.showMessage('PAUSED');
    vi.advanceTimersByTime(1000);
    ui.showMessage('   ');
    expect(message.hidden).toBe(true);
    expect(message.textContent).toBe('');

    ui.showMessage('CRASH');
    vi.advanceTimersByTime(2000);
    expect(message.hidden).toBe(false);
    expect(message.textContent).toBe('CRASH');
    vi.advanceTimersByTime(500);
    expect(message.hidden).toBe(true);
  });
});

describe('GameUI turn cue', () => {
  it('points left for positive steering and right for negative steering', () => {
    const { ui, root } = setupUi();
    ui.update(racingState());
    const cue = root.querySelector<HTMLElement>('.nh-turn-cue');
    expect(cue).not.toBeNull();
    if (!cue) return;

    ui.setSteer(0);
    expect(cue.hidden).toBe(true);

    // Steering convention: +1 steers screen-left, so the cue points left.
    ui.setSteer(0.8);
    expect(cue.hidden).toBe(false);
    expect(cue.classList.contains('nh-turn-cue--left')).toBe(true);
    expect(cue.classList.contains('nh-turn-cue--right')).toBe(false);
    expect(root.dataset.steer).toBe('0.8');

    // Negative steering turns screen-right.
    ui.setSteer(-0.8);
    expect(cue.hidden).toBe(false);
    expect(cue.classList.contains('nh-turn-cue--right')).toBe(true);
    expect(cue.classList.contains('nh-turn-cue--left')).toBe(false);
    expect(root.dataset.steer).toBe('-0.8');
  });

  it('writes steering state only when the value changes', () => {
    const { ui, root } = setupUi();
    ui.update(racingState());
    const cue = root.querySelector<HTMLElement>('.nh-turn-cue');
    expect(cue).not.toBeNull();
    if (!cue) return;

    ui.setSteer(0.8);
    const toggle = vi.spyOn(cue.classList, 'toggle');
    ui.setSteer(0.8);
    expect(toggle).not.toHaveBeenCalled();
    expect(root.getAttribute('data-steer')).toBe('0.8');

    ui.setSteer(-0.8);
    expect(toggle).toHaveBeenCalled();
    expect(root.getAttribute('data-steer')).toBe('-0.8');
    toggle.mockRestore();
  });

  it('clamps and normalizes steering values', () => {
    const { ui, root } = setupUi();
    ui.update(racingState());
    ui.setSteer(4);
    expect(root.dataset.steer).toBe('1');
    ui.setSteer(Number.NaN);
    expect(root.dataset.steer).toBe('0');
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

  it('handles Escape when focus is on a range, select or button', () => {
    const { ui, root, callbacks } = setupUi();
    ui.update({ ...racingState(), phase: 'paused' });
    const volume = root.querySelector<HTMLInputElement>('[data-overlay="pause"] [data-setting="volume"]');
    const quality = root.querySelector<HTMLSelectElement>('[data-overlay="pause"] [data-setting="quality"]');
    const resume = root.querySelector<HTMLButtonElement>('[data-overlay="pause"] [data-action="resume"]');
    expect(volume && quality && resume).not.toBeNull();
    if (!volume || !quality || !resume) return;

    volume.focus();
    dispatchKey('Escape', false, volume);
    expect(callbacks.onResume).toHaveBeenCalledTimes(1);

    quality.focus();
    dispatchKey('Escape', false, quality);
    expect(callbacks.onResume).toHaveBeenCalledTimes(2);

    resume.focus();
    dispatchKey('Escape', false, resume);
    expect(callbacks.onResume).toHaveBeenCalledTimes(3);

    dispatchKey('Escape', true, resume);
    expect(callbacks.onResume).toHaveBeenCalledTimes(3);
  });

  it('pauses with Escape while racing when focus is on a button', () => {
    const { ui, root, callbacks } = setupUi();
    ui.update(racingState());
    const pause = root.querySelector<HTMLButtonElement>('[data-action="pause"]');
    expect(pause).not.toBeNull();
    if (!pause) return;

    pause.focus();
    dispatchKey('Escape', false, pause);
    expect(callbacks.onPause).toHaveBeenCalledTimes(1);
  });

  it('skips Escape only for text-entry targets', () => {
    const { ui, root, callbacks } = setupUi();
    ui.update(racingState());
    const textInput = document.createElement('input');
    textInput.type = 'text';
    const textarea = document.createElement('textarea');
    const editable = document.createElement('div');
    editable.setAttribute('contenteditable', 'true');
    editable.tabIndex = 0;
    root.append(textInput, textarea, editable);

    textInput.focus();
    dispatchKey('Escape', false, textInput);
    textarea.focus();
    dispatchKey('Escape', false, textarea);
    editable.focus();
    dispatchKey('Escape', false, editable);

    expect(callbacks.onPause).not.toHaveBeenCalled();
  });
});
