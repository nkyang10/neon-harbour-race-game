import { afterEach, describe, expect, it, vi } from 'vitest';
import { calculateGyroSteer, MotionController, normalizeOrientation } from '../src/game/MotionController';

const baseline = { beta: 10, gamma: 20 };

afterEach(() => {
  vi.unstubAllGlobals();
});

function installMotionEnvironment(requestPermission?: () => Promise<'granted' | 'denied'>) {
  const addEventListener = vi.fn();
  const removeEventListener = vi.fn();
  class FakeDeviceOrientationEvent {
    static requestPermission = requestPermission;
    beta = 0;
    gamma = 0;
  }
  vi.stubGlobal('window', {
    screen: { orientation: { angle: 90 } },
    addEventListener,
    removeEventListener,
  });
  vi.stubGlobal('DeviceOrientationEvent', FakeDeviceOrientationEvent);
  return { addEventListener, removeEventListener };
}

describe('gyroscope steering', () => {
  it('uses calibrated portrait tilt with a dead zone', () => {
    expect(calculateGyroSteer({ beta: 10, gamma: 22 }, baseline, 0)).toBe(0);
    // Positive output follows the game convention (+1 = screen-left).
    expect(calculateGyroSteer({ beta: 10, gamma: 55 }, baseline, 0)).toBe(1);
    expect(calculateGyroSteer({ beta: 10, gamma: -15 }, baseline, 0)).toBe(-1);
  });

  it('uses the landscape axis and mirrors the sign across landscape orientations', () => {
    expect(calculateGyroSteer({ beta: 45, gamma: 20 }, baseline, 90)).toBe(-1);
    expect(calculateGyroSteer({ beta: 45, gamma: 20 }, baseline, 270)).toBe(1);
    expect(normalizeOrientation(-90)).toBe(270);
  });

  it('handles missing motion samples safely', () => {
    expect(calculateGyroSteer({ beta: null, gamma: null }, baseline, 0)).toBe(0);
  });

  it('makes gyro the default input state', () => {
    const controller = new MotionController(() => undefined, () => undefined);
    expect(controller.status).toBe('default');
  });

  it('defers iOS permission until an explicit user-gesture enable request', async () => {
    const requestPermission = vi.fn(async () => 'granted' as const);
    const { addEventListener } = installMotionEnvironment(requestPermission);
    const controller = new MotionController(() => undefined, () => undefined);

    await controller.enable({ requestPermission: false });
    expect(requestPermission).not.toHaveBeenCalled();
    expect(controller.status).toBe('default');

    await controller.enable();
    expect(requestPermission).toHaveBeenCalledTimes(1);
    expect(controller.status).toBe('on');
    expect(addEventListener).toHaveBeenCalledWith('deviceorientation', expect.any(Function));
  });

  it('auto-enables gyro when no permission API is required', async () => {
    const { addEventListener } = installMotionEnvironment();
    const controller = new MotionController(() => undefined, () => undefined);

    await controller.enable({ requestPermission: false });
    expect(controller.status).toBe('on');
    expect(addEventListener).toHaveBeenCalledWith('deviceorientation', expect.any(Function));
  });
});
