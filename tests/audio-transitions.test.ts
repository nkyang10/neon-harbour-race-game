import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { bindFirstGesture, GameAudioManager } from '../src/audio/GameAudioManager';

const audioEnv = vi.hoisted(() => {
  const calls = {
    startMusic: [] as (string | undefined)[],
    stopMusic: 0,
    dispose: 0,
  };
  let context: unknown = null;
  const state = {
    calls,
    reset() {
      calls.startMusic.length = 0;
      calls.stopMusic = 0;
      calls.dispose = 0;
      context = null;
    },
    setContext(next: unknown) {
      context = next;
    },
  };
  class FakeAudioManager {
    unlock() {
      return Promise.resolve();
    }
    getAudioContext() {
      return context;
    }
    setEngine() {}
    setSkid() {}
    setEngineScale() {}
    play() {}
    setMuted() {}
    setVolume() {}
    startMusic(mode?: string) {
      calls.startMusic.push(mode);
    }
    stopMusic() {
      calls.stopMusic += 1;
    }
    dispose() {
      calls.dispose += 1;
    }
  }
  return { state, FakeAudioManager };
});

vi.mock('../src/audio/AudioManager', () => ({ AudioManager: audioEnv.FakeAudioManager }));

class FakeParam {
  value = 0;
  cancelScheduledValues(_time: number): void {}
  setTargetAtTime(value: number, _time: number, _timeConstant: number): void {
    this.value = value;
  }
}

interface FakeSource {
  buffer: { name: string } | null;
  loop: boolean;
  playbackRate: FakeParam;
  onended: (() => void) | null;
  started: boolean;
  stopCalls: number;
  connect(node: unknown): void;
  disconnect(): void;
  start(): void;
  stop(): void;
}

function createFakeContext() {
  const sources: FakeSource[] = [];
  const context = {
    state: 'running',
    currentTime: 0,
    destination: {},
    sources,
    createGain: () => ({ gain: new FakeParam(), connect() {}, disconnect() {} }),
    createDynamicsCompressor: () => ({
      threshold: new FakeParam(),
      knee: new FakeParam(),
      ratio: new FakeParam(),
      attack: new FakeParam(),
      release: new FakeParam(),
      connect() {},
      disconnect() {},
    }),
    createBiquadFilter: () => ({
      type: '',
      frequency: new FakeParam(),
      Q: new FakeParam(),
      connect() {},
      disconnect() {},
    }),
    createBufferSource: (): FakeSource => {
      const source: FakeSource = {
        buffer: null,
        loop: false,
        playbackRate: new FakeParam(),
        onended: null,
        started: false,
        stopCalls: 0,
        connect() {},
        disconnect() {},
        start() {
          source.started = true;
        },
        stop() {
          source.stopCalls += 1;
        },
      };
      sources.push(source);
      return source;
    },
    decodeAudioData: async (data: ArrayBuffer) => {
      const name = new TextDecoder().decode(data);
      return { name, duration: 1 };
    },
    resume: async () => undefined,
    close: async () => undefined,
  };
  return context;
}

interface HeldFile {
  promise: Promise<ArrayBuffer>;
  resolve: (value: ArrayBuffer) => void;
}

let held: Map<string, HeldFile>;
let context: ReturnType<typeof createFakeContext>;
let sources: FakeSource[];

function holdFile(name: string): void {
  let resolve!: (value: ArrayBuffer) => void;
  const promise = new Promise<ArrayBuffer>((done) => {
    resolve = done;
  });
  held.set(name, { promise, resolve });
}

function releaseFile(name: string): void {
  const entry = held.get(name);
  if (!entry) throw new Error(`No held file named ${name}`);
  held.delete(name);
  entry.resolve(new TextEncoder().encode(name).buffer);
}

function fileOf(url: string): string {
  return String(url).split('/').pop() ?? String(url);
}

/** Flush fetch/decode promise chains (all fake work resolves in microtasks). */
async function settle(): Promise<void> {
  for (let round = 0; round < 3; round += 1) {
    await new Promise((resolve) => setTimeout(resolve, 0));
  }
}

async function setupAudio(): Promise<GameAudioManager> {
  audioEnv.state.reset();
  audioEnv.state.setContext(context);
  const audio = new GameAudioManager();
  await audio.unlock();
  await settle();
  return audio;
}

beforeEach(() => {
  held = new Map();
  context = createFakeContext();
  sources = context.sources;
  vi.stubGlobal('fetch', vi.fn(async (input: string) => {
    const name = fileOf(input);
    const entry = held.get(name);
    const data = await (entry ? entry.promise : Promise.resolve(new TextEncoder().encode(name).buffer));
    return {
      ok: true,
      status: 200,
      arrayBuffer: async () => data,
    };
  }));
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('audio music transitions', () => {
  it('stops the playing menu loop before switching to an uncached race track', async () => {
    const audio = await setupAudio();
    audio.startMenuMusic();
    await settle();

    const menuSource = sources.find((source) => source.buffer?.name === 'music_menu.mp3');
    expect(menuSource).toBeDefined();
    expect(menuSource?.started).toBe(true);
    expect(menuSource?.loop).toBe(true);
    expect(menuSource?.stopCalls).toBe(0);

    holdFile('music_race_night.mp3');
    audio.startMusic('street');
    await settle();

    // The old loop is stopped immediately, before the replacement decodes.
    expect(menuSource?.stopCalls).toBe(1);
    expect(audioEnv.state.calls.startMusic.length).toBeGreaterThan(0);
    expect(sources.some((source) => source.buffer?.name === 'music_race_night.mp3')).toBe(false);

    releaseFile('music_race_night.mp3');
    await settle();

    const raceSource = sources.find((source) => source.buffer?.name === 'music_race_night.mp3');
    expect(raceSource).toBeDefined();
    expect(raceSource?.started).toBe(true);
    expect(raceSource?.loop).toBe(true);
    expect(audioEnv.state.calls.stopMusic).toBeGreaterThan(0);
    audio.dispose();
  });
});

describe('audio voice transitions', () => {
  it('cancels an intro that is still loading when stopVoice runs', async () => {
    const audio = await setupAudio();
    holdFile('voice_intro_en.wav');
    audio.playVoice('intro', 'en');
    await settle();
    expect(sources.some((source) => source.buffer?.name === 'voice_intro_en.wav')).toBe(false);

    audio.stopVoice();
    releaseFile('voice_intro_en.wav');
    await settle();

    expect(sources.some((source) => source.buffer?.name === 'voice_intro_en.wav' && source.started)).toBe(false);
    audio.dispose();
  });

  it('stops an active voice line and still plays lines requested afterwards', async () => {
    const audio = await setupAudio();

    audio.playVoice('intro', 'en');
    await settle();
    const introSource = sources.find((source) => source.buffer?.name === 'voice_intro_en.wav');
    expect(introSource?.started).toBe(true);
    expect(introSource?.stopCalls).toBe(0);

    audio.stopVoice();
    expect(introSource?.stopCalls).toBe(1);

    audio.playVoice('go', 'en');
    await settle();
    const goSource = sources.find((source) => source.buffer?.name === 'voice_go_en.wav');
    expect(goSource?.started).toBe(true);
    expect(goSource?.stopCalls).toBe(0);
    audio.dispose();
  });

  it('stops active voices on dispose', async () => {
    const audio = await setupAudio();
    audio.playVoice('finalLap', 'en');
    await settle();
    const voiceSource = sources.find((source) => source.buffer?.name === 'voice_final_lap_en.wav');
    expect(voiceSource?.started).toBe(true);

    audio.dispose();
    expect(voiceSource?.stopCalls).toBe(1);
  });
});

describe('first-gesture unlock guard', () => {
  it('removes both pointerdown and keydown listeners after the first gesture', () => {
    const target = new EventTarget();
    const addSpy = vi.spyOn(target, 'addEventListener');
    const removeSpy = vi.spyOn(target, 'removeEventListener');
    const handler = vi.fn();

    bindFirstGesture(target, handler);
    expect(addSpy).toHaveBeenCalledWith('pointerdown', expect.any(Function));
    expect(addSpy).toHaveBeenCalledWith('keydown', expect.any(Function));

    const first = new Event('pointerdown');
    target.dispatchEvent(first);
    target.dispatchEvent(new Event('keydown'));
    target.dispatchEvent(new Event('pointerdown'));

    expect(handler).toHaveBeenCalledTimes(1);
    expect(handler).toHaveBeenCalledWith(first);
    expect(removeSpy).toHaveBeenCalledWith('pointerdown', expect.any(Function));
    expect(removeSpy).toHaveBeenCalledWith('keydown', expect.any(Function));
  });

  it('also releases both listeners when the first gesture is a keydown', () => {
    const target = new EventTarget();
    const handler = vi.fn();
    bindFirstGesture(target, handler);

    target.dispatchEvent(new Event('keydown'));
    target.dispatchEvent(new Event('pointerdown'));
    target.dispatchEvent(new Event('keydown'));

    expect(handler).toHaveBeenCalledTimes(1);
  });
});
