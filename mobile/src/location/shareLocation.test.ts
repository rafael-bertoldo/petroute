import * as Location from 'expo-location';

import {
  buildDriverLocationPayload,
  isBackgroundLocationGranted,
  MAX_LOCATION_FIX_AGE_MS,
  resetLocationEmitGuard,
  shouldEmitDriverLocation,
  startLocationSharing,
  stopLocationSharing,
} from './shareLocation';
import { BACKGROUND_LOCATION_TASK } from './taskName';

jest.mock('../api/driverLocation', () => ({
  postDriverLocationSafe: jest.fn(async () => true),
}));

jest.mock('../realtime/realtimeClient', () => ({
  emitDriverLocation: jest.fn(() => true),
}));

describe('buildDriverLocationPayload', () => {
  const baseCoords = {
    latitude: -30.03,
    longitude: -51.23,
    altitude: null,
    accuracy: 12,
    altitudeAccuracy: null,
    heading: 90,
    speed: 4.2,
  };

  it('forwards finite non-negative optional metrics', () => {
    expect(buildDriverLocationPayload(baseCoords, Date.parse('2026-12-24T12:00:00.000Z'))).toEqual({
      lat: -30.03,
      lng: -51.23,
      accuracy: 12,
      heading: 90,
      speed: 4.2,
      timestamp: '2026-12-24T12:00:00.000Z',
    });
  });

  it('omits Expo unknown sentinels (-1) and non-finite optional metrics', () => {
    expect(
      buildDriverLocationPayload(
        {
          ...baseCoords,
          accuracy: -1,
          heading: -1,
          speed: -1,
        },
        Date.parse('2026-12-24T12:00:00.000Z'),
      ),
    ).toEqual({
      lat: -30.03,
      lng: -51.23,
      accuracy: undefined,
      heading: undefined,
      speed: undefined,
      timestamp: '2026-12-24T12:00:00.000Z',
    });

    expect(
      buildDriverLocationPayload(
        {
          ...baseCoords,
          heading: Number.NaN,
          speed: Number.NaN,
          accuracy: null,
        },
        Date.parse('2026-12-24T12:05:00.000Z'),
      ),
    ).toEqual({
      lat: -30.03,
      lng: -51.23,
      accuracy: undefined,
      heading: undefined,
      speed: undefined,
      timestamp: '2026-12-24T12:05:00.000Z',
    });
  });
});

describe('shouldEmitDriverLocation', () => {
  beforeEach(() => {
    resetLocationEmitGuard();
  });

  it('accepts a fresh first fix and rejects older or equal timestamps', () => {
    const now = Date.parse('2026-12-24T12:00:30.000Z');
    const first = Date.parse('2026-12-24T12:00:00.000Z');
    expect(shouldEmitDriverLocation(first, now)).toBe(true);
    expect(shouldEmitDriverLocation(first, now)).toBe(false);
    expect(shouldEmitDriverLocation(first - 1000, now)).toBe(false);
    expect(shouldEmitDriverLocation(first + 5000, now + 5000)).toBe(true);
  });

  it('rejects OS-cached fixes older than the max age window', () => {
    const now = Date.parse('2026-12-24T12:10:00.000Z');
    const stale = now - MAX_LOCATION_FIX_AGE_MS - 1;
    expect(shouldEmitDriverLocation(stale, now)).toBe(false);
    expect(shouldEmitDriverLocation(now - 1000, now)).toBe(true);
  });
});

describe('startLocationSharing', () => {
  const location = Location as jest.Mocked<typeof Location>;

  beforeEach(async () => {
    resetLocationEmitGuard();
    await stopLocationSharing();
    jest.clearAllMocks();
    location.getForegroundPermissionsAsync.mockResolvedValue({ status: 'granted' } as never);
    location.requestForegroundPermissionsAsync.mockResolvedValue({ status: 'granted' } as never);
    location.getBackgroundPermissionsAsync.mockResolvedValue({ status: 'denied' } as never);
    location.requestBackgroundPermissionsAsync.mockResolvedValue({ status: 'denied' } as never);
    location.hasServicesEnabledAsync.mockResolvedValue(true);
    location.hasStartedLocationUpdatesAsync.mockResolvedValue(false);
    location.watchPositionAsync.mockResolvedValue({ remove: jest.fn() } as never);
  });

  it('starts background updates when always/background permission is granted', async () => {
    location.getBackgroundPermissionsAsync.mockResolvedValue({ status: 'granted' } as never);
    const onStatus = jest.fn();

    const watcher = await startLocationSharing(onStatus);

    expect(watcher?.mode).toBe('background');
    expect(location.startLocationUpdatesAsync).toHaveBeenCalledWith(
      BACKGROUND_LOCATION_TASK,
      expect.objectContaining({
        foregroundService: expect.objectContaining({
          notificationTitle: 'PetRoute',
        }),
      }),
    );
    expect(location.watchPositionAsync).not.toHaveBeenCalled();
    expect(onStatus).toHaveBeenCalledWith('sharing');
  });

  it('degrades to foreground watch when background permission is denied', async () => {
    const onStatus = jest.fn();
    const watcher = await startLocationSharing(onStatus, { requestBackground: true });

    expect(watcher?.mode).toBe('foreground');
    expect(location.requestBackgroundPermissionsAsync).toHaveBeenCalled();
    expect(location.startLocationUpdatesAsync).not.toHaveBeenCalled();
    expect(location.watchPositionAsync).toHaveBeenCalled();
    expect(onStatus).toHaveBeenCalledWith('sharing');
  });

  it('reports permission-denied without crashing when foreground is denied', async () => {
    location.getForegroundPermissionsAsync.mockResolvedValue({ status: 'denied' } as never);
    location.requestForegroundPermissionsAsync.mockResolvedValue({ status: 'denied' } as never);
    const onStatus = jest.fn();

    const watcher = await startLocationSharing(onStatus);

    expect(watcher).toBeNull();
    expect(onStatus).toHaveBeenCalledWith('permission-denied');
  });

  it('stopLocationSharing cancels background updates and the foreground service', async () => {
    location.getBackgroundPermissionsAsync.mockResolvedValue({ status: 'granted' } as never);
    location.hasStartedLocationUpdatesAsync.mockResolvedValue(true);
    await startLocationSharing(jest.fn());

    await stopLocationSharing();

    expect(location.stopLocationUpdatesAsync).toHaveBeenCalledWith(BACKGROUND_LOCATION_TASK);
  });
});

describe('isBackgroundLocationGranted', () => {
  it('returns false when background permission is denied', async () => {
    (Location.getBackgroundPermissionsAsync as jest.Mock).mockResolvedValue({ status: 'denied' });
    await expect(isBackgroundLocationGranted()).resolves.toBe(false);
  });
});
