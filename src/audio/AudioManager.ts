import type { GameMode, RaceAudio } from '../game/types';

type SoundName = Parameters<RaceAudio['play']>[0];
type AudioContextConstructor = new () => AudioContext;

interface ToneOptions {
  type?: OscillatorType;
  volume?: number;
  endFrequency?: number;
  delay?: number;
  attack?: number;
  filterFrequency?: number;
  music?: boolean;
}

interface NoiseOptions {
  volume?: number;
  delay?: number;
  filterType?: BiquadFilterType;
  frequency?: number;
  endFrequency?: number;
  music?: boolean;
}

const CHORD_PROGRESSIONS: Record<GameMode, readonly (readonly number[])[]> = {
  street: [
    [57, 60, 64], // A minor
    [53, 57, 60], // F major
    [48, 52, 55], // C major
    [55, 59, 62], // G major
  ],
  time: [
    [50, 53, 57], // D minor
    [46, 50, 53], // B-flat major
    [48, 52, 55], // C major
    [55, 59, 62], // G major
  ],
  drift: [
    [45, 48, 52], // A minor
    [41, 45, 48], // F major
    [43, 47, 50], // G major
    [40, 43, 47], // E minor
  ],
};

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function finiteOr(value: number, fallback: number): number {
  return Number.isFinite(value) ? value : fallback;
}

function midiToFrequency(note: number): number {
  return 440 * 2 ** ((note - 69) / 12);
}

function getAudioContextConstructor(): AudioContextConstructor | null {
  // globalThis also works in workers and non-browser test environments. The
  // webkit prefix is still used by some older Safari versions.
  const scope = globalThis as unknown as {
    AudioContext?: AudioContextConstructor;
    webkitAudioContext?: AudioContextConstructor;
  };
  return scope.AudioContext ?? scope.webkitAudioContext ?? null;
}

/**
 * Procedural race audio built entirely from Web Audio nodes.
 *
 * No AudioContext is created by the constructor or by ordinary game updates.
 * Call unlock() from a pointer/key gesture; until then all audible methods are
 * safe no-ops and settings are retained for the first successful unlock.
 */
export class AudioManager implements RaceAudio {
  private context: AudioContext | null = null;
  private unlockPromise: Promise<void> | null = null;
  private unlocked = false;

  private masterGain: GainNode | null = null;
  private compressor: DynamicsCompressorNode | null = null;
  private effectsBus: GainNode | null = null;
  private musicBus: GainNode | null = null;

  private engineGain: GainNode | null = null;
  private engineMix: GainNode | null = null;
  private engineFilter: BiquadFilterNode | null = null;
  private engineOscillators: OscillatorNode[] = [];
  private engineScale = 1;
  private continuousStarted = false;

  private skidGain: GainNode | null = null;
  private skidFilter: BiquadFilterNode | null = null;
  private skidSource: AudioBufferSourceNode | null = null;
  private noiseBuffer: AudioBuffer | null = null;

  private volume = 0.65;
  private muted = false;
  private engineSpeed = 0;
  private engineRpm = 0;
  private engineThrottle = 0;
  private skidIntensity = 0;

  private musicRequested = false;
  private musicPlaying = false;
  private musicMode: GameMode = 'street';
  private musicTimer: ReturnType<typeof setInterval> | null = null;
  private musicNextNoteTime = 0;
  private musicStep = 0;
  private musicSources = new Set<AudioScheduledSourceNode>();

  unlock(): Promise<void> {
    if (this.unlockPromise) return this.unlockPromise;

    this.unlockPromise = this.performUnlock()
      .catch(() => undefined)
      .finally(() => {
        this.unlockPromise = null;
      });
    return this.unlockPromise;
  }

  /** Expose the unlocked context so sample-based audio can share the same iOS audio session. */
  getAudioContext(): AudioContext | null {
    return this.context;
  }

  setEngine(speed: number, rpm: number, throttle: number): void {
    this.engineSpeed = Math.max(0, finiteOr(speed, 0));
    this.engineRpm = Math.max(0, finiteOr(rpm, 0));
    this.engineThrottle = clamp(finiteOr(throttle, 0), 0, 1);
    this.updateEngine();
  }

  /**
   * Attenuate the synthesized fallback engine. GameAudioManager sets this to 0
   * while sample loops are live so the oscillators never bleed through.
   */
  setEngineScale(scale: number): void {
    this.engineScale = clamp(finiteOr(scale, 1), 0, 1);
    this.updateEngine();
  }

  setSkid(intensity: number): void {
    this.skidIntensity = clamp(finiteOr(intensity, 0), 0, 1);
    this.updateSkid();
  }

  play(name: SoundName): void {
    if (!this.isActive() || this.muted) return;

    try {
      switch (name) {
        case 'countdown':
          this.playTone(440, 0.12, { type: 'square', volume: 0.075 });
          this.playTone(660, 0.1, { type: 'square', volume: 0.045, delay: 0.13 });
          break;
        case 'go':
          this.playTone(660, 0.16, { type: 'square', volume: 0.08 });
          this.playTone(880, 0.22, { type: 'square', volume: 0.075, delay: 0.1 });
          this.playTone(1320, 0.28, { type: 'sine', volume: 0.055, delay: 0.2 });
          break;
        case 'checkpoint':
          this.playTone(659.25, 0.1, { volume: 0.065 });
          this.playTone(880, 0.12, { volume: 0.065, delay: 0.07 });
          this.playTone(1108.73, 0.18, { volume: 0.055, delay: 0.14 });
          break;
        case 'lap':
          this.playTone(523.25, 0.12, { type: 'triangle', volume: 0.07 });
          this.playTone(659.25, 0.12, { type: 'triangle', volume: 0.07, delay: 0.09 });
          this.playTone(783.99, 0.14, { type: 'triangle', volume: 0.07, delay: 0.18 });
          this.playTone(1046.5, 0.24, { type: 'sine', volume: 0.06, delay: 0.27 });
          break;
        case 'crash':
          this.playNoise(0.42, {
            volume: 0.2,
            filterType: 'lowpass',
            frequency: 1800,
            endFrequency: 180,
          });
          this.playTone(130, 0.38, {
            type: 'sawtooth',
            volume: 0.12,
            endFrequency: 42,
            filterFrequency: 700,
          });
          break;
        case 'nitro':
          this.playNoise(0.48, {
            volume: 0.11,
            filterType: 'highpass',
            frequency: 500,
            endFrequency: 4200,
          });
          this.playTone(180, 0.42, {
            type: 'sawtooth',
            volume: 0.065,
            endFrequency: 920,
            filterFrequency: 1800,
          });
          break;
        case 'finish':
          [523.25, 659.25, 783.99, 1046.5, 1318.51].forEach((frequency, index) => {
            this.playTone(frequency, index === 4 ? 0.5 : 0.16, {
              type: index % 2 === 0 ? 'triangle' : 'sine',
              volume: 0.075,
              delay: index * 0.11,
            });
          });
          break;
        case 'click':
          this.playTone(920, 0.045, { volume: 0.035, attack: 0.003 });
          break;
      }
    } catch {
      // Audio is an enhancement; a partially implemented Web Audio backend
      // must not interrupt gameplay.
    }
  }

  setMuted(muted: boolean): void {
    this.muted = muted;
    this.updateMasterGain();
  }

  setVolume(volume: number): void {
    this.volume = clamp(finiteOr(volume, 0.65), 0, 1);
    this.updateMasterGain();
  }

  startMusic(mode?: GameMode): void {
    const nextMode = mode ?? this.musicMode;
    const modeChanged = nextMode !== this.musicMode;
    this.musicMode = nextMode;
    this.musicRequested = true;

    if (!this.isActive()) {
      this.stopMusicScheduler();
      return;
    }
    if (modeChanged && this.musicPlaying) this.stopMusicScheduler();
    this.startMusicScheduler();
  }

  stopMusic(): void {
    this.musicRequested = false;
    this.stopMusicScheduler();
  }

  /** Release all nodes and close the context when the owner is destroyed. */
  dispose(): void {
    this.musicRequested = false;
    this.releaseGraph();
    const context = this.context;
    this.context = null;
    this.unlocked = false;
    if (context && context.state !== 'closed') {
      try {
        void context.close().catch(() => undefined);
      } catch {
        // Closing is best-effort during teardown.
      }
    }
  }

  private async performUnlock(): Promise<void> {
    const Context = getAudioContextConstructor();
    if (!Context) {
      this.unlocked = false;
      return;
    }

    if (!this.context || this.context.state === 'closed') {
      if (this.context) {
        this.releaseGraph();
        this.context = null;
      }
      try {
        const context = new Context();
        this.context = context;
        this.createGraph(context);
      } catch {
        this.releaseGraph();
        this.context = null;
        this.unlocked = false;
        return;
      }
    }

    const context = this.context;
    try {
      if (context.state !== 'running') await context.resume();
    } catch {
      this.unlocked = false;
      return;
    }

    if (context.state !== 'running') {
      this.unlocked = false;
      return;
    }

    this.unlocked = true;
    this.updateMasterGain();
    this.updateEngine();
    this.updateSkid();
    this.startContinuousSources();
    if (this.musicRequested) this.startMusicScheduler();
  }

  private createGraph(context: AudioContext): void {
    const master = context.createGain();
    const effects = context.createGain();
    const music = context.createGain();
    master.gain.value = this.muted ? 0 : this.volume * 0.8;
    effects.gain.value = 0.8;
    music.gain.value = 0;
    effects.connect(master);
    music.connect(master);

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
    this.effectsBus = effects;
    this.musicBus = music;

    this.createEngine(context, master);

    // Noise is optional on incomplete Web Audio implementations; the engine
    // and tonal effects can still work when buffer sources are unavailable.
    if (typeof context.createBuffer === 'function' && typeof context.createBufferSource === 'function') {
      try {
        this.noiseBuffer = this.createNoiseBuffer(context);
        this.createSkid(context, master);
      } catch {
        this.clearSkid();
        this.noiseBuffer = null;
      }
    }
  }

  private createEngine(context: AudioContext, destination: AudioNode): void {
    const primary = context.createOscillator();
    const secondary = context.createOscillator();
    const sub = context.createOscillator();
    primary.type = 'sawtooth';
    secondary.type = 'square';
    sub.type = 'triangle';
    primary.frequency.value = 55;
    secondary.frequency.value = 110;
    sub.frequency.value = 27.5;

    const mix = context.createGain();
    const filter = context.createBiquadFilter();
    const gain = context.createGain();
    mix.gain.value = 0.42;
    filter.type = 'lowpass';
    filter.frequency.value = 500;
    filter.Q.value = 0.8;
    gain.gain.value = 0;

    primary.connect(mix);
    secondary.connect(mix);
    sub.connect(mix);
    mix.connect(filter);
    filter.connect(gain);
    gain.connect(destination);

    this.engineOscillators = [primary, secondary, sub];
    this.engineMix = mix;
    this.engineFilter = filter;
    this.engineGain = gain;
  }

  private createSkid(context: AudioContext, destination: AudioNode): void {
    if (!this.noiseBuffer) return;
    const source = context.createBufferSource();
    const filter = context.createBiquadFilter();
    const gain = context.createGain();
    source.buffer = this.noiseBuffer;
    source.loop = true;
    filter.type = 'bandpass';
    filter.frequency.value = 1200;
    filter.Q.value = 0.7;
    gain.gain.value = 0;
    source.connect(filter);
    filter.connect(gain);
    gain.connect(destination);
    this.skidSource = source;
    this.skidFilter = filter;
    this.skidGain = gain;
  }

  private createNoiseBuffer(context: AudioContext): AudioBuffer {
    const length = Math.max(1, Math.floor(context.sampleRate * 2));
    const buffer = context.createBuffer(1, length, context.sampleRate);
    const data = buffer.getChannelData(0);
    let brown = 0;
    for (let index = 0; index < length; index += 1) {
      const white = Math.random() * 2 - 1;
      brown = (brown + white * 0.02) / 1.02;
      data[index] = clamp(white * 0.72 + brown * 3.2, -1, 1);
    }
    return buffer;
  }

  private startContinuousSources(): void {
    if (!this.context || this.continuousStarted) return;
    this.continuousStarted = true;
    try {
      for (const oscillator of this.engineOscillators) oscillator.start();
      this.skidSource?.start();
    } catch {
      // A source may already have been started by a browser state change.
    }
  }

  private updateMasterGain(): void {
    if (!this.masterGain) return;
    this.setParam(this.masterGain.gain, this.muted ? 0 : this.volume * 0.8, 0.025);
  }

  private updateEngine(): void {
    if (!this.context || !this.engineGain || !this.engineFilter || this.engineOscillators.length < 3) return;
    if (this.context.state === 'closed') return;

    // Accept both normalized rpm/speed values and the game's km/h + rpm values.
    const rpm = clamp(this.engineRpm > 2 ? this.engineRpm / 7000 : this.engineRpm, 0, 1);
    const speed = clamp(this.engineSpeed > 1 ? this.engineSpeed / 320 : this.engineSpeed, 0, 1);
    const throttle = this.engineThrottle;
    const baseFrequency = 48 + rpm * 142 + speed * 18;
    const [primary, secondary, sub] = this.engineOscillators;

    this.setParam(primary.frequency, baseFrequency, 0.045);
    this.setParam(secondary.frequency, baseFrequency * 2.01, 0.045);
    this.setParam(sub.frequency, baseFrequency * 0.5, 0.045);
    this.setParam(this.engineFilter.frequency, 240 + rpm * 1500 + throttle * 900 + speed * 300, 0.06);
    this.setParam(this.engineGain.gain, (0.018 + rpm * 0.035 + throttle * 0.055 + speed * 0.015) * this.engineScale, 0.055);
  }

  private updateSkid(): void {
    if (!this.context || !this.skidGain || !this.skidFilter) return;
    if (this.context.state === 'closed') return;
    const intensity = this.skidIntensity;
    this.setParam(this.skidGain.gain, intensity ** 1.5 * 0.15, 0.035);
    this.setParam(this.skidFilter.frequency, 700 + intensity * 2200, 0.04);
    if (this.skidSource) {
      this.setParam(this.skidSource.playbackRate, 0.75 + intensity * 0.5, 0.04);
    }
  }

  private setParam(param: AudioParam, value: number, timeConstant: number): void {
    if (!this.context) return;
    try {
      const now = this.context.currentTime;
      param.cancelScheduledValues(now);
      param.setTargetAtTime(value, now, timeConstant);
    } catch {
      try {
        param.value = value;
      } catch {
        // Ignore incomplete audio implementations.
      }
    }
  }

  private isActive(): boolean {
    return this.unlocked && this.context?.state === 'running';
  }

  private playTone(frequency: number, duration: number, options: ToneOptions = {}): void {
    const context = this.context;
    const destination = options.music ? this.musicBus : this.effectsBus;
    if (!context || !destination || !this.isActive()) return;

    const start = context.currentTime + 0.005 + Math.max(0, options.delay ?? 0);
    const end = start + Math.max(0.02, duration);
    const oscillator = context.createOscillator();
    const gain = context.createGain();
    const filter = options.filterFrequency ? context.createBiquadFilter() : null;
    const volume = Math.max(0.0001, options.volume ?? 0.06);
    const attack = Math.min(options.attack ?? 0.008, duration * 0.25);

    oscillator.type = options.type ?? 'sine';
    oscillator.frequency.setValueAtTime(Math.max(20, frequency), start);
    if (options.endFrequency) {
      oscillator.frequency.exponentialRampToValueAtTime(Math.max(20, options.endFrequency), end);
    }
    gain.gain.setValueAtTime(0.0001, start);
    gain.gain.exponentialRampToValueAtTime(volume, start + attack);
    gain.gain.exponentialRampToValueAtTime(0.0001, end);

    if (filter) {
      filter.type = 'lowpass';
      filter.frequency.setValueAtTime(options.filterFrequency ?? 1200, start);
      filter.Q.value = 0.7;
      oscillator.connect(filter);
      filter.connect(gain);
    } else {
      oscillator.connect(gain);
    }
    gain.connect(destination);

    if (options.music) this.musicSources.add(oscillator);
    oscillator.onended = () => {
      if (options.music) this.musicSources.delete(oscillator);
      oscillator.disconnect();
      gain.disconnect();
      filter?.disconnect();
    };
    oscillator.start(start);
    oscillator.stop(end + 0.03);
  }

  private playNoise(duration: number, options: NoiseOptions = {}): void {
    const context = this.context;
    const destination = options.music ? this.musicBus : this.effectsBus;
    if (!context || !destination || !this.noiseBuffer || !this.isActive()) return;

    const start = context.currentTime + 0.005 + Math.max(0, options.delay ?? 0);
    const end = start + Math.max(0.02, duration);
    const source = context.createBufferSource();
    const filter = context.createBiquadFilter();
    const gain = context.createGain();
    const volume = Math.max(0.0001, options.volume ?? 0.08);

    source.buffer = this.noiseBuffer;
    source.loop = true;
    filter.type = options.filterType ?? 'bandpass';
    filter.frequency.setValueAtTime(options.frequency ?? 1200, start);
    if (options.endFrequency) {
      filter.frequency.exponentialRampToValueAtTime(Math.max(20, options.endFrequency), end);
    }
    filter.Q.value = 0.65;
    gain.gain.setValueAtTime(0.0001, start);
    gain.gain.exponentialRampToValueAtTime(volume, start + 0.008);
    gain.gain.exponentialRampToValueAtTime(0.0001, end);
    source.connect(filter);
    filter.connect(gain);
    gain.connect(destination);

    if (options.music) this.musicSources.add(source);
    source.onended = () => {
      if (options.music) this.musicSources.delete(source);
      source.disconnect();
      filter.disconnect();
      gain.disconnect();
    };
    source.start(start);
    source.stop(end + 0.03);
  }

  private startMusicScheduler(): void {
    if (!this.musicRequested || !this.isActive() || this.musicPlaying) return;
    const context = this.context;
    if (!context || !this.musicBus) return;

    this.musicPlaying = true;
    this.musicStep = 0;
    this.musicNextNoteTime = context.currentTime + 0.06;
    this.setParam(this.musicBus.gain, 0.45, 0.04);
    this.musicTimer = setInterval(() => this.scheduleMusic(), 50);
    this.scheduleMusic();
  }

  private stopMusicScheduler(): void {
    if (this.musicTimer !== null) {
      clearInterval(this.musicTimer);
      this.musicTimer = null;
    }
    this.musicPlaying = false;

    for (const source of this.musicSources) {
      try {
        source.stop();
      } catch {
        // Already stopped sources are harmless.
      }
    }
    this.musicSources.clear();
    if (this.musicBus) this.setParam(this.musicBus.gain, 0, 0.025);
  }

  private scheduleMusic(): void {
    const context = this.context;
    if (!context || !this.musicPlaying || !this.isActive()) return;

    try {
      // Do not try to catch up after a background tab has been frozen.
      if (this.musicNextNoteTime < context.currentTime - 0.5) {
        this.musicNextNoteTime = context.currentTime + 0.05;
      }
      const horizon = context.currentTime + 0.16;
      let guard = 0;
      while (this.musicNextNoteTime < horizon && guard < 16) {
        this.scheduleMusicStep(this.musicStep, this.musicNextNoteTime);
        this.musicNextNoteTime += this.musicStepDuration();
        this.musicStep = (this.musicStep + 1) % 32;
        guard += 1;
      }
    } catch {
      this.stopMusicScheduler();
    }
  }

  private musicStepDuration(): number {
    const bpm = this.musicMode === 'time' ? 124 : this.musicMode === 'drift' ? 102 : 112;
    return 60 / bpm / 2; // eighth notes
  }

  private scheduleMusicStep(step: number, time: number): void {
    const context = this.context;
    if (!context) return;
    const stepDuration = this.musicStepDuration();
    const delay = Math.max(0, time - context.currentTime);
    const chords = CHORD_PROGRESSIONS[this.musicMode];
    const chord = chords[Math.floor(step / 8) % chords.length];
    const stepInBar = step % 8;

    // A quiet pad at each bar, a rounded bass pulse, and a sparse arpeggio
    // provide synthwave character without masking the engine.
    if (stepInBar === 0) {
      for (const note of chord) {
        this.playTone(midiToFrequency(note), stepDuration * 7.4, {
          type: 'triangle',
          volume: 0.018,
          attack: 0.08,
          filterFrequency: 1100,
          delay,
          music: true,
        });
      }
    }
    if (stepInBar % 2 === 0) {
      this.playTone(midiToFrequency(chord[0] - 12), stepDuration * 1.65, {
        type: 'triangle',
        volume: 0.065,
        filterFrequency: 500,
        delay,
        music: true,
      });
    }
    this.playTone(midiToFrequency(chord[stepInBar % chord.length] + 12), stepDuration * 0.72, {
      type: 'triangle',
      volume: 0.022,
      delay,
      music: true,
    });

    if (stepInBar === 0 || stepInBar === 4) {
      this.playTone(115, 0.18, {
        type: 'sine',
        volume: 0.09,
        endFrequency: 42,
        delay,
        music: true,
      });
    }
    if (stepInBar === 2 || stepInBar === 6) {
      this.playNoise(0.09, {
        volume: 0.035,
        filterType: 'highpass',
        frequency: 1300,
        delay,
        music: true,
      });
    }
    if (stepInBar % 2 === 1) {
      this.playNoise(0.035, {
        volume: 0.012,
        filterType: 'highpass',
        frequency: 6500,
        delay,
        music: true,
      });
    }
  }

  private clearSkid(): void {
    if (this.skidSource) {
      try {
        this.skidSource.stop();
      } catch {
        // It may not have been started yet.
      }
      this.skidSource.disconnect();
    }
    this.skidFilter?.disconnect();
    this.skidGain?.disconnect();
    this.skidSource = null;
    this.skidFilter = null;
    this.skidGain = null;
  }

  private releaseGraph(): void {
    this.stopMusicScheduler();
    for (const oscillator of this.engineOscillators) {
      try {
        oscillator.stop();
      } catch {
        // It may not have been started yet.
      }
      oscillator.disconnect();
    }
    this.clearSkid();

    const nodes: (AudioNode | null)[] = [
      this.masterGain,
      this.compressor,
      this.effectsBus,
      this.musicBus,
      this.engineGain,
      this.engineMix,
      this.engineFilter,
    ];
    for (const node of nodes) {
      if (!node) continue;
      try {
        node.disconnect();
      } catch {
        // Disconnection is best-effort during teardown.
      }
    }

    this.engineOscillators = [];
    this.masterGain = null;
    this.compressor = null;
    this.effectsBus = null;
    this.musicBus = null;
    this.engineGain = null;
    this.engineMix = null;
    this.engineFilter = null;
    this.noiseBuffer = null;
    this.continuousStarted = false;
  }
}

export default AudioManager;
