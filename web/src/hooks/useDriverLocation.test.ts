// @vitest-environment jsdom

import { act, cleanup, renderHook } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { DriverLocationState } from '../types';

const getDriverLocationMock = vi.hoisted(() => vi.fn());
const subscribeRealtimeMock = vi.hoisted(() => vi.fn(() => () => {}));
const subscribeRealtimeConnectMock = vi.hoisted(() => vi.fn(() => () => {}));
const isDuplicateEventMock = vi.hoisted(() => vi.fn(() => false));

vi.mock('../api', () => ({ getDriverLocation: getDriverLocationMock }));
vi.mock('../realtime', () => ({
  subscribeRealtime: subscribeRealtimeMock,
  subscribeRealtimeConnect: subscribeRealtimeConnectMock,
  isDuplicateEvent: isDuplicateEventMock,
}));

import { useDriverLocation } from './useDriverLocation';

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((resolvePromise) => {
    resolve = resolvePromise;
  });
  return { promise, resolve };
}

const older: DriverLocationState = {
  tracking: true,
  location: {
    driverId: 'single-driver',
    lat: -30.01,
    lng: -51.21,
    accuracyM: 10,
    heading: null,
    speedMps: null,
    timestamp: '2026-12-24T12:00:00.000Z',
    updatedAt: '2026-12-24T12:00:01.000Z',
  },
};

const newer: DriverLocationState = {
  tracking: true,
  location: {
    driverId: 'single-driver',
    lat: -30.05,
    lng: -51.25,
    accuracyM: 8,
    heading: null,
    speedMps: null,
    timestamp: '2026-12-24T12:00:20.000Z',
    updatedAt: '2026-12-24T12:00:21.000Z',
  },
};

afterEach(() => {
  cleanup();
  getDriverLocationMock.mockReset();
  subscribeRealtimeMock.mockReset();
  subscribeRealtimeMock.mockReturnValue(() => {});
  subscribeRealtimeConnectMock.mockReset();
  subscribeRealtimeConnectMock.mockReturnValue(() => {});
  isDuplicateEventMock.mockReset();
  isDuplicateEventMock.mockReturnValue(false);
});

describe('useDriverLocation', () => {
  it('does not let a slow HTTP resync overwrite a newer socket fix', async () => {
    const http = deferred<DriverLocationState>();
    getDriverLocationMock.mockReturnValue(http.promise);

    let onLocation: ((envelope: { eventId: string; payload: unknown }) => void) | undefined;
    subscribeRealtimeMock.mockImplementation(((_event: string, handler: (envelope: { eventId: string; payload: unknown }) => void) => {
      onLocation = handler;
      return () => {};
    }) as typeof subscribeRealtimeMock);

    const { result } = renderHook(() => useDriverLocation());

    await act(async () => {
      onLocation?.({
        eventId: 'evt-1',
        payload: newer.location,
      });
    });
    expect(result.current.location?.lat).toBe(-30.05);

    await act(async () => {
      http.resolve(older);
      await http.promise;
    });

    expect(result.current.location?.lat).toBe(-30.05);
    expect(result.current.tracking).toBe(true);
  });

  it('refetches location on the first socket connect, matching develop', async () => {
    getDriverLocationMock.mockResolvedValue({ tracking: false, location: null });
    let onConnect: (() => void) | undefined;
    subscribeRealtimeConnectMock.mockImplementation(((cb: () => void) => {
      onConnect = cb;
      return () => {};
    }) as typeof subscribeRealtimeConnectMock);

    renderHook(() => useDriverLocation());
    await act(async () => { await Promise.resolve(); });
    expect(getDriverLocationMock).toHaveBeenCalledTimes(1);

    await act(async () => {
      onConnect?.();
      await Promise.resolve();
    });
    expect(getDriverLocationMock).toHaveBeenCalledTimes(2);
  });

  it('ignores out-of-order socket updates', async () => {
    getDriverLocationMock.mockResolvedValue({ tracking: false, location: null });

    let onLocation: ((envelope: { eventId: string; payload: unknown }) => void) | undefined;
    subscribeRealtimeMock.mockImplementation(((_event: string, handler: (envelope: { eventId: string; payload: unknown }) => void) => {
      onLocation = handler;
      return () => {};
    }) as typeof subscribeRealtimeMock);

    const { result } = renderHook(() => useDriverLocation());

    await act(async () => {
      await Promise.resolve();
    });

    await act(async () => {
      onLocation?.({ eventId: 'evt-new', payload: newer.location });
      onLocation?.({ eventId: 'evt-old', payload: older.location });
    });

    expect(result.current.location?.lat).toBe(-30.05);
    expect(result.current.location?.timestamp).toBe('2026-12-24T12:00:20.000Z');
  });

  it('ignores an older overlapping HTTP response', async () => {
    const first = deferred<DriverLocationState>();
    const second = deferred<DriverLocationState>();
    getDriverLocationMock
      .mockReturnValueOnce(first.promise)
      .mockReturnValueOnce(second.promise);

    const { result } = renderHook(() => useDriverLocation());

    act(() => {
      void result.current.refresh();
    });

    await act(async () => {
      second.resolve(newer);
      await second.promise;
    });
    expect(result.current.location?.lat).toBe(-30.05);

    await act(async () => {
      first.resolve(older);
      await first.promise;
    });
    expect(result.current.location?.lat).toBe(-30.05);
  });
});
