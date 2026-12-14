// @vitest-environment jsdom

import { act, cleanup, renderHook } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { AppState, PetRecord } from '../types';

const getStateMock = vi.hoisted(() => vi.fn());
vi.mock('../api', () => ({ getState: getStateMock }));

import { useAppState } from './useAppState';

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

    await advance(2000);
    expect(getStateMock).toHaveBeenCalledTimes(2);
  });

  it('replaces a request that has been pending for 10 seconds', async () => {
    vi.useFakeTimers();
    getStateMock.mockReturnValueOnce(new Promise<AppState>(() => undefined)).mockResolvedValue(secondState);

    const { result } = renderHook(() => useAppState());
    await advance(9999);
    expect(getStateMock).toHaveBeenCalledTimes(1);

    await advance(1);
    expect(getStateMock).toHaveBeenCalledTimes(2);
    expect((getStateMock.mock.calls[0][0] as AbortSignal).aborted).toBe(true);
    expect(result.current.state).toBe(secondState);
  });
});
