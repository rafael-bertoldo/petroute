import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook } from '@testing-library/react-native';
import type { ReactNode } from 'react';

import { ApiError } from '../api/errors';
import type { AppState, PetRecord } from '../api/types';
import { recordsQueryKey } from './recordsQuery';
import { useReturningToStoreMutation } from './useReturningToStoreMutation';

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
    pickupStatus: 'coletado',
    returnStatus: 'pendente',
    serviceStatus: null,
    createdAt: '2026-12-03T21:00:00.000Z',
    completed: false,
    ...overrides,
  };
}

function makeState(
  items: PetRecord[],
  returningToStore = false,
): AppState {
  return { items, returningToStore };
}

function jsonResponse(payload: unknown, status = 200): Response {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: async () => payload,
  } as unknown as Response;
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

function createClient(): QueryClient {
  const client = new QueryClient({
    defaultOptions: {
      queries: { retry: false, staleTime: Infinity, gcTime: Infinity },
      mutations: { retry: 0 },
    },
  });
  clients.push(client);
  return client;
}

function createWrapper(client: QueryClient) {
  return function Wrapper({ children }: { children: ReactNode }) {
    return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
  };
}

function flush(): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, 0);
  });
}

const originalFetch = global.fetch;
const fetchMock = jest.fn();
const clients: QueryClient[] = [];

beforeEach(() => {
  fetchMock.mockReset();
  global.fetch = fetchMock as unknown as typeof fetch;
});

afterEach(async () => {
  // Let TanStack Query's batched notifications land inside act(), then drop
  // the mutation cache so its 5-minute GC timer does not keep Jest alive.
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
  for (const client of clients) {
    client.clear();
  }
  clients.length = 0;
  global.fetch = originalFetch;
  jest.clearAllMocks();
});

describe('useReturningToStoreMutation', () => {
  it('optimistically flips the flag and sends the requested value', async () => {
    const gate = deferred<Response>();
    fetchMock.mockReturnValue(gate.promise);

    const client = createClient();
    const initial = makeState([makeRecord()], false);
    client.setQueryData(recordsQueryKey, initial);

    const { result } = await renderHook(() => useReturningToStoreMutation(), {
      wrapper: createWrapper(client),
    });

    let mutationPromise!: Promise<boolean>;
    await act(async () => {
      mutationPromise = result.current.mutateAsync(true);
      mutationPromise.catch(() => undefined);
      await flush();
    });

    expect(client.getQueryData<AppState>(recordsQueryKey)?.returningToStore).toBe(
      true,
    );
    expect(initial.returningToStore).toBe(false);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls[0][0]).toMatch(/\/state$/);
    expect(JSON.parse(fetchMock.mock.calls[0][1].body as string)).toEqual({
      returningToStore: true,
    });

    gate.resolve(jsonResponse({ returningToStore: true }));

    await act(async () => {
      await mutationPromise;
    });

    expect(client.getQueryData<AppState>(recordsQueryKey)?.returningToStore).toBe(
      true,
    );
  });

  it('stores the boolean returned by the server, not the requested value', async () => {
    fetchMock.mockResolvedValue(jsonResponse({ returningToStore: false }));

    const client = createClient();
    const initial = makeState([makeRecord()], false);
    client.setQueryData(recordsQueryKey, initial);

    const { result } = await renderHook(() => useReturningToStoreMutation(), {
      wrapper: createWrapper(client),
    });

    await act(async () => {
      await result.current.mutateAsync(true);
    });

    expect(client.getQueryData<AppState>(recordsQueryKey)?.returningToStore).toBe(
      false,
    );
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('rolls back to the exact snapshot on failure and keeps the ApiError', async () => {
    fetchMock.mockResolvedValue(
      jsonResponse(
        {
          error: {
            code: 'VALIDATION_ERROR',
            message: 'Não foi possível atualizar o status.',
            fields: { returningToStore: 'Informe verdadeiro ou falso.' },
          },
        },
        422,
      ),
    );

    const client = createClient();
    const initial = makeState([makeRecord()], false);
    client.setQueryData(recordsQueryKey, initial);

    const { result } = await renderHook(() => useReturningToStoreMutation(), {
      wrapper: createWrapper(client),
    });

    await act(async () => {
      await expect(result.current.mutateAsync(true)).rejects.toMatchObject({
        code: 'VALIDATION_ERROR',
        fields: { returningToStore: 'Informe verdadeiro ou falso.' },
      });
    });
    // TanStack Query batches the final mutation-state notification on a timer.
    await act(async () => {
      await flush();
    });

    const rolledBack = client.getQueryData<AppState>(recordsQueryKey);
    expect(rolledBack).toEqual(initial);
    expect(JSON.stringify(rolledBack)).toBe(JSON.stringify(initial));
    expect(result.current.error).toBeInstanceOf(ApiError);
    expect(result.current.error?.fields.returningToStore).toBe(
      'Informe verdadeiro ou falso.',
    );
    // `retry: 0`: one PATCH, no retry.
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('does not simulate the em_servico side effect locally', async () => {
    fetchMock.mockResolvedValue(jsonResponse({ returningToStore: false }));

    const client = createClient();
    client.setQueryData(
      recordsQueryKey,
      makeState([makeRecord()], true),
    );

    const { result } = await renderHook(() => useReturningToStoreMutation(), {
      wrapper: createWrapper(client),
    });

    await act(async () => {
      await result.current.mutateAsync(false);
    });

    // The record keeps its previous serviceStatus until the poll reconciles.
    const cached = client.getQueryData<AppState>(recordsQueryKey);
    expect(cached?.returningToStore).toBe(false);
    expect(cached?.items[0].serviceStatus).toBeNull();
  });

  it('does not create cached data when the list is not cached yet', async () => {
    fetchMock.mockResolvedValue(jsonResponse({ returningToStore: true }));

    const client = createClient();
    const { result } = await renderHook(() => useReturningToStoreMutation(), {
      wrapper: createWrapper(client),
    });

    await act(async () => {
      await result.current.mutateAsync(true);
    });

    expect(client.getQueryData(recordsQueryKey)).toBeUndefined();
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('sends exactly one request for a failed mutation (retry: 0)', async () => {
    fetchMock.mockResolvedValue(
      jsonResponse(
        { error: { code: 'INTERNAL_ERROR', message: 'Erro interno do servidor.' } },
        500,
      ),
    );

    const client = createClient();
    const initial = makeState([makeRecord()], true);
    client.setQueryData(recordsQueryKey, initial);

    const { result } = await renderHook(() => useReturningToStoreMutation(), {
      wrapper: createWrapper(client),
    });

    await act(async () => {
      await expect(result.current.mutateAsync(false)).rejects.toMatchObject({
        code: 'INTERNAL_ERROR',
      });
    });

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const rolledBack = client.getQueryData<AppState>(recordsQueryKey);
    expect(rolledBack).toEqual(initial);
    expect(JSON.stringify(rolledBack)).toBe(JSON.stringify(initial));
  });
});
