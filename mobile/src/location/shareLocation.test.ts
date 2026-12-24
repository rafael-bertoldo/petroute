import {
  buildDriverLocationPayload,
  MAX_LOCATION_FIX_AGE_MS,
  resetLocationEmitGuard,
  shouldEmitDriverLocation,
} from './shareLocation';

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
