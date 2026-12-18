import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook } from '@testing-library/react-native';
import type { ReactNode } from 'react';

import type { AppState, PetRecord } from '../api/types';
import { recordsQueryKey } from './recordsQuery';
import { selectRecord, useRecord } from './useRecord';

function makeRecord(overrides: Partial<PetRecord> = {}): PetRecord {
  return {
    id: 'rec-1',
    tutor: 'Maria',
    address: 'Rua A, 123',
    pets: ['Rex'],
    pickupDate: '2026-12-03',
    pickupTime: '14:30',
    observations: null,
    paymentStatus: 'pago',
    paid: true,
    outstandingAmount: null,
    estimatedRoundTripDistanceKm: null,
    estimatedRoundTripDurationMin: null,
    pickupStatus: 'pendente',
    returnStatus: 'pendente',
    serviceStatus: null,
    createdAt: '2026-12-03T21:00:00.000Z',
    completed: false,
    ...overrides,
  };
}

function makeState(items: PetRecord[]): AppState {
  return { items, returningToStore: false };
}

function createWrapper(client: QueryClient) {
  return function Wrapper({ children }: { children: ReactNode }) {
    return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
  };
}

function makeClient(staleTime = Infinity): QueryClient {
  return new QueryClient({
    defaultOptions: {
      queries: { staleTime, retry: false, gcTime: Infinity },
    },
  });
}

describe('selectRecord', () => {
  it('finds the record by id and returns undefined otherwise', () => {
    const record = makeRecord();
    const state = makeState([record]);

    expect(selectRecord(state, 'rec-1')).toBe(record);
    expect(selectRecord(state, 'ausente')).toBeUndefined();
    expect(selectRecord(undefined, 'rec-1')).toBeUndefined();
  });
});

async function stop(
  rendered: { unmount: () => void | Promise<void> },
  client: QueryClient,
) {
  await act(async () => {
    await rendered.unmount();
  });
  client.clear();
}

describe('useRecord', () => {
  it('is loading before the first list result arrives', async () => {
    const client = makeClient();
    const originalFetch = global.fetch;
    // A fetch that only settles when the query is aborted (unmount), so the
    // request timeout and its timer are released during cleanup.
    global.fetch = jest.fn((_url: string, init?: RequestInit) =>
      new Promise<Response>((_resolve, reject) => {
        init?.signal?.addEventListener('abort', () => {
          reject(new DOMException('Aborted', 'AbortError'));
        });
      }),
    ) as unknown as typeof fetch;

    try {
      const rendered = await renderHook(() => useRecord('rec-1'), {
        wrapper: createWrapper(client),
      });

      expect(rendered.result.current.status).toBe('loading');
      expect(rendered.result.current.record).toBeUndefined();
      expect(rendered.result.current.error).toBeNull();

      await stop(rendered, client);
    } finally {
      global.fetch = originalFetch;
    }
  });

  it('derives a found record from the cached list', async () => {
    const client = makeClient();
    const record = makeRecord();
    client.setQueryData<AppState>(recordsQueryKey, makeState([record]));

    const rendered = await renderHook(() => useRecord('rec-1'), {
      wrapper: createWrapper(client),
    });

    expect(rendered.result.current.status).toBe('found');
    expect(rendered.result.current.record).toEqual(record);
    expect(rendered.result.current.error).toBeNull();

    await stop(rendered, client);
  });

  it('reports not-found when the list loaded without the id', async () => {
    const client = makeClient();
    client.setQueryData<AppState>(recordsQueryKey, makeState([makeRecord()]));

    const rendered = await renderHook(() => useRecord('outro-id'), {
      wrapper: createWrapper(client),
    });

    expect(rendered.result.current.status).toBe('not-found');
    expect(rendered.result.current.record).toBeUndefined();
    expect(rendered.result.current.error).toBeNull();

    await stop(rendered, client);
  });

  it('keeps the last record when a background refetch fails', async () => {
    jest.useFakeTimers();
    const client = makeClient();
    const record = makeRecord();
    const state = makeState([record]);
    const originalFetch = global.fetch;
    const fetchMock = jest
      .fn()
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: async () => state,
      })
      .mockRejectedValue(new TypeError('Network request failed'));
    global.fetch = fetchMock as unknown as typeof fetch;

    try {
      const rendered = await renderHook(() => useRecord('rec-1'), {
        wrapper: createWrapper(client),
      });

      // First list load succeeds.
      await act(async () => {
        await jest.advanceTimersByTimeAsync(0);
      });

      expect(rendered.result.current.status).toBe('found');
      expect(rendered.result.current.record).toEqual(record);

      // The 5-minute fallback poll fails (and exhausts its retries). Data must
      // be preserved and the failure must stay silent.
      await act(async () => {
        await jest.advanceTimersByTimeAsync(300_000);
      });

      expect(fetchMock.mock.calls.length).toBeGreaterThan(1);
      expect(rendered.result.current.status).toBe('found');
      expect(rendered.result.current.record).toEqual(record);
      expect(rendered.result.current.error).toBeNull();

      await stop(rendered, client);
    } finally {
      global.fetch = originalFetch;
      jest.useRealTimers();
    }
  });

  it('still surfaces an error when the very first load fails', async () => {
    jest.useFakeTimers();
    const client = makeClient(0);
    const originalFetch = global.fetch;
    global.fetch = jest.fn(() =>
      Promise.reject(new TypeError('Network request failed')),
    ) as unknown as typeof fetch;

    try {
      const rendered = await renderHook(() => useRecord('rec-1'), {
        wrapper: createWrapper(client),
      });

      // No cached data yet: the first failure is a real error, not silence.
      expect(rendered.result.current.status).toBe('loading');

      // Exhaust the two retries scheduled by `recordsQueryOptions`.
      await act(async () => {
        await jest.advanceTimersByTimeAsync(10_000);
      });

      expect(rendered.result.current.status).toBe('error');
      expect(rendered.result.current.record).toBeUndefined();
      expect(rendered.result.current.error).not.toBeNull();

      await stop(rendered, client);
    } finally {
      global.fetch = originalFetch;
      jest.useRealTimers();
    }
  });

  it('reports an error when the list query fails', async () => {
    jest.useFakeTimers();
    const client = makeClient(0);
    const originalFetch = global.fetch;
    global.fetch = jest.fn(() =>
      Promise.reject(new TypeError('Network request failed')),
    ) as unknown as typeof fetch;

    try {
      const rendered = await renderHook(() => useRecord('rec-1'), {
        wrapper: createWrapper(client),
      });

      expect(rendered.result.current.status).toBe('loading');

      // Exhaust the two retries scheduled by `recordsQueryOptions`.
      await act(async () => {
        await jest.advanceTimersByTimeAsync(10_000);
      });

      expect(rendered.result.current.status).toBe('error');
      expect(rendered.result.current.record).toBeUndefined();
      expect(rendered.result.current.error).toMatchObject({
        message: 'Não foi possível carregar os cadastros.',
        isNetworkError: true,
      });

      await stop(rendered, client);
    } finally {
      global.fetch = originalFetch;
      jest.useRealTimers();
    }
  });
});
