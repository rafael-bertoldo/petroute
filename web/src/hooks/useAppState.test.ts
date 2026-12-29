// @vitest-environment jsdom

import { act, cleanup, renderHook } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { AppState, PetRecord } from '../types';

const getStateMock = vi.hoisted(() => vi.fn());
vi.mock('../api', () => ({ getState: getStateMock }));
vi.mock('../realtime', () => ({
  connectRealtime: vi.fn(),
  disconnectRealtime: vi.fn(),
  subscribeRealtime: vi.fn(() => () => {}),
  subscribeRealtimeConnect: vi.fn(() => () => {}),
  subscribeRealtimeStatus: vi.fn((cb: (s: 'disconnected' | 'connecting' | 'connected' | 'reconnecting' | 'error') => void) => {
    cb('disconnected');
    return () => {};
  }),
  getRealtimeStatus: vi.fn(() => 'disconnected'),
  isDuplicateEvent: vi.fn(() => false),
}));

import { useAppState } from './useAppState';
import * as realtime from '../realtime';

const POLL_INTERVAL_MS = 3600000;

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((resolvePromise, rejectPromise) => {
    resolve = resolvePromise;
    reject = rejectPromise;
  });
  return { promise, resolve, reject };
}

const record: PetRecord = {
  id: 'record-1',
  tutor: 'Ana',
  address: 'Rua das Flores, 10',
  cep: null,
  pets: ['Rex'],
  pickupDate: '2026-12-03',
  pickupTime: '14:30',
  observations: null,
  paid: true,
  paymentStatus: 'pago',
  outstandingAmount: null,
  createdAt: '2026-12-03T12:00:00.000Z',
  pickupStatus: 'pendente',
  returnStatus: 'pendente',
  completed: false,
};

const firstState: AppState = { items: [record], returningToStore: false };
const secondState: AppState = { items: [], returningToStore: true };

async function advance(ms: number): Promise<void> {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });
}

afterEach(() => {
  cleanup();
  getStateMock.mockReset();
  vi.mocked(realtime.connectRealtime).mockClear();
  vi.mocked(realtime.disconnectRealtime).mockClear();
  vi.mocked(realtime.subscribeRealtime).mockReset();
  vi.mocked(realtime.subscribeRealtime).mockReturnValue(() => {});
  vi.mocked(realtime.subscribeRealtimeConnect).mockReset();
  vi.mocked(realtime.subscribeRealtimeConnect).mockReturnValue(() => {});
  vi.mocked(realtime.subscribeRealtimeStatus).mockReset();
  vi.mocked(realtime.subscribeRealtimeStatus).mockImplementation((cb: (s: 'disconnected' | 'connecting' | 'connected' | 'reconnecting' | 'error') => void) => { cb('disconnected'); return () => {}; });
  vi.mocked(realtime.getRealtimeStatus).mockReset();
  vi.mocked(realtime.getRealtimeStatus).mockReturnValue('disconnected');
  vi.mocked(realtime.isDuplicateEvent).mockReset();
  vi.mocked(realtime.isDuplicateEvent).mockReturnValue(false);
  vi.useRealTimers();
});

describe('useAppState', () => {
  it('removes a record immediately from the local UI state', async () => {
    getStateMock.mockResolvedValue(firstState);
    const { result } = renderHook(() => useAppState());

    await act(async () => {
      await Promise.resolve();
    });

    expect(result.current.state?.items).toHaveLength(1);
    act(() => result.current.removeRecord('record-1'));
    expect(result.current.state?.items).toHaveLength(0);
  });

  it('does not let an older polling response overwrite a newer response', async () => {
    const initial = deferred<AppState>();
    const first = deferred<AppState>();
    const second = deferred<AppState>();
    getStateMock
      .mockReturnValueOnce(initial.promise)
      .mockReturnValueOnce(first.promise)
      .mockReturnValueOnce(second.promise);

    const { result } = renderHook(() => useAppState());

    act(() => result.current.refresh());
    act(() => result.current.refresh());

    await act(async () => {
      second.resolve(secondState);
      await second.promise;
    });
    expect(result.current.state).toBe(secondState);

    await act(async () => {
      first.resolve(firstState);
      await first.promise;
    });
    expect(result.current.state).toBe(secondState);

    initial.resolve(firstState);
  });

  it('lets a slow polling response finish instead of aborting it on the next tick', async () => {
    vi.useFakeTimers();
    const slow = deferred<AppState>();
    getStateMock.mockReturnValueOnce(slow.promise).mockResolvedValue(secondState);

    const { result } = renderHook(() => useAppState());
    await advance(8000);
    expect(getStateMock).toHaveBeenCalledTimes(1);
    expect((getStateMock.mock.calls[0][0] as AbortSignal).aborted).toBe(false);

    slow.resolve(firstState);
    await advance(0);
    expect(result.current.state).toBe(firstState);

    // No 2s polling loop anymore; fallback refetch happens at 1 hour.
    await advance(2000);
    expect(getStateMock).toHaveBeenCalledTimes(1);
    await advance(POLL_INTERVAL_MS - 2000);
    expect(getStateMock).toHaveBeenCalledTimes(2);
  });

  it('replaces a request that has been pending for 10 seconds on the next poll tick', async () => {
    vi.useFakeTimers();
    getStateMock.mockReturnValueOnce(new Promise<AppState>(() => undefined)).mockResolvedValue(secondState);

    const { result } = renderHook(() => useAppState());
    await advance(POLL_INTERVAL_MS - 1);
    expect(getStateMock).toHaveBeenCalledTimes(1);

    await advance(1);
    expect(getStateMock).toHaveBeenCalledTimes(2);
    expect((getStateMock.mock.calls[0][0] as AbortSignal).aborted).toBe(true);
    expect(result.current.state).toBe(secondState);
  });

  it('shows a status change that happened between the initial GET and the first connect', async () => {
    let connectHandler: (() => void) | undefined;
    (realtime.subscribeRealtimeConnect as ReturnType<typeof vi.fn>).mockImplementation((cb: () => void) => {
      connectHandler = cb;
      return () => {};
    });

    const pending = { ...record, pickupStatus: 'pendente' as const };
    const inTransit = { ...record, pickupStatus: 'a_caminho' as const };
    getStateMock
      .mockResolvedValueOnce({ items: [pending], returningToStore: false })
      .mockResolvedValueOnce({ items: [inTransit], returningToStore: false });

    const { result } = renderHook(() => useAppState());
    await act(async () => { await Promise.resolve(); });
    expect(result.current.state?.items[0].pickupStatus).toBe('pendente');
    expect(getStateMock).toHaveBeenCalledTimes(1);

    await act(async () => {
      connectHandler?.();
      await Promise.resolve();
    });
    expect(getStateMock).toHaveBeenCalledTimes(2);
    expect(result.current.state?.items[0].pickupStatus).toBe('a_caminho');
  });

  it('refetches on realtime connect and dedupes duplicate eventIds', async () => {
    let connectHandler: (() => void) | undefined;
    let eventHandler: ((e: { eventId?: string }) => void) | undefined;
    (realtime.subscribeRealtimeConnect as ReturnType<typeof vi.fn>).mockImplementation((cb: () => void) => {
      connectHandler = cb;
      return () => {};
    });
    (realtime.subscribeRealtime as ReturnType<typeof vi.fn>).mockImplementation((_event: string, cb: (e: { eventId?: string }) => void) => {
      eventHandler = cb;
      return () => {};
    });
    (realtime.isDuplicateEvent as ReturnType<typeof vi.fn>).mockImplementation((id?: string) => id === 'dup-1');

    getStateMock.mockResolvedValue(firstState);
    renderHook(() => useAppState());
    await act(async () => { await Promise.resolve(); });
    const callsAfterMount = getStateMock.mock.calls.length; // initial load + connect handler

    // Reconnect triggers resync.
    act(() => { connectHandler?.(); });
    await act(async () => { await Promise.resolve(); });
    expect(getStateMock.mock.calls.length).toBe(callsAfterMount + 1);

    // Duplicate event is ignored.
    act(() => { eventHandler?.({ eventId: 'dup-1' }); });
    await act(async () => { await Promise.resolve(); });
    expect(getStateMock.mock.calls.length).toBe(callsAfterMount + 1);

    // New event triggers refetch.
    act(() => { eventHandler?.({ eventId: 'new-1' }); });
    await act(async () => { await Promise.resolve(); });
    expect(getStateMock.mock.calls.length).toBe(callsAfterMount + 2);
  });

  it('subscribes to records.changed and refetches on it (additive event)', async () => {
    const handlers: Record<string, (e: { eventId?: string }) => void> = {};
    (realtime.subscribeRealtime as ReturnType<typeof vi.fn>).mockImplementation((event: string, cb: (e: { eventId?: string }) => void) => {
      handlers[event] = cb;
      return () => {};
    });

    getStateMock.mockResolvedValue(firstState);
    renderHook(() => useAppState());
    await act(async () => { await Promise.resolve(); });
    const callsAfterMount = getStateMock.mock.calls.length;

    expect(realtime.subscribeRealtime).toHaveBeenCalledWith('pet.created', expect.any(Function));
    expect(realtime.subscribeRealtime).toHaveBeenCalledWith('pet.return.ready', expect.any(Function));
    expect(realtime.subscribeRealtime).toHaveBeenCalledWith('records.changed', expect.any(Function));

    act(() => { handlers['records.changed']?.({ eventId: 'chg-1' }); });
    await act(async () => { await Promise.resolve(); });
    expect(getStateMock.mock.calls.length).toBe(callsAfterMount + 1);
  });

  it('uses a 1-hour fallback polling interval', async () => {
    vi.useFakeTimers();
    getStateMock.mockResolvedValue(firstState);
    renderHook(() => useAppState());
    await act(async () => { await Promise.resolve(); });
    expect(getStateMock).toHaveBeenCalledTimes(1);

    await advance(POLL_INTERVAL_MS - 1);
    expect(getStateMock).toHaveBeenCalledTimes(1);

    await advance(1);
    expect(getStateMock).toHaveBeenCalledTimes(2);
  });

  it('cleans up realtime subscriptions and disconnects on unmount', async () => {
    const unsubConnect = vi.fn();
    const unsubStatus = vi.fn();
    const unsubEvent = vi.fn();
    (realtime.subscribeRealtimeConnect as ReturnType<typeof vi.fn>).mockReturnValue(unsubConnect);
    (realtime.subscribeRealtimeStatus as ReturnType<typeof vi.fn>).mockImplementation((cb: (s: string) => void) => { cb('disconnected'); return unsubStatus; });
    (realtime.subscribeRealtime as ReturnType<typeof vi.fn>).mockReturnValue(unsubEvent);

    getStateMock.mockResolvedValue(firstState);
    const { unmount } = renderHook(() => useAppState());
    await act(async () => { await Promise.resolve(); });
    unmount();

    expect(unsubConnect).toHaveBeenCalled();
    expect(unsubStatus).toHaveBeenCalled();
    expect(unsubEvent).toHaveBeenCalled();
    expect(realtime.disconnectRealtime).toHaveBeenCalled();
  });

  it('disconnects realtime and skips records polling when both flags are off', async () => {
    getStateMock.mockResolvedValue(firstState);
    renderHook(() => useAppState({ enabled: false }));
    await act(async () => { await Promise.resolve(); });

    expect(getStateMock).not.toHaveBeenCalled();
    expect(realtime.connectRealtime).not.toHaveBeenCalled();
    expect(realtime.disconnectRealtime).toHaveBeenCalled();
  });

  it('keeps realtime connected without polling records when only realtimeEnabled is on', async () => {
    getStateMock.mockResolvedValue(firstState);
    renderHook(() => useAppState({ enabled: false, realtimeEnabled: true }));
    await act(async () => { await Promise.resolve(); });

    expect(realtime.connectRealtime).toHaveBeenCalled();
    expect(getStateMock).not.toHaveBeenCalled();
    expect(realtime.subscribeRealtime).not.toHaveBeenCalled();
  });

  it('exposes realtimeStatus from the realtime module', async () => {
    (realtime.getRealtimeStatus as ReturnType<typeof vi.fn>).mockReturnValue('connected');
    (realtime.subscribeRealtimeStatus as ReturnType<typeof vi.fn>).mockImplementation((cb: (s: string) => void) => {
      cb('connected');
      return () => {};
    });
    getStateMock.mockResolvedValue(firstState);
    const { result } = renderHook(() => useAppState());
    await act(async () => { await Promise.resolve(); });
    expect(result.current.realtimeStatus).toBe('connected');
  });
});
