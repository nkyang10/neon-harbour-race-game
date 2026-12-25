import { describe, expect, it } from 'vitest';
import { approachThrottle, gearForSpeed, rpmForGear } from '../src/game/drivetrain';

describe('GT-style drivetrain', () => {
  it('builds throttle while held and releases quickly', () => {
    let throttle = 0;
    for (let index = 0; index < 30; index += 1) throttle = approachThrottle(throttle, 1, 1 / 60);
    expect(throttle).toBeGreaterThan(0.5);
    expect(throttle).toBeLessThan(1);
    for (let index = 0; index < 30; index += 1) throttle = approachThrottle(throttle, 0, 1 / 60);
    expect(throttle).toBe(0);
  });

  it('shifts up with speed and down with hysteresis', () => {
    expect(gearForSpeed(0, 1)).toBe(1);
    expect(gearForSpeed(40, 1)).toBe(2);
    expect(gearForSpeed(75, 2)).toBe(3);
    expect(gearForSpeed(32, 2)).toBe(2);
    expect(gearForSpeed(28, 2)).toBe(1);
  });

  it('revs at launch and drops RPM on a gear shift', () => {
    expect(rpmForGear(0, 1, 1)).toBeGreaterThan(4000);
    const beforeShift = rpmForGear(34, 1, 1);
    const afterShift = rpmForGear(36, 2, 1);
    expect(afterShift).toBeLessThan(beforeShift);
  });
});
