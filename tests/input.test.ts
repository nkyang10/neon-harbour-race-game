// @vitest-environment happy-dom
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { RaceCar } from '../src/game/Car';
import {
  ARROW_OR_SPACE_KEYS,
  RaceGame,
  isInteractiveTarget,
  isTextEntryTarget,
  shouldPreventGameDefault,
} from '../src/game/RaceGame';
import type { GameEvent, RaceAudio, RaceGameOptions, RaceState } from '../src/game/types';

const harnessState = vi.hoisted(() => ({
  worlds: [] as Array<Record<string, unknown>>,
  renderers: [] as Array<Record<string, unknown>>,
}));

vi.mock('three', async (importOriginal) => {
  const actual = await importOriginal<typeof import('three')>();
  class FakeWebGLRenderer {
    outputColorSpace = '';
    toneMapping = 0;
    toneMappingExposure = 1;
    disposed = false;
    disposeCalls = 0;

    constructor(_options: unknown) {
      harnessState.renderers.push(this as unknown as Record<string, unknown>);
    }
    setClearColor() {}
    setPixelRatio() {}
    setSize() {}
    render() {}
    dispose() {
      this.disposed = true;
      this.disposeCalls += 1;
    }
  }
  return { ...actual, WebGLRenderer: FakeWebGLRenderer };
});

vi.mock('../src/game/World', () => {
  const TRACK_LENGTH = 600;

  function createTrack() {
    const progressOf = (z: number) => (((z / TRACK_LENGTH) % 1) + 1) % 1;
    return {
      length: TRACK_LENGTH,
      sampleCount: 512,
      samples: Array.from({ length: 64 }, (_, index) => ({
        point: { x: 0, y: 0, z: (index / 64) * TRACK_LENGTH },
      })),
      pointAt(progress: number, lane: number) {
        return { x: lane, y: 0, z: (((progress % 1) + 1) % 1) * TRACK_LENGTH };
      },
      headingAt() {
        return 0;
      },
      nearest(position: { x: number; z: number }) {
        return {
          index: 0,
          point: { x: 0, y: 0, z: position.z },
          tangent: { x: 0, y: 0, z: 1 },
          right: { x: 1, y: 0, z: 0 },
          lateral: position.x,
          progress: progressOf(position.z),
          distance: Math.abs(position.x),
        };
      },
    };
  }

  class FakeCityWorld {
    scene = {
      children: [] as unknown[],
      add: (...objects: unknown[]) => {
        this.scene.children.push(...objects);
      },
      remove: (object: unknown) => {
        const index = this.scene.children.indexOf(object);
        if (index >= 0) this.scene.children.splice(index, 1);
      },
      traverse: (callback: (object: unknown) => void) => {
        for (const child of this.scene.children) callback(child);
      },
      clear: () => {
        this.scene.children.length = 0;
      },
    };
    track = createTrack();
    disposed = false;
    disposeCalls = 0;
    childrenAtDispose: unknown[] = [];

    constructor(public quality: string, public route: string, public timeOfDay: string) {
      harnessState.worlds.push(this as unknown as Record<string, unknown>);
    }
    setTimeOfDay() {}
    setQuality() {}
    update() {}
    dispose() {
      this.disposed = true;
      this.disposeCalls += 1;
      this.childrenAtDispose = [...this.scene.children];
      this.scene.clear();
    }
  }

  return { CityWorld: FakeCityWorld };
});

vi.mock('../src/game/ModelLoader', () => ({
  loadCarModelTemplate: async () => null,
  loadNeonLanternTemplate: async () => null,
  loadTrafficModelTemplates: async () => ({ sedan: null, taxi: null }),
}));

interface FakeWorldHandle {
  scene: { children: unknown[] };
  disposed: boolean;
  disposeCalls: number;
  childrenAtDispose: unknown[];
}

interface FakeRendererHandle {
  disposed: boolean;
  disposeCalls: number;
}

interface FakeAudio {
  unlock: ReturnType<typeof vi.fn>;
  setEngine: ReturnType<typeof vi.fn>;
  setSkid: ReturnType<typeof vi.fn>;
  play: ReturnType<typeof vi.fn>;
  stopVoice: ReturnType<typeof vi.fn>;
  setMuted: ReturnType<typeof vi.fn>;
  setVolume: ReturnType<typeof vi.fn>;
  startMusic: ReturnType<typeof vi.fn>;
  stopMusic: ReturnType<typeof vi.fn>;
}

function createFakeAudio(): FakeAudio {
  return {
    unlock: vi.fn(async () => undefined),
    setEngine: vi.fn(),
    setSkid: vi.fn(),
    play: vi.fn(),
    stopVoice: vi.fn(),
    setMuted: vi.fn(),
    setVolume: vi.fn(),
    startMusic: vi.fn(),
    stopMusic: vi.fn(),
  };
}

const frames: FrameRequestCallback[] = [];
let frameClock = 0;
const games: RaceGame[] = [];

function createGame(overrides: Partial<RaceGameOptions> = {}) {
  const audio = createFakeAudio();
  const onSteer = vi.fn();
  const states: RaceState[] = [];
  const events: GameEvent[] = [];
  const canvas = document.createElement('canvas');
  document.body.append(canvas);
  const game = new RaceGame(canvas, {
    audio: audio as unknown as RaceAudio,
    quality: 'low',
    car: 'neon',
    route: 'harbour',
    timeOfDay: 'night',
    onState: (state) => states.push(state),
    onEvent: (event) => events.push(event),
    onSteer,
    ...overrides,
  });
  games.push(game);
  return {
    game,
    audio,
    onSteer,
    states,
    events,
    latestState: (): RaceState => states[states.length - 1],
  };
}

function runFrame(ms = 50): void {
  const callback = frames.shift();
  if (!callback) throw new Error('No animation frame scheduled');
  frameClock += ms;
  callback(frameClock);
}

function runFrames(count: number, ms = 50): void {
  for (let index = 0; index < count; index += 1) runFrame(ms);
}

function keyEvent(type: 'keydown' | 'keyup', key: string, code: string): KeyboardEvent {
  return new KeyboardEvent(type, { key, code, bubbles: true, cancelable: true });
}

async function flushMicrotasks(): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, 0));
}

function element<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  attributes: Record<string, string> = {},
  parent: HTMLElement = document.body,
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  for (const [name, value] of Object.entries(attributes)) node.setAttribute(name, value);
  parent.append(node);
  return node;
}

describe('keyboard target classification', () => {
  it('treats only real text entry as typing targets', () => {
    const text = element('input', { type: 'text' });
    const search = element('input');
    const range = element('input', { type: 'range' });
    const select = element('select');
    const textarea = element('textarea');
    const editable = element('div', { contenteditable: 'true' });
    const editableChild = element('span', {}, editable);
    const button = element('button');

    for (const target of [text, search, textarea, editable, editableChild]) {
      expect(isTextEntryTarget(target)).toBe(true);
    }
    for (const target of [range, select, button, document.body, window]) {
      expect(isTextEntryTarget(target)).toBe(false);
    }
  });

  it('recognizes buttons, summaries, links, form controls and contenteditable as interactive', () => {
    const button = element('button');
    const buttonLabel = element('span', {}, button);
    const summary = element('summary');
    const link = element('a', { href: '#' });
    const range = element('input', { type: 'range' });
    const select = element('select');
    const textarea = element('textarea');
    const editable = element('div', { contenteditable: 'true' });
    const editableChild = element('span', {}, editable);
    const notEditable = element('div', { contenteditable: 'false' });
    const plain = element('div');

    for (const target of [button, buttonLabel, summary, link, range, select, textarea, editable, editableChild]) {
      expect(isInteractiveTarget(target)).toBe(true);
    }
    for (const target of [notEditable, plain, document.body, window]) {
      expect(isInteractiveTarget(target)).toBe(false);
    }
  });

  it('prevents Arrow/Space defaults only during a live race on non-interactive targets', () => {
    const button = element('button');
    const range = element('input', { type: 'range' });
    const text = element('input', { type: 'text' });
    const body = document.body;

    for (const key of ARROW_OR_SPACE_KEYS) {
      expect(shouldPreventGameDefault('racing', key, body)).toBe(true);
      expect(shouldPreventGameDefault('countdown', key, body)).toBe(true);
      expect(shouldPreventGameDefault('menu', key, body)).toBe(false);
      expect(shouldPreventGameDefault('paused', key, body)).toBe(false);
      expect(shouldPreventGameDefault('finished', key, body)).toBe(false);
      expect(shouldPreventGameDefault('racing', key, button)).toBe(false);
      expect(shouldPreventGameDefault('racing', key, range)).toBe(false);
      expect(shouldPreventGameDefault('racing', key, text)).toBe(false);
    }
    expect(shouldPreventGameDefault('racing', 'w', body)).toBe(false);
    expect(shouldPreventGameDefault('racing', 'p', button)).toBe(false);
  });
});

describe('RaceGame keyboard and steering wiring', () => {
  it('turns screen-right for ArrowRight/D and sends the matching sign to onSteer once per change', () => {
    const { game, onSteer } = createGame();
    runFrame(); // constructor frame schedules the next one
    game.start('street');
    runFrames(62);

    const before = onSteer.mock.calls.length;
    const rightDown = keyEvent('keydown', 'ArrowRight', 'ArrowRight');
    document.body.dispatchEvent(rightDown);
    expect(rightDown.defaultPrevented).toBe(true);
    runFrame();
    expect(onSteer).toHaveBeenLastCalledWith(-1);
    expect(onSteer.mock.calls.length).toBe(before + 1);

    // Repeated frames with the same steering value do not re-emit.
    runFrames(5);
    expect(onSteer.mock.calls.length).toBe(before + 1);

    document.body.dispatchEvent(keyEvent('keyup', 'ArrowRight', 'ArrowRight'));
    runFrame();
    expect(onSteer).toHaveBeenLastCalledWith(0);
    expect(onSteer.mock.calls.length).toBe(before + 2);

    const leftDown = keyEvent('keydown', 'a', 'KeyA');
    document.body.dispatchEvent(leftDown);
    expect(leftDown.defaultPrevented).toBe(false);
    runFrame();
    expect(onSteer).toHaveBeenLastCalledWith(1);
    document.body.dispatchEvent(keyEvent('keyup', 'a', 'KeyA'));
    runFrame();
    expect(onSteer).toHaveBeenLastCalledWith(0);
  });

  it('keeps Space as nitro on the canvas but leaves focused controls alone', () => {
    const { game, latestState } = createGame();
    runFrame();
    game.start('street');
    runFrames(62);
    expect(latestState().phase).toBe('racing');

    const nitroBefore = latestState().nitro;
    const space = keyEvent('keydown', ' ', 'Space');
    document.body.dispatchEvent(space);
    expect(space.defaultPrevented).toBe(true);
    runFrame();
    runFrame();
    expect(latestState().nitro).toBeLessThan(nitroBefore);
    document.body.dispatchEvent(keyEvent('keyup', ' ', 'Space'));
    runFrame();

    // A focused button owns Space (activation) and must not trigger nitro.
    const button = element('button');
    button.focus();
    const nitroAfterRelease = latestState().nitro;
    const buttonSpace = keyEvent('keydown', ' ', 'Space');
    button.dispatchEvent(buttonSpace);
    expect(buttonSpace.defaultPrevented).toBe(false);
    runFrame();
    runFrame();
    expect(latestState().nitro).toBeGreaterThanOrEqual(nitroAfterRelease);
    document.body.dispatchEvent(keyEvent('keyup', ' ', 'Space'));
  });

  it('does not swallow menu scrolling or paused arrows', () => {
    const { game, onSteer } = createGame();
    runFrame();
    const menuArrow = keyEvent('keydown', 'ArrowDown', 'ArrowDown');
    document.body.dispatchEvent(menuArrow);
    expect(menuArrow.defaultPrevented).toBe(false);
    runFrame();
    expect(onSteer).not.toHaveBeenCalled();

    game.start('street');
    runFrames(20);
    const pausedArrow = keyEvent('keydown', 'ArrowLeft', 'ArrowLeft');
    // Pause during countdown, then arrows belong to the UI again.
    game.pause();
    runFrame();
    document.body.dispatchEvent(pausedArrow);
    expect(pausedArrow.defaultPrevented).toBe(false);
    document.body.dispatchEvent(keyEvent('keyup', 'ArrowLeft', 'ArrowLeft'));
    game.dispose();
  });

  it('never emits steering outside racing/countdown and hides it on pause', () => {
    const { game, onSteer } = createGame();
    runFrame();
    document.body.dispatchEvent(keyEvent('keydown', 'd', 'KeyD'));
    runFrame();
    expect(onSteer).not.toHaveBeenCalled();

    game.start('street');
    runFrame();
    // resetRace clears keys held in the menu; a fresh press steers the race.
    expect(onSteer).not.toHaveBeenCalled();
    document.body.dispatchEvent(keyEvent('keydown', 'd', 'KeyD'));
    runFrame();
    expect(onSteer).toHaveBeenLastCalledWith(-1);
    game.pause();
    // pause clears held keys and emits 0 for the paused phase.
    expect(onSteer).toHaveBeenLastCalledWith(0);
    const pausedCalls = onSteer.mock.calls.length;
    runFrame();
    expect(onSteer).toHaveBeenLastCalledWith(0);
    expect(onSteer.mock.calls.length).toBe(pausedCalls);
    game.dispose();
  });
});

describe('RaceGame audio transitions', () => {
  it('stops voices and zeros engine/skid on start and restart so countdown is silent', () => {
    const { game, audio, latestState } = createGame();
    runFrame();
    audio.setEngine.mockClear();
    audio.setSkid.mockClear();
    audio.stopVoice.mockClear();

    game.start('street');
    expect(audio.stopVoice).toHaveBeenCalledTimes(1);
    expect(audio.setEngine).toHaveBeenCalledWith(0, 0, 0);
    expect(audio.setSkid).toHaveBeenCalledWith(0);

    runFrames(62);
    document.body.dispatchEvent(keyEvent('keydown', 'w', 'KeyW'));
    audio.setEngine.mockClear();
    runFrames(8);
    expect(latestState().speed).toBeGreaterThan(0);
    expect(audio.setEngine.mock.calls.some(([speed, rpm, throttle]) => speed > 0 || rpm > 0 || throttle > 0)).toBe(true);

    audio.setEngine.mockClear();
    audio.setSkid.mockClear();
    audio.stopVoice.mockClear();
    game.restart();
    expect(audio.stopVoice).toHaveBeenCalledTimes(1);
    expect(audio.setEngine).toHaveBeenCalledWith(0, 0, 0);
    expect(audio.setSkid).toHaveBeenCalledWith(0);

    // During the next 3s countdown no engine/skid update replays the old run.
    runFrames(40);
    expect(latestState().phase).toBe('countdown');
    for (const [speed, rpm, throttle] of audio.setEngine.mock.calls) {
      expect([speed, rpm, throttle]).toEqual([0, 0, 0]);
    }
    for (const [intensity] of audio.setSkid.mock.calls) expect(intensity).toBe(0);
    game.dispose();
  });

  it('uses recommendedQuality() when no quality option is supplied', () => {
    const desktopGame = createGame({ quality: undefined });
    expect((desktopGame.game as unknown as { quality: string }).quality).toBe('high');
    desktopGame.game.dispose();

    vi.stubGlobal('navigator', { maxTouchPoints: 5, userAgent: 'Mozilla/5.0 (iPad)' });
    const touchGame = createGame({ quality: undefined });
    expect((touchGame.game as unknown as { quality: string }).quality).toBe('medium');
    touchGame.game.dispose();
    vi.unstubAllGlobals();
  });
});

describe('RaceGame disposal', () => {
  it('detaches cars and lantern props, disposes them once, and ignores a second dispose', async () => {
    const disposeSpy = vi.spyOn(RaceCar.prototype, 'dispose');
    const { game } = createGame();
    runFrame();
    await flushMicrotasks();
    const world = harnessState.worlds[harnessState.worlds.length - 1] as unknown as FakeWorldHandle;
    const renderer = harnessState.renderers[harnessState.renderers.length - 1] as unknown as FakeRendererHandle;
    const internals = game as unknown as {
      player: RaceCar;
      lanternMetalMaterial: { dispose: () => void } | null;
      lanternGlowMaterial: { dispose: () => void } | null;
      lanternGlowGeometry: { dispose: () => void } | null;
    };
    expect(world.scene.children.length).toBeGreaterThan(0);
    expect(world.scene.children).toContain(internals.player.group);
    const metalDispose = vi.spyOn(internals.lanternMetalMaterial!, 'dispose');
    const glowDispose = vi.spyOn(internals.lanternGlowMaterial!, 'dispose');
    const geometryDispose = vi.spyOn(internals.lanternGlowGeometry!, 'dispose');

    game.dispose();

    expect(world.disposeCalls).toBe(1);
    expect(world.childrenAtDispose).toEqual([]);
    expect(renderer.disposed).toBe(true);
    expect(renderer.disposeCalls).toBe(1);
    // Player + 3 rivals + 5 traffic cars release their own GPU resources.
    expect(disposeSpy).toHaveBeenCalledTimes(9);
    expect(metalDispose).toHaveBeenCalledTimes(1);
    expect(glowDispose).toHaveBeenCalledTimes(1);
    expect(geometryDispose).toHaveBeenCalledTimes(1);

    game.dispose();
    expect(world.disposeCalls).toBe(1);
    expect(renderer.disposeCalls).toBe(1);
    expect(disposeSpy).toHaveBeenCalledTimes(9);
    disposeSpy.mockRestore();
  });
});

describe('main wiring', () => {
  const mainSource = readFileSync(resolve(process.cwd(), 'src/main.ts'), 'utf8');

  it('shares one first-gesture unlock gate and stops the intro on race start', () => {
    expect(mainSource).toContain('bindFirstGesture(window');
    expect(mainSource).not.toContain("{ once: true }");
    expect(mainSource).toContain('audio.stopVoice();');
  });

  it('routes keyboard shortcuts through the shared target guards', () => {
    expect(mainSource).toContain('isTextEntryTarget(target)');
    expect(mainSource).toContain('shouldPreventGameDefault(currentState.phase, gameKey, target)');
  });
});

beforeEach(() => {
  vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => {
    frames.push(callback);
    return frames.length;
  });
  vi.stubGlobal('cancelAnimationFrame', vi.fn());
});

afterEach(() => {
  for (const game of games.splice(0)) game.dispose();
  document.body.replaceChildren();
  vi.unstubAllGlobals();
  frames.length = 0;
  frameClock = 0;
  harnessState.worlds.length = 0;
  harnessState.renderers.length = 0;
  vi.restoreAllMocks();
});
