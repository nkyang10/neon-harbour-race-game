import { publicUrl } from '../baseUrl';
import { AudioManager } from './AudioManager';
import type { GameMode, RaceAudio, RouteId, TimeOfDay } from '../game/types';

export type VoiceLine = 'intro' | 'go' | 'finalLap' | 'newRecord';
export type VoiceLanguage = 'en' | 'yue';

/**
 * Ambience coverage is incomplete: every daytime route uses the Causeway day
 * bed, and Causeway night reuses the Harbour night bed.
 */
export function ambienceTrackFor(route: RouteId, timeOfDay: TimeOfDay): string {
  if (timeOfDay === 'day') return 'ambience_causeway_day.wav';
  if (route === 'central') return 'ambience_central_night.wav';
  return 'ambience_harbour_night.wav';
}

type SoundName = Parameters<RaceAudio['play']>[0];

interface LoopHandle {
  source: AudioBufferSourceNode;
  gain: GainNode;
  filter?: BiquadFilterNode;
}

const EVENT_FILES: Record<SoundName, string> = {
  countdown: 'countdown.wav',
  go: 'go.wav',
  checkpoint: 'checkpoint.wav',
  lap: 'lap.wav',
  crash: 'crash.wav',
  nitro: 'nitro.wav',
  finish: 'finish.wav',
  click: 'ui_click.wav',
};

const VOICE_FILES: Record<VoiceLine, Record<VoiceLanguage, string>> = {
  intro: { en: 'voice_intro_en.wav', yue: 'voice_intro_yue.wav' },
  go: { en: 'voice_go_en.wav', yue: 'voice_go_yue.wav' },
  // Cantonese final-lap and new-record lines are not generated yet, so both
  // languages currently share the English recordings.
  finalLap: { en: 'voice_final_lap_en.wav', yue: 'voice_final_lap_en.wav' },
  newRecord: { en: 'voice_new_record_en.wav', yue: 'voice_new_record_en.wav' },
};

const CORE_FILES = [
  ...Object.values(EVENT_FILES),
  'engine_low.wav',
  'engine_high.wav',
  'tire_skid.wav',
  'tire_roll.wav',
];

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function finiteOr(value: number, fallback: number): number {
  return Number.isFinite(value) ? value : fallback;
}

/**
 * Bind pointerdown/keydown as one shared first-gesture gate: after the first
 * event both listeners are removed, so a later keypress cannot replay unlock
 * side effects (menu music/intro) through a second listener.
 */
export function bindFirstGesture(target: EventTarget, handler: (event: Event) => void): void {
  const listener = (event: Event): void => {
    target.removeEventListener('pointerdown', listener);
    target.removeEventListener('keydown', listener);
    handler(event);
  };
  target.addEventListener('pointerdown', listener);
  target.addEventListener('keydown', listener);
}

/**
 * Sample-based game audio with the original procedural AudioManager as fallback.
 * The sample graph shares the procedural context for reliable iOS playback.
 */
export class GameAudioManager implements RaceAudio {
  private readonly procedural = new AudioManager();
  private context: AudioContext | null = null;
  private unlockPromise: Promise<void> | null = null;
  private coreLoading: Promise<void> | null = null;

  private masterGain: GainNode | null = null;
  private compressor: DynamicsCompressorNode | null = null;
  private effectsGain: GainNode | null = null;
  private musicGain: GainNode | null = null;
  private ambienceGain: GainNode | null = null;
  private voiceGain: GainNode | null = null;

  private buffers = new Map<string, AudioBuffer>();
  private loading = new Map<string, Promise<AudioBuffer | null>>();
  private loops = new Set<LoopHandle>();
  private oneShots = new Set<AudioBufferSourceNode>();
  private voiceSources = new Map<AudioBufferSourceNode, GainNode>();
  private voiceGeneration = 0;

  private musicHandle: LoopHandle | null = null;
  private musicTrack: string | null = null;
  private requestedTrack: string | null = null;
  private musicKind: 'menu' | 'race' | 'results' = 'race';
  private musicRequested = false;
  private musicMode: GameMode = 'street';

  private ambienceHandle: LoopHandle | null = null;
  private ambienceHandleTrack: string | null = null;
  private ambienceTrack: string | null = null;
  private route: RouteId = 'harbour';
  private timeOfDay: TimeOfDay = 'night';

  private engineLow: LoopHandle | null = null;
  private engineHigh: LoopHandle | null = null;
  private skid: LoopHandle | null = null;
  private roll: LoopHandle | null = null;
  private engineSpeed = 0;
  private engineRpm = 0;
  private engineThrottle = 0;
  private skidIntensity = 0;

  private volume = 0.65;
  private muted = false;
  private duckTimer: ReturnType<typeof setTimeout> | null = null;

  unlock(): Promise<void> {
    if (this.unlockPromise) return this.unlockPromise;
    this.unlockPromise = this.procedural.unlock()
      .then(() => {
        const context = this.ensureContext();
        if (!context) return;
        return context.state === 'running' ? undefined : context.resume().catch(() => undefined);
      })
      .then(() => {
        if (!this.context || this.context.state !== 'running') return;
        this.updateMasterGain();
        void this.preloadCore();
        if (this.musicRequested) this.startRequestedMusic();
        this.startAmbience();
      })
      .finally(() => {
        this.unlockPromise = null;
      });
    return this.unlockPromise;
  }

  setEngine(speed: number, rpm: number, throttle: number): void {
    this.engineSpeed = Math.max(0, finiteOr(speed, 0));
    this.engineRpm = Math.max(0, finiteOr(rpm, 0));
    this.engineThrottle = clamp(finiteOr(throttle, 0), 0, 1);
    this.procedural.setEngine(speed, rpm, throttle);
    this.updateEngineLoops();
  }

  setSkid(intensity: number): void {
    this.skidIntensity = clamp(finiteOr(intensity, 0), 0, 1);
    this.procedural.setSkid(intensity);
    this.updateSkidLoops();
  }

  play(name: SoundName): void {
    if (name !== 'click') this.duckMusic(name === 'crash' || name === 'finish' ? 0.55 : 0.3);
    const file = EVENT_FILES[name];
    if (file && this.playSample(file, this.effectsGain, name === 'click' ? 0.35 : 0.72)) return;
    this.procedural.play(name);
    if (file) void this.loadSample(file);
  }

  playVoice(line: VoiceLine, language: VoiceLanguage = 'en'): void {
    this.duckMusic(0.65);
    const file = VOICE_FILES[line][language];
    const generation = this.voiceGeneration;
    if (this.playSample(file, this.voiceGain, 0.82, true)) return;
    void this.loadSample(file).then(() => {
      // stopVoice() invalidates pending loads so an intro that was still
      // fetching cannot start after the race has moved to countdown.
      if (generation !== this.voiceGeneration) return;
      if (this.isActive() && !this.muted) this.playSample(file, this.voiceGain, 0.82, true);
    });
  }

  /** Stop all active voice lines and cancel any pending voice playback. */
  stopVoice(): void {
    this.voiceGeneration += 1;
    for (const [source, gain] of [...this.voiceSources]) {
      this.voiceSources.delete(source);
      this.oneShots.delete(source);
      source.onended = null;
      try { source.stop(); } catch { /* Already stopped. */ }
      source.disconnect();
      gain.disconnect();
    }
  }

  setMuted(muted: boolean): void {
    this.muted = muted;
    this.procedural.setMuted(muted);
    this.updateMasterGain();
  }

  setVolume(volume: number): void {
    this.volume = clamp(finiteOr(volume, 0.65), 0, 1);
    this.procedural.setVolume(volume);
    this.updateMasterGain();
  }

  setMusicContext(route: RouteId, timeOfDay: TimeOfDay): void {
    this.route = route;
    this.timeOfDay = timeOfDay;
    if (this.musicKind === 'race' && this.musicRequested) {
      this.requestedTrack = this.raceMusicTrack();
      this.startRequestedMusic();
    }
  }

  setAmbience(route: RouteId, timeOfDay: TimeOfDay): void {
    this.route = route;
    this.timeOfDay = timeOfDay;
    this.ambienceTrack = this.selectAmbienceTrack();
    this.startAmbience();
  }

  startMusic(mode?: GameMode): void {
    this.musicMode = mode ?? this.musicMode;
    this.musicKind = 'race';
    this.musicRequested = true;
    this.requestedTrack = this.raceMusicTrack();
    this.startRequestedMusic();
  }

  startMenuMusic(): void {
    this.musicKind = 'menu';
    this.musicRequested = true;
    this.requestedTrack = 'music_menu.mp3';
    this.startRequestedMusic();
  }

  startResultsMusic(): void {
    this.musicKind = 'results';
    this.musicRequested = true;
    this.requestedTrack = 'music_results.mp3';
    this.startRequestedMusic();
  }

  stopMusic(): void {
    this.musicRequested = false;
    this.requestedTrack = null;
    this.procedural.stopMusic();
    this.stopMusicLoop();
  }

  dispose(): void {
    this.musicRequested = false;
    this.stopVoice();
    if (this.duckTimer) clearTimeout(this.duckTimer);
    this.duckTimer = null;
    this.procedural.dispose();
    for (const handle of [...this.loops]) this.stopLoop(handle);
    for (const source of [...this.oneShots]) {
      try { source.stop(); } catch { /* Already stopped. */ }
      source.disconnect();
    }
    this.oneShots.clear();
    this.buffers.clear();
    this.loading.clear();
    this.context = null;
    this.masterGain = null;
    this.compressor = null;
    this.effectsGain = null;
    this.musicGain = null;
    this.ambienceGain = null;
    this.voiceGain = null;
    // The procedural manager owns and closes the shared context.
  }

  private ensureContext(): AudioContext | null {
    if (this.context && this.context.state !== 'closed') return this.context;
    const context = this.procedural.getAudioContext();
    if (!context) return null;
    try {
      this.context = context;
      if (!this.masterGain) this.createGraph(context);
      return context;
    } catch {
      this.context = null;
      return null;
    }
  }

  private createGraph(context: AudioContext): void {
    const master = context.createGain();
    master.gain.value = this.muted ? 0 : this.volume * 0.8;
    const effects = context.createGain();
    const music = context.createGain();
    const ambience = context.createGain();
    const voice = context.createGain();
    effects.gain.value = 0.75;
    music.gain.value = 1;
    ambience.gain.value = 0.35;
    voice.gain.value = 0.9;
    effects.connect(master);
    music.connect(master);
    ambience.connect(master);
    voice.connect(master);
    if (typeof context.createDynamicsCompressor === 'function') {
      const compressor = context.createDynamicsCompressor();
      compressor.threshold.value = -14;
      compressor.knee.value = 16;
      compressor.ratio.value = 5;
      compressor.attack.value = 0.004;
      compressor.release.value = 0.22;
      master.connect(compressor);
      compressor.connect(context.destination);
      this.compressor = compressor;
    } else {
      master.connect(context.destination);
    }
    this.masterGain = master;
    this.effectsGain = effects;
    this.musicGain = music;
    this.ambienceGain = ambience;
    this.voiceGain = voice;
  }

  private async loadSample(file: string): Promise<AudioBuffer | null> {
    const cached = this.buffers.get(file);
    if (cached) return cached;
    const existing = this.loading.get(file);
    if (existing) return existing;
    const context = this.context;
    if (!context) return null;
    const promise = (async () => {
      const response = await fetch(publicUrl(`audio/${file}`));
      // Capacitor's custom iOS scheme can report status 0 for a successful local read.
      if (!response.ok && response.status !== 0) {
        console.warn(`[Neon Audio] ${file} returned HTTP ${response.status}`);
        return null;
      }
      const data = await response.arrayBuffer();
      if (data.byteLength === 0) {
        console.warn(`[Neon Audio] ${file} returned an empty response`);
        return null;
      }
      const buffer = await context.decodeAudioData(data);
      this.buffers.set(file, buffer);
      return buffer;
    })().catch((error) => {
      console.warn(`[Neon Audio] Failed to load ${file}`, error);
      return null;
    }).finally(() => {
      this.loading.delete(file);
    });
    this.loading.set(file, promise);
    return promise;
  }

  private preloadCore(): Promise<void> {
    if (this.coreLoading) return this.coreLoading;
    this.coreLoading = Promise.all(CORE_FILES.map((file) => this.loadSample(file)))
      .then(() => {
        this.createEngineLoops();
        this.createSkidLoops();
        if (this.musicRequested) this.startRequestedMusic();
      })
      .finally(() => {
        this.coreLoading = null;
      });
    return this.coreLoading;
  }

  private playSample(file: string, destination: AudioNode | null, volume: number, voice = false): boolean {
    const context = this.context;
    const buffer = this.buffers.get(file);
    if (!context || !buffer || !destination || !this.isActive() || this.muted) return false;
    try {
      const source = context.createBufferSource();
      const gain = context.createGain();
      source.buffer = buffer;
      gain.gain.value = volume;
      source.connect(gain);
      gain.connect(destination);
      this.oneShots.add(source);
      if (voice) this.voiceSources.set(source, gain);
      source.onended = () => {
        this.oneShots.delete(source);
        this.voiceSources.delete(source);
        source.disconnect();
        gain.disconnect();
      };
      source.start();
      return true;
    } catch {
      return false;
    }
  }

  private createLoop(file: string, destination: AudioNode | null, volume: number, filterFrequency?: number): LoopHandle | null {
    const context = this.context;
    const buffer = this.buffers.get(file);
    if (!context || !buffer || !destination || !this.isActive()) return null;
    try {
      const source = context.createBufferSource();
      const gain = context.createGain();
      source.buffer = buffer;
      source.loop = true;
      gain.gain.value = volume;
      source.connect(gain);
      let filter: BiquadFilterNode | undefined;
      if (filterFrequency) {
        filter = context.createBiquadFilter();
        filter.type = 'bandpass';
        filter.frequency.value = filterFrequency;
        filter.Q.value = 0.7;
        gain.connect(filter);
        filter.connect(destination);
      } else {
        gain.connect(destination);
      }
      const handle: LoopHandle = { source, gain, filter };
      this.loops.add(handle);
      source.start();
      return handle;
    } catch {
      return null;
    }
  }

  private stopLoop(handle: LoopHandle): void {
    this.loops.delete(handle);
    try { handle.source.stop(); } catch { /* Already stopped. */ }
    handle.source.disconnect();
    handle.gain.disconnect();
    handle.filter?.disconnect();
  }

  private startMusicLoop(track: string): void {
    if (this.musicHandle && this.musicTrack === track) return;
    this.stopMusicLoop();
    const handle = this.createLoop(track, this.musicGain, 0.55);
    if (handle) {
      this.musicHandle = handle;
      this.musicTrack = track;
    }
  }

  private stopMusicLoop(): void {
    if (this.musicHandle) this.stopLoop(this.musicHandle);
    this.musicHandle = null;
    this.musicTrack = null;
  }

  private startRequestedMusic(): void {
    if (!this.musicRequested || !this.requestedTrack) return;
    const track = this.requestedTrack;
    if (!this.isActive()) {
      this.stopMusicLoop();
      this.procedural.startMusic(this.musicMode);
      return;
    }
    if (this.buffers.has(track)) {
      this.procedural.stopMusic();
      this.startMusicLoop(track);
      return;
    }
    // Switching to an uncached track must not leave the previous loop (for
    // example menu music) playing under the countdown while the sample loads
    // or if the fetch fails.
    this.stopMusicLoop();
    this.procedural.startMusic(this.musicMode);
    void this.loadSample(track).then((buffer) => {
      if (buffer && this.musicRequested && this.requestedTrack === track && this.isActive()) {
        this.procedural.stopMusic();
        this.startMusicLoop(track);
      }
    });
  }

  private raceMusicTrack(): string {
    return this.timeOfDay === 'day' ? 'music_race_day.mp3' : 'music_race_night.mp3';
  }

  private selectAmbienceTrack(): string {
    return ambienceTrackFor(this.route, this.timeOfDay);
  }

  private startAmbience(): void {
    if (!this.isActive() || !this.ambienceTrack) return;
    if (this.ambienceHandle && this.ambienceHandleTrack === this.ambienceTrack) return;
    if (!this.buffers.has(this.ambienceTrack)) {
      const track = this.ambienceTrack;
      void this.loadSample(track).then((buffer) => {
        if (buffer && this.ambienceTrack === track) this.startAmbience();
      });
      return;
    }
    if (this.ambienceHandle) this.stopLoop(this.ambienceHandle);
    this.ambienceHandle = this.createLoop(this.ambienceTrack, this.ambienceGain, 0.18);
    this.ambienceHandleTrack = this.ambienceHandle ? this.ambienceTrack : null;
  }

  private createEngineLoops(): void {
    if (this.engineLow || this.engineHigh) return;
    this.engineLow = this.createLoop('engine_low.wav', this.effectsGain, 0);
    this.engineHigh = this.createLoop('engine_high.wav', this.effectsGain, 0);
    this.updateEngineLoops();
    // The synthesized oscillator engine is fallback-only; silence it while the
    // real sample loops are live so no bitly metallic layer bleeds through.
    this.procedural.setEngineScale(this.engineLow || this.engineHigh ? 0 : 1);
  }

  private createSkidLoops(): void {
    if (this.skid || this.roll) return;
    this.skid = this.createLoop('tire_skid.wav', this.effectsGain, 0, 1200);
    this.roll = this.createLoop('tire_roll.wav', this.effectsGain, 0);
    this.updateSkidLoops();
  }

  private updateEngineLoops(): void {
    const rpm = clamp(this.engineRpm > 2 ? this.engineRpm / 7000 : this.engineRpm, 0, 1);
    const speed = clamp(this.engineSpeed > 1 ? this.engineSpeed / 320 : this.engineSpeed, 0, 1);
    const throttle = this.engineThrottle;
    const load = throttle * (0.35 + rpm * 0.65);
    if (this.engineLow) {
      this.setParam(this.engineLow.gain.gain, (0.014 + load * 0.03 + (1 - rpm) * 0.008) * (speed > 0.01 ? 1 : 0.45), 0.05);
      this.setParam(this.engineLow.source.playbackRate, 0.7 + rpm * 0.6, 0.05);
    }
    if (this.engineHigh) {
      this.setParam(this.engineHigh.gain.gain, rpm * (0.014 + throttle * 0.07), 0.05);
      this.setParam(this.engineHigh.source.playbackRate, 0.8 + rpm * 0.45, 0.05);
    }
    if (this.roll) this.setParam(this.roll.gain.gain, speed * 0.035, 0.06);
  }

  private updateSkidLoops(): void {
    const intensity = this.skidIntensity;
    if (this.skid) {
      this.setParam(this.skid.gain.gain, intensity ** 1.5 * 0.11, 0.035);
      this.setParam(this.skid.source.playbackRate, 0.75 + intensity * 0.5, 0.04);
      if (this.skid.filter) this.setParam(this.skid.filter.frequency, 700 + intensity * 2200, 0.04);
    }
  }

  private updateMasterGain(): void {
    if (this.masterGain) this.setParam(this.masterGain.gain, this.muted ? 0 : this.volume * 0.8, 0.025);
  }

  private duckMusic(duration = 0.35): void {
    if (!this.context) return;
    if (this.duckTimer) clearTimeout(this.duckTimer);
    if (this.musicGain) this.setParam(this.musicGain.gain, 0.35, 0.04);
    if (this.ambienceGain) this.setParam(this.ambienceGain.gain, 0.12, 0.04);
    this.duckTimer = setTimeout(() => {
      if (this.musicGain) this.setParam(this.musicGain.gain, 1, 0.18);
      if (this.ambienceGain) this.setParam(this.ambienceGain.gain, 0.35, 0.18);
      this.duckTimer = null;
    }, duration * 1000);
  }

  private setParam(param: AudioParam, value: number, timeConstant: number): void {
    if (!this.context) return;
    try {
      const now = this.context.currentTime;
      param.cancelScheduledValues(now);
      param.setTargetAtTime(value, now, timeConstant);
    } catch {
      try { param.value = value; } catch { /* Incomplete Web Audio. */ }
    }
  }

  private isActive(): boolean {
    return this.context?.state === 'running';
  }
}

export default GameAudioManager;
