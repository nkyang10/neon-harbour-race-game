export type GameMode = 'street' | 'time' | 'drift';
export type GamePhase = 'menu' | 'countdown' | 'racing' | 'paused' | 'finished';
export type Quality = 'low' | 'medium' | 'high';
export type RouteId = 'harbour' | 'causeway' | 'central';
export type TimeOfDay = 'night' | 'day';
export type CarId = 'neon' | 'harbour' | 'drift';
export type GyroStatus = 'default' | 'off' | 'on' | 'unsupported' | 'denied';
/** Pedal controls on touch screens; steering comes from keyboard or gyro input. */
export type TouchControl = 'throttle' | 'brake' | 'nitro' | 'drift';

export interface RaceResult {
  mode: GameMode;
  time: number;
  bestTime: number | null;
  position: number;
  topSpeed: number;
  driftScore: number;
  checkpoints: number;
  newRecord: boolean;
}

export interface RaceState {
  phase: GamePhase;
  mode: GameMode;
  car: CarId;
  route: RouteId;
  timeOfDay: TimeOfDay;
  speed: number;
  rpm: number;
  gear: number;
  nitro: number;
  lap: number;
  totalLaps: number;
  checkpoint: number;
  totalCheckpoints: number;
  position: number;
  totalRacers: number;
  time: number;
  bestTime: number | null;
  driftScore: number;
  combo: number;
  countdown: number;
  message: string;
  result?: RaceResult;
}

export type GameEventType =
  | 'countdown'
  | 'go'
  | 'checkpoint'
  | 'lap'
  | 'crash'
  | 'nitro'
  | 'finish'
  | 'click';

export interface GameEvent {
  type: GameEventType;
  value?: number | string;
}

export interface RaceAudio {
  unlock(): Promise<void> | void;
  setEngine(speed: number, rpm: number, throttle: number): void;
  setSkid(intensity: number): void;
  play(name: Exclude<GameEventType, 'click'> | 'click'): void;
  /**
   * Stop any active voice line (for example the intro) before a race starts.
   * Optional so minimal procedural-only audio implementations stay valid.
   */
  stopVoice?(): void;
  setMuted(muted: boolean): void;
  setVolume(volume: number): void;
  startMusic(mode?: GameMode): void;
  stopMusic(): void;
}

export interface RaceGameOptions {
  audio?: RaceAudio;
  quality?: Quality;
  car?: CarId;
  route?: RouteId;
  timeOfDay?: TimeOfDay;
  onState: (state: RaceState) => void;
  onEvent: (event: GameEvent) => void;
  /**
   * Combined keyboard and gyro steering in the range -1..1.
   * Convention: +1 steers toward screen-left in the chase view (increasing
   * heading), -1 steers toward screen-right, 0 is straight.
   */
  onSteer?: (steer: number) => void;
}

export const DEFAULT_RACE_STATE: RaceState = {
  phase: 'menu',
  mode: 'street',
  car: 'neon',
  route: 'harbour',
  timeOfDay: 'night',
  speed: 0,
  rpm: 0,
  gear: 1,
  nitro: 100,
  lap: 1,
  totalLaps: 2,
  checkpoint: 0,
  totalCheckpoints: 6,
  position: 1,
  totalRacers: 4,
  time: 0,
  bestTime: null,
  driftScore: 0,
  combo: 1,
  countdown: 3,
  message: '',
};
