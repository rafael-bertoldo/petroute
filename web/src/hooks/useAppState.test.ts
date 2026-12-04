// @vitest-environment jsdom

import { act, cleanup, renderHook } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { AppState } from '../types';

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

const firstState: AppState = { items: [], returningToStore: false };
const secondState: AppState = { items: [], returningToStore: true };

afterEach(() => {
  cleanup();
  getStateMock.mockReset();
});

describe('useAppState', () => {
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
});
