import type { PetRealtimePayload } from '../realtime/events';

jest.mock('react-native', () => ({ Platform: { OS: 'ios' } }));
jest.mock('expo-constants', () => ({ __esModule: true, default: {} }));
jest.mock('../config/env', () => ({ API_BASE_URL: 'https://example.test' }));
jest.mock('expo-notifications', () => ({
  __esModule: true,
  getPermissionsAsync: jest.fn(async () => ({ status: 'granted' })),
  getExpoPushTokenAsync: jest.fn(async () => ({ data: 'ExponentPushToken[abc]' })),
}));
jest.mock('expo-device', () => ({ __esModule: true, isDevice: true }));

import { getCachedDeviceId } from '../auth/deviceIdentity';
import { getDeviceToken, saveDeviceToken } from '../auth/deviceToken';
import { setUnauthorizedHandler } from '../auth/unauthorized';
import { registerPushDevice, shouldShowLocalEventNotification, unregisterPushDevice } from './notifications';

const basePayload: PetRealtimePayload = {
  recordId: 'rec-1',
  tutor: 'Ana',
  pets: ['Rex'],
  pickupDate: '2026-12-15',
  pickupTime: '09:00',
  address: 'Rua A, 123',
};

describe('shouldShowLocalEventNotification', () => {
  it('schedules local notification for pet.created when pickupDate is today', () => {
    const now = new Date(2026, 11, 15, 10, 30, 0); // local device time

    expect(shouldShowLocalEventNotification('pet.created', basePayload, now)).toBe(true);
  });

  it('does not schedule local notification for pet.created when pickupDate is in the future', () => {
    const now = new Date(2026, 11, 15, 10, 30, 0);

    expect(
      shouldShowLocalEventNotification(
        'pet.created',
        { ...basePayload, pickupDate: '2026-12-16' },
        now,
      ),
    ).toBe(false);
  });

  it('does not schedule local notification for pet.created when pickupDate is in the past', () => {
    const now = new Date(2026, 11, 15, 10, 30, 0);

    expect(
      shouldShowLocalEventNotification(
        'pet.created',
        { ...basePayload, pickupDate: '2026-12-14' },
        now,
      ),
    ).toBe(false);
  });

  it('keeps pet.return.ready notification unchanged regardless of pickupDate', () => {
    const now = new Date(2026, 11, 15, 10, 30, 0);

    expect(
      shouldShowLocalEventNotification(
        'pet.return.ready',
        { ...basePayload, pickupDate: '2026-12-20' },
        now,
      ),
    ).toBe(true);
    expect(
      shouldShowLocalEventNotification(
        'pet.return.ready',
        { ...basePayload, pickupDate: '2026-12-10' },
        now,
      ),
    ).toBe(true);
  });
});

describe('registerPushDevice', () => {
  const originalFetch = global.fetch;
  const fetchMock = jest.fn();

  beforeEach(() => {
    fetchMock.mockReset();
    global.fetch = fetchMock as unknown as typeof fetch;
  });

  afterEach(() => {
    global.fetch = originalFetch;
  });

  it('sends the device bearer and the stable device id without shopId', async () => {
    await saveDeviceToken('device-secret');
    fetchMock.mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({ ok: true }),
    });

    await expect(registerPushDevice()).resolves.toBe(true);

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe('https://example.test/push/register');
    expect(init.method).toBe('POST');
    expect(init.headers).toEqual({
      Accept: 'application/json',
      'Content-Type': 'application/json',
      Authorization: 'Bearer device-secret',
    });
    expect(JSON.parse(String(init.body))).toEqual({
      token: 'ExponentPushToken[abc]',
      platform: 'ios',
      deviceId: getCachedDeviceId(),
      client: 'driver',
    });
    expect(JSON.parse(String(init.body))).not.toHaveProperty('shopId');
  });

  it('uses the centralized 401 path and does not keep a revoked token', async () => {
    await saveDeviceToken('revoked-token');
    const onUnauthorized = jest.fn();
    setUnauthorizedHandler(onUnauthorized);
    fetchMock.mockResolvedValue({
      ok: false,
      status: 401,
      json: async () => ({
        error: { code: 'UNAUTHORIZED', message: 'Não autenticado.' },
      }),
    });

    await expect(registerPushDevice()).resolves.toBe(false);
    expect(onUnauthorized).toHaveBeenCalled();
    expect(await getDeviceToken()).toBeNull();
  });

  it('skips register on a simulator after lazy-loading expo-device', async () => {
    const Device = jest.requireMock('expo-device') as { isDevice: boolean };
    Device.isDevice = false;
    try {
      await expect(registerPushDevice()).resolves.toBe(false);
      expect(fetchMock).not.toHaveBeenCalled();
    } finally {
      Device.isDevice = true;
    }
  });

  it('sends the device bearer on unregister', async () => {
    await saveDeviceToken('device-secret');
    fetchMock.mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({ ok: true }),
    });

    await expect(unregisterPushDevice()).resolves.toBe(true);

    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe('https://example.test/push/register');
    expect(init.method).toBe('DELETE');
    expect(init.headers).toEqual({
      Accept: 'application/json',
      'Content-Type': 'application/json',
      Authorization: 'Bearer device-secret',
    });
    expect(JSON.parse(String(init.body))).toEqual({ token: 'ExponentPushToken[abc]' });
  });
});
