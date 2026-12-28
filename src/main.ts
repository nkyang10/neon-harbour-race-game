import { GameAudioManager } from './audio/GameAudioManager';
import type { VoiceLanguage } from './audio/GameAudioManager';
import { MotionController } from './game/MotionController';
import { RaceGame } from './game/RaceGame';
import { DEFAULT_RACE_STATE } from './game/types';
import type { CarId, GameMode, GamePhase, Quality, RaceState, RouteId, TimeOfDay, TouchControl } from './game/types';
import {
  SETTING_KEYS,
  getStoredSetting,
  parseCar,
  parseMuted,
  parseQuality,
  parseRoute,
  parseTimeOfDay,
  parseVoiceLanguage,
  parseVolume,
  setStoredSetting,
} from './settings';
import { GameUI } from './ui/GameUI';

const canvas = document.querySelector<HTMLCanvasElement>('#game-canvas');
const uiRoot = document.querySelector<HTMLElement>('#ui-root');

if (!canvas || !uiRoot) {
  throw new Error('Game canvas or UI root is missing.');
}

const audio = new GameAudioManager();
let currentState: RaceState = { ...DEFAULT_RACE_STATE };
let quality: Quality = parseQuality(getStoredSetting(SETTING_KEYS.quality));
let car: CarId = parseCar(getStoredSetting(SETTING_KEYS.car));
let route: RouteId = parseRoute(getStoredSetting(SETTING_KEYS.route));
let timeOfDay: TimeOfDay = parseTimeOfDay(getStoredSetting(SETTING_KEYS.timeOfDay));
let muted = parseMuted(getStoredSetting(SETTING_KEYS.muted));
let volume = parseVolume(getStoredSetting(SETTING_KEYS.volume));
const voiceLanguage: VoiceLanguage = parseVoiceLanguage(
  getStoredSetting(SETTING_KEYS.voiceLanguage),
  navigator.language,
);

audio.setVolume(volume);
audio.setMuted(muted);

let game: RaceGame;
let motion: MotionController;
let gyroDefault = true;

const lockLandscape = (): void => {
  const orientation = window.screen?.orientation as (ScreenOrientation & {
    lock?: (type: 'landscape') => Promise<void>;
  }) | undefined;
  if (typeof orientation?.lock === 'function') {
    void orientation.lock('landscape').catch(() => undefined);
  }
};

const ui = new GameUI(uiRoot, {
  onStart: async (mode: GameMode) => {
    // Request motion permission before awaiting audio so iOS still sees the tap gesture.
    const gyroReady = gyroDefault ? motion.enable() : Promise.resolve(motion.status);
    await audio.unlock();
    await gyroReady;
    audio.setMusicContext(route, timeOfDay);
    audio.setAmbience(route, timeOfDay);
    lockLandscape();
    motion.calibrate();
    game.start(mode);
  },
  onResume: () => {
    void audio.unlock();
    game.resume();
  },
  onRestart: () => {
    if (gyroDefault) void motion.enable();
    motion.calibrate();
    audio.setMusicContext(route, timeOfDay);
    audio.setAmbience(route, timeOfDay);
    void audio.unlock();
    game.restart();
  },
  onQuit: () => {
    game.quit();
  },
  onPause: () => game.pause(),
  onQualityChange: (nextQuality) => {
    quality = nextQuality;
    setStoredSetting(SETTING_KEYS.quality, quality);
    game.setQuality(quality);
  },
  onCarChange: (nextCar) => {
    car = nextCar;
    setStoredSetting(SETTING_KEYS.car, car);
    game.setCar(car);
    ui.setSettings({ car });
  },
  onRouteChange: (nextRoute) => {
    route = nextRoute;
    setStoredSetting(SETTING_KEYS.route, route);
    game.setRoute(route);
    ui.setSettings({ route });
    audio.setMusicContext(route, timeOfDay);
    audio.setAmbience(route, timeOfDay);
  },
  onTimeOfDayChange: (nextTimeOfDay) => {
    timeOfDay = nextTimeOfDay;
    setStoredSetting(SETTING_KEYS.timeOfDay, timeOfDay);
    game.setTimeOfDay(timeOfDay);
    ui.setSettings({ timeOfDay });
    audio.setMusicContext(route, timeOfDay);
    audio.setAmbience(route, timeOfDay);
  },
  onGyroToggle: () => {
    if (motion.status === 'on') {
      gyroDefault = false;
      motion.disable();
    } else {
      gyroDefault = true;
      void motion.enable();
    }
  },
  onVolumeChange: (nextVolume) => {
    volume = nextVolume;
    setStoredSetting(SETTING_KEYS.volume, String(volume));
    audio.setVolume(volume);
  },
  onMuteChange: (nextMuted) => {
    muted = nextMuted;
    setStoredSetting(SETTING_KEYS.muted, String(muted));
    audio.setMuted(muted);
  },
  onTouch: (control: TouchControl, value: number | boolean) => {
    game.setTouchControl(control, value);
  },
  onUiSound: () => {
    void audio.unlock().then(() => audio.play('click'));
  },
});

game = new RaceGame(canvas, {
  audio,
  quality,
  car,
  route,
  timeOfDay,
  onSteer: (value) => ui.setSteer(value),
  onState: (state) => {
    const previousPhase = currentState.phase;
    currentState = state;
    ui.update(state);
    if (state.phase === 'finished' && previousPhase !== 'finished') {
      audio.startResultsMusic();
      if (state.result?.newRecord) audio.playVoice('newRecord', voiceLanguage);
    } else if (state.phase === 'menu' && previousPhase !== 'menu') {
      audio.startMenuMusic();
      audio.setAmbience(route, timeOfDay);
    }
  },
  onEvent: (event) => {
    audio.play(event.type);
    if (event.type === 'go') audio.playVoice('go', voiceLanguage);
    if (event.type === 'lap' && event.value === currentState.totalLaps) {
      audio.playVoice('finalLap', voiceLanguage);
    }
  },
});
motion = new MotionController(
  (value) => {
    game.setGyroSteer(value);
  },
  (status) => ui.setGyroStatus(status),
);
ui.setGyroStatus(motion.status);
// Auto-enable immediately on browsers that do not require a permission gesture.
// iOS remains in the default state until Start, Restart, or the gyro button is tapped.
void motion.enable({ requestPermission: false });

ui.setMinimapProvider(() => game.getMinimapData());
ui.setSettings({ volume, muted, quality, car, route, timeOfDay });
audio.setMusicContext(route, timeOfDay);
audio.setAmbience(route, timeOfDay);

const togglePause = () => {
  if (currentState.phase === 'racing' || currentState.phase === 'countdown') {
    game.pause();
  } else if (currentState.phase === 'paused') {
    void audio.unlock();
    game.resume();
  }
};

const unlockAudio = (event: Event) => {
  // A first tap on START belongs to the race. Do not start menu music or the
  // intro voice line for that same gesture; onStart switches to race music.
  const target = event.target;
  const startsRace = target instanceof Element && target.closest('[data-action="start"]') !== null;
  void audio.unlock().then(() => {
    audio.setAmbience(route, timeOfDay);
    if (!startsRace && currentState.phase === 'menu') {
      audio.startMenuMusic();
      audio.playVoice('intro', voiceLanguage);
    }
  });
};
window.addEventListener('pointerdown', unlockAudio, { once: true });
window.addEventListener('keydown', unlockAudio, { once: true });

window.addEventListener('keydown', (event) => {
  const target = event.target;
  if (target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement || target instanceof HTMLSelectElement) {
    return;
  }
  if (event.code === 'KeyP' && !event.repeat) {
    event.preventDefault();
    togglePause();
  }
  if (event.code === 'KeyR' && !event.repeat && currentState.phase !== 'menu') {
    event.preventDefault();
    if (gyroDefault) void motion.enable();
    motion.calibrate();
    void audio.unlock();
    game.restart();
  }
  if (event.code === 'KeyM' && !event.repeat) {
    muted = !muted;
    audio.setMuted(muted);
    setStoredSetting(SETTING_KEYS.muted, String(muted));
    ui.setSettings({ muted });
  }
  if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(event.code)) {
    event.preventDefault();
  }
});

document.addEventListener('visibilitychange', () => {
  if (document.hidden && (currentState.phase === 'racing' || currentState.phase === 'countdown')) {
    game.pause();
  }
});

window.addEventListener('beforeunload', () => {
  motion.destroy();
  game.dispose();
  audio.dispose();
  ui.destroy();
});

// The first rendered frame replaces the loading screen with the main menu.
requestAnimationFrame(() => {
  document.querySelector('#loading-screen')?.remove();
  ui.setLoading(false);
  ui.update(currentState);
});

// Expose a small diagnostics handle for automated smoke tests and debugging.
Object.assign(window, {
  __NEON_HARBOUR__: {
    getState: () => currentState,
    getPhase: (): GamePhase => currentState.phase,
  },
});
