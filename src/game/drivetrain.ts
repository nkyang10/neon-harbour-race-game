export const GEAR_THRESHOLDS = [0, 35, 70, 110, 150, 185] as const;

const clamp = (value: number, min: number, max: number): number => Math.min(max, Math.max(min, value));

/** Automatic gear selection with a small downshift hysteresis to avoid gear hunting. */
export function gearForSpeed(speedKmh: number, currentGear: number): number {
  const speed = Math.max(0, Number.isFinite(speedKmh) ? speedKmh : 0);
  let gear = Math.round(clamp(currentGear, 1, GEAR_THRESHOLDS.length));
  while (gear < GEAR_THRESHOLDS.length && speed >= GEAR_THRESHOLDS[gear]) gear += 1;
  while (gear > 1 && speed < GEAR_THRESHOLDS[gear - 1] - 5) gear -= 1;
  return gear;
}

/** RPM rises with throttle even at low speed, then falls when the gearbox shifts. */
export function rpmForGear(speedKmh: number, gear: number, throttle: number): number {
  const index = Math.round(clamp(gear, 1, GEAR_THRESHOLDS.length)) - 1;
  const lower = GEAR_THRESHOLDS[index];
  const upper = index + 1 < GEAR_THRESHOLDS.length ? GEAR_THRESHOLDS[index + 1] : 220;
  const ratio = clamp((Math.max(0, speedKmh) - lower) / Math.max(1, upper - lower), 0, 1);
  return clamp(1000 + ratio * 4200 + clamp(throttle, 0, 1) * 4200, 1000, 8500);
}

/** Hold-to-rev throttle: gradual application, quick release. */
export function approachThrottle(current: number, target: number, dt: number): number {
  const rate = target > current ? 1.8 : 5;
  const step = clamp(target - current, -rate * Math.max(0, dt), rate * Math.max(0, dt));
  return clamp(current + step, 0, 1);
}
