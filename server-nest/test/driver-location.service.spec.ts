import { DriverLocationService } from '../src/driver-location/driver-location.service';
import { validateDriverLocationUpdate } from '../src/driver-location/driver-location.validation';

describe('validateDriverLocationUpdate', () => {
  it('accepts a valid payload with optional fields', () => {
    expect(validateDriverLocationUpdate({
      lat: -30.03,
      lng: -51.23,
      accuracy: 12,
      heading: 90,
      speed: 4.2,
      timestamp: '2026-12-24T12:00:00.000Z',
    })).toEqual({
      lat: -30.03,
      lng: -51.23,
      accuracyM: 12,
      heading: 90,
      speedMps: 4.2,
      timestamp: '2026-12-24T12:00:00.000Z',
    });
  });

  it('rejects out-of-range coordinates and invalid timestamps', () => {
    expect(validateDriverLocationUpdate({ lat: 120, lng: 0, timestamp: '2026-12-24T12:00:00.000Z' })).toBeNull();
    expect(validateDriverLocationUpdate({ lat: 0, lng: 0, timestamp: 'not-a-date' })).toBeNull();
    expect(validateDriverLocationUpdate(null)).toBeNull();
  });

  it('keeps lat/lng when Expo sentinel metrics are unknown (-1 / NaN)', () => {
    expect(validateDriverLocationUpdate({
      lat: -30.03,
      lng: -51.23,
      accuracy: -1,
      heading: -1,
      speed: -1,
      timestamp: '2026-12-24T12:00:00.000Z',
    })).toEqual({
      lat: -30.03,
      lng: -51.23,
      accuracyM: null,
      heading: null,
      speedMps: null,
      timestamp: '2026-12-24T12:00:00.000Z',
    });

    expect(validateDriverLocationUpdate({
      lat: -30.03,
      lng: -51.23,
      heading: Number.NaN,
      speed: Number.NaN,
      timestamp: '2026-12-24T12:00:00.000Z',
    })).toEqual({
      lat: -30.03,
      lng: -51.23,
      accuracyM: null,
      heading: null,
      speedMps: null,
      timestamp: '2026-12-24T12:00:00.000Z',
    });
  });
});

describe('DriverLocationService', () => {
  function makeService(overrides: {
    tracking?: boolean;
    returningToStore?: boolean;
    state?: Record<string, unknown> | null;
  } = {}) {
    const prisma = {
      petRecord: {
        findFirst: jest.fn().mockResolvedValue(overrides.tracking ? { id: 'r1' } : null),
      },
      appState: {
        findUnique: jest.fn().mockResolvedValue(
          overrides.state === undefined
            ? { returningToStore: Boolean(overrides.returningToStore), lastLat: null, lastLng: null, lastAccuracyM: null, lastHeading: null, lastSpeedMps: null, lastLocationAt: null }
            : overrides.state,
        ),
        upsert: jest.fn().mockResolvedValue({}),
      },
    };
    const realtime = { emitToRole: jest.fn() };
    const shop = { getDefaultShopId: jest.fn().mockResolvedValue('shop-1') };
    const service = new DriverLocationService(prisma as never, realtime as never, shop as never);
    (service as unknown as { now: () => Date }).now = () => new Date('2026-12-24T12:00:05.000Z');
    return { service, prisma, realtime, shop };
  }

  const validPayload = {
    lat: -30.03,
    lng: -51.23,
    timestamp: '2026-12-24T12:00:00.000Z',
  };

  it('returns last persisted location and tracking flag', async () => {
    const lastLocationAt = new Date('2026-12-24T11:00:00.000Z');
    const { service } = makeService({
      tracking: false,
      state: {
        returningToStore: false,
        lastLat: -30.1,
        lastLng: -51.2,
        lastAccuracyM: 8,
        lastHeading: 10,
        lastSpeedMps: 1,
        lastLocationAt,
      },
    });

    await expect(service.getState('shop-1')).resolves.toEqual({
      tracking: false,
      location: {
        driverId: 'single-driver',
        lat: -30.1,
        lng: -51.2,
        accuracyM: 8,
        heading: 10,
        speedMps: 1,
        timestamp: lastLocationAt.toISOString(),
        updatedAt: lastLocationAt.toISOString(),
      },
    });
  });

  it('stores and broadcasts a valid update while a trip is active', async () => {
    const { service, prisma, realtime } = makeService({ tracking: true });

    const result = await service.acceptUpdate({
      shopId: 'shop-1',
      driverId: 'dev-1',
      socketId: 'sock-1',
      payload: validPayload,
    });

    expect(result.accepted).toBe(true);
    expect(prisma.appState.upsert).toHaveBeenCalled();
    expect(realtime.emitToRole).toHaveBeenCalledWith(
      'reception',
      'driver.location.updated',
      expect.objectContaining({ driverId: 'dev-1', lat: -30.03, lng: -51.23 }),
      'shop-1',
    );
  });

  it('keeps the last active location when the driver is idle', async () => {
    const { service, prisma, realtime } = makeService({ tracking: false, returningToStore: false });

    const result = await service.acceptUpdate({
      shopId: 'shop-1',
      socketId: 'sock-1',
      payload: validPayload,
    });

    expect(result).toMatchObject({ accepted: false, invalid: false, tracking: false });
    expect(prisma.appState.upsert).not.toHaveBeenCalled();
    expect(realtime.emitToRole).not.toHaveBeenCalled();
  });

  it('accepts updates while returning to the store', async () => {
    const { service, prisma } = makeService({ tracking: false, returningToStore: true });
    const result = await service.acceptUpdate({
      shopId: 'shop-1',
      socketId: 'sock-2',
      payload: validPayload,
    });
    expect(result.accepted).toBe(true);
    expect(prisma.appState.upsert).toHaveBeenCalled();
  });

  it('accepts returning-to-store updates when Expo sends unknown heading/speed sentinels', async () => {
    const { service, prisma, realtime } = makeService({ tracking: false, returningToStore: true });
    const result = await service.acceptUpdate({
      shopId: 'shop-1',
      socketId: 'sock-sentinel',
      payload: {
        lat: -30.04,
        lng: -51.22,
        accuracy: -1,
        heading: -1,
        speed: -1,
        timestamp: '2026-12-24T12:10:00.000Z',
      },
    });
    expect(result.accepted).toBe(true);
    expect(result.location).toMatchObject({
      lat: -30.04,
      lng: -51.22,
      accuracyM: null,
      heading: null,
      speedMps: null,
    });
    expect(prisma.appState.upsert).toHaveBeenCalled();
    expect(realtime.emitToRole).toHaveBeenCalledWith(
      'reception',
      'driver.location.updated',
      expect.objectContaining({ lat: -30.04, lng: -51.22 }),
      'shop-1',
    );
  });

  it('throttles updates from the same socket', async () => {
    const { service, prisma } = makeService({ tracking: true });
    await service.acceptUpdate({ shopId: 'shop-1', socketId: 'sock-1', payload: validPayload });
    const second = await service.acceptUpdate({ shopId: 'shop-1', socketId: 'sock-1', payload: validPayload });
    expect(second.accepted).toBe(false);
    expect(prisma.appState.upsert).toHaveBeenCalledTimes(1);
  });

  it('does not consume the throttle window for invalid payloads', async () => {
    const { service, prisma } = makeService({ tracking: true });
    const invalid = await service.acceptUpdate({ shopId: 'shop-1', socketId: 'sock-1', payload: { lat: 999 } });
    expect(invalid.invalid).toBe(true);
    const valid = await service.acceptUpdate({ shopId: 'shop-1', socketId: 'sock-1', payload: validPayload });
    expect(valid.accepted).toBe(true);
    expect(prisma.appState.upsert).toHaveBeenCalledTimes(1);
  });

  it('rejects out-of-order GPS timestamps without consuming the throttle', async () => {
    const { service, prisma, realtime } = makeService({
      tracking: true,
      state: {
        returningToStore: false,
        lastLat: -30.05,
        lastLng: -51.25,
        lastAccuracyM: 5,
        lastHeading: null,
        lastSpeedMps: null,
        lastLocationAt: new Date('2026-12-24T12:00:00.000Z'),
      },
    });

    const stale = await service.acceptUpdate({
      shopId: 'shop-1',
      socketId: 'sock-stale',
      payload: {
        lat: -30.01,
        lng: -51.21,
        timestamp: '2026-12-24T11:59:30.000Z',
      },
    });
    expect(stale).toMatchObject({ accepted: false, invalid: false, tracking: true });
    expect(prisma.appState.upsert).not.toHaveBeenCalled();
    expect(realtime.emitToRole).not.toHaveBeenCalled();

    const newer = await service.acceptUpdate({
      shopId: 'shop-1',
      socketId: 'sock-stale',
      payload: {
        lat: -30.06,
        lng: -51.26,
        timestamp: '2026-12-24T12:00:10.000Z',
      },
    });
    expect(newer.accepted).toBe(true);
    expect(prisma.appState.upsert).toHaveBeenCalledTimes(1);
    expect(prisma.appState.upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        update: expect.objectContaining({
          lastLat: -30.06,
          lastLng: -51.26,
          lastLocationAt: new Date('2026-12-24T12:00:10.000Z'),
        }),
      }),
    );
  });

  it('rejects a duplicate GPS timestamp equal to the last stored fix', async () => {
    const { service, prisma } = makeService({
      tracking: false,
      returningToStore: true,
      state: {
        returningToStore: true,
        lastLat: -30.03,
        lastLng: -51.23,
        lastAccuracyM: null,
        lastHeading: null,
        lastSpeedMps: null,
        lastLocationAt: new Date('2026-12-24T12:00:00.000Z'),
      },
    });

    const duplicate = await service.acceptUpdate({
      shopId: 'shop-1',
      socketId: 'sock-dup',
      payload: validPayload,
    });
    expect(duplicate.accepted).toBe(false);
    expect(prisma.appState.upsert).not.toHaveBeenCalled();
  });

  it('persists client GPS timestamp as lastLocationAt', async () => {
    const { service, prisma } = makeService({ tracking: true });
    await service.acceptUpdate({
      shopId: 'shop-1',
      socketId: 'sock-gps',
      payload: validPayload,
    });
    expect(prisma.appState.upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        update: expect.objectContaining({
          lastLocationAt: new Date('2026-12-24T12:00:00.000Z'),
        }),
        create: expect.objectContaining({
          lastLocationAt: new Date('2026-12-24T12:00:00.000Z'),
        }),
      }),
    );
  });
});
