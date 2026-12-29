// @vitest-environment jsdom

import { act, cleanup, renderHook } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

const getRouteMetrics = vi.fn();

vi.mock('../api', () => ({
  ApiError: class ApiError extends Error {
    code: string;
    constructor(code: string, message: string) {
      super(message);
      this.code = code;
    }
  },
  getRouteMetrics: (...args: unknown[]) => getRouteMetrics(...args),
}));

import { useRouteMetrics } from './useRouteMetrics';

afterEach(() => {
  cleanup();
  getRouteMetrics.mockReset();
  vi.useRealTimers();
});

describe('useRouteMetrics', () => {
  it('fetches once per key and again only when the key changes or on refresh', async () => {
    vi.useFakeTimers();
    getRouteMetrics.mockResolvedValue({ method: null, stops: [] });

    const { rerender, result } = renderHook(
      ({ key }: { key: string | null }) => useRouteMetrics(key != null, key),
      { initialProps: { key: '1:t1:pickup:a' } },
    );

    await act(async () => {
      await vi.advanceTimersByTimeAsync(300);
    });
    expect(getRouteMetrics).toHaveBeenCalledTimes(1);

    rerender({ key: '1:t1:pickup:a' });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(300);
    });
    expect(getRouteMetrics).toHaveBeenCalledTimes(1);

    rerender({ key: '1:t2:pickup:a,pickup:b' });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(300);
    });
    expect(getRouteMetrics).toHaveBeenCalledTimes(2);

    await act(async () => {
      await result.current.refresh();
    });
    expect(getRouteMetrics).toHaveBeenCalledTimes(3);
  });

  it('does not fetch without a saved-order key', async () => {
    vi.useFakeTimers();
    renderHook(() => useRouteMetrics(false, null));
    await act(async () => {
      await vi.advanceTimersByTimeAsync(300);
    });
    expect(getRouteMetrics).not.toHaveBeenCalled();
  });
});
