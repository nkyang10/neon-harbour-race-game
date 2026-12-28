import type { GyroStatus } from './types';

export interface GyroSample {
  beta: number | null;
  gamma: number | null;
}

export interface GyroBaseline {
  beta: number;
  gamma: number;
}

export interface MotionEnableOptions {
  /** Set false during startup to avoid requesting iOS permission without a user gesture. */
  requestPermission?: boolean;
}

const FULL_SCALE_DEGREES = 35;
const DEAD_ZONE = 0.08;

const clamp = (value: number, min: number, max: number): number => Math.min(max, Math.max(min, value));
const finite = (value: number | null): value is number => typeof value === 'number' && Number.isFinite(value);

export function normalizeOrientation(angle: number): number {
  if (!Number.isFinite(angle)) return 0;
  return ((Math.round(angle) % 360) + 360) % 360;
}

/**
 * Convert calibrated phone tilt into a bounded steering value using the game's
 * steering convention: +1 steers screen-left (increasing heading), -1 steers
 * screen-right. The sign of gamma/beta for a physical left/right tilt depends
 * on how the device is held and its screen orientation; this mapping matches
 * the documented portrait and landscape-primary/secondary axes, but verify on
 * a physical device (if tilting right yields a positive value, invert
 * `direction` here) because desktop/window mocks cannot validate real tilt.
 */
export function calculateGyroSteer(sample: GyroSample, baseline: GyroBaseline, orientation: number): number {
  const angle = normalizeOrientation(orientation);
  const landscape = angle === 90 || angle === 270;
  const raw = landscape ? sample.beta : sample.gamma;
  const neutral = landscape ? baseline.beta : baseline.gamma;
  if (!finite(raw) || !finite(neutral)) return 0;
  // Landscape-primary and landscape-secondary use opposite device axes.
  const direction = angle === 90 ? -1 : 1;
  const steer = clamp(((raw - neutral) * direction) / FULL_SCALE_DEGREES, -1, 1);
  return Math.abs(steer) < DEAD_ZONE ? 0 : steer;
}

type MotionEventWithPermission = typeof DeviceOrientationEvent & {
  requestPermission?: () => Promise<'granted' | 'denied'>;
};

/** Browser DeviceOrientation input with iOS permission and calibration handling. */
export class MotionController {
  private enabled = false;
  private currentStatus: GyroStatus = 'default';
  private enabling = false;
  private baseline: GyroBaseline | null = null;
  private lastOrientation = 0;
  private lastSteer = 0;

  constructor(
    private readonly onSteer: (value: number) => void,
    private readonly onStatus: (status: GyroStatus) => void,
  ) {}

  get status(): GyroStatus {
    return this.currentStatus;
  }

  async enable(options: MotionEnableOptions = {}): Promise<GyroStatus> {
    if (this.enabled || this.enabling) return this.currentStatus;
    if (typeof window === 'undefined' || typeof DeviceOrientationEvent === 'undefined') {
      this.setStatus('unsupported');
      return this.currentStatus;
    }
    const motionEvent = DeviceOrientationEvent as MotionEventWithPermission;
    if (typeof motionEvent.requestPermission === 'function') {
      if (options.requestPermission === false) {
        this.setStatus('default');
        return this.currentStatus;
      }
      this.enabling = true;
      try {
        const permission = await motionEvent.requestPermission();
        if (permission !== 'granted') {
          this.setStatus('denied');
          return this.currentStatus;
        }
        this.start();
      } catch {
        this.setStatus('denied');
      } finally {
        this.enabling = false;
      }
      return this.currentStatus;
    }
    this.start();
    return this.currentStatus;
  }

  private start(): void {
    this.enabled = true;
    this.baseline = null;
    this.lastOrientation = this.readOrientation();
    window.addEventListener('deviceorientation', this.onMotion);
    window.addEventListener('orientationchange', this.onOrientationChange);
    this.setStatus('on');
  }

  disable(): void {
    if (!this.enabled) return;
    this.enabled = false;
    window.removeEventListener('deviceorientation', this.onMotion);
    window.removeEventListener('orientationchange', this.onOrientationChange);
    this.baseline = null;
    this.emitSteer(0, true);
    this.setStatus('off');
  }

  calibrate(): void {
    this.baseline = null;
    this.emitSteer(0, true);
  }

  destroy(): void {
    if (this.enabled && typeof window !== 'undefined') {
      window.removeEventListener('deviceorientation', this.onMotion);
      window.removeEventListener('orientationchange', this.onOrientationChange);
    }
    this.enabled = false;
  }

  private readonly onMotion = (event: DeviceOrientationEvent): void => {
    if (!this.enabled) return;
    const orientation = this.readOrientation();
    if (orientation !== this.lastOrientation) {
      this.lastOrientation = orientation;
      this.baseline = null;
    }
    if (!this.baseline) {
      if (!finite(event.beta) || !finite(event.gamma)) return;
      this.baseline = { beta: event.beta, gamma: event.gamma };
    }
    this.emitSteer(calculateGyroSteer(event, this.baseline, orientation));
  };

  private readonly onOrientationChange = (): void => {
    this.baseline = null;
    this.emitSteer(0, true);
  };

  private readOrientation(): number {
    const angle = window.screen?.orientation?.angle;
    if (typeof angle === 'number') return normalizeOrientation(angle);
    const legacyAngle = (window as Window & { orientation?: number }).orientation;
    return normalizeOrientation(typeof legacyAngle === 'number' ? legacyAngle : 0);
  }

  private emitSteer(value: number, force = false): void {
    if (!force && Math.abs(value - this.lastSteer) < 0.001) return;
    this.lastSteer = value;
    this.onSteer(value);
  }

  private setStatus(status: GyroStatus): void {
    this.currentStatus = status;
    this.onStatus(status);
  }
}
