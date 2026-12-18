import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook } from '@testing-library/react-native';
import type { ReactNode } from 'react';

import { ApiError } from '../api/errors';
import type { AppState, PetRecord } from '../api/types';
import { recordsQueryKey } from './recordsQuery';
import { useRecordStatusMutation } from './useRecordStatusMutation';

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

function jsonResponse(payload: unknown, status = 200): Response {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: async () => payload,
  } as unknown as Response;
}

function validationErrorResponse(): Response {
  return jsonResponse(
    {
      error: {
        code: 'VALIDATION_ERROR',
        message: 'Não foi possível atualizar o status.',
        fields: { pickupStatus: 'Transição de status de retirada inválida.' },
      },
    },
    422,
  );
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

describe('useRecordStatusMutation', () => {
  it('applies the optimistic pickup change before the request resolves', async () => {
    const gate = deferred<Response>();
    fetchMock.mockReturnValue(gate.promise);

    const client = createClient();
    const initial = makeState([makeRecord()]);
    client.setQueryData(recordsQueryKey, initial);

    const { result } = await renderHook(() => useRecordStatusMutation(), {
      wrapper: createWrapper(client),
    });

    let mutationPromise!: Promise<PetRecord>;
    await act(async () => {
      mutationPromise = result.current.mutateAsync({
        id: 'rec-1',
        patch: { pickupStatus: 'a_caminho' },
      });
      mutationPromise.catch(() => undefined);
      await flush();
    });

    const optimistic = client.getQueryData<AppState>(recordsQueryKey);
    expect(optimistic?.items[0].pickupStatus).toBe('a_caminho');
    // The snapshot itself is never mutated, so rollback can restore it as-is.
    expect(initial.items[0].pickupStatus).toBe('pendente');
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls[0][0]).toMatch(/\/records\/rec-1$/);
    expect(JSON.parse(fetchMock.mock.calls[0][1].body as string)).toEqual({
      pickupStatus: 'a_caminho',
    });

    const serverRecord = makeRecord({ pickupStatus: 'a_caminho' });
    gate.resolve(jsonResponse({ record: serverRecord }));

    await act(async () => {
      await mutationPromise;
    });

    const cached = client.getQueryData<AppState>(recordsQueryKey);
    expect(cached?.items[0]).toEqual(serverRecord);
  });

  it('clears serviceStatus and recomputes completed when the return advances', async () => {
    const gate = deferred<Response>();
    fetchMock.mockReturnValue(gate.promise);

    const client = createClient();
    const initial = makeState([
      makeRecord({
        pickupStatus: 'coletado',
        returnStatus: 'pendente',
        serviceStatus: 'em_servico',
      }),
    ]);
    client.setQueryData(recordsQueryKey, initial);

    const { result } = await renderHook(() => useRecordStatusMutation(), {
      wrapper: createWrapper(client),
    });

    let mutationPromise!: Promise<PetRecord>;
    await act(async () => {
      mutationPromise = result.current.mutateAsync({
        id: 'rec-1',
        patch: { returnStatus: 'entregue' },
      });
      mutationPromise.catch(() => undefined);
      await flush();
    });

    const optimistic = client.getQueryData<AppState>(recordsQueryKey);
    expect(optimistic?.items[0].returnStatus).toBe('entregue');
    expect(optimistic?.items[0].serviceStatus).toBeNull();
    expect(optimistic?.items[0].completed).toBe(true);

    gate.resolve(
      jsonResponse({
        record: makeRecord({
          pickupStatus: 'coletado',
          returnStatus: 'entregue',
          serviceStatus: null,
          completed: true,
        }),
      }),
    );

    await act(async () => {
      await mutationPromise;
    });
  });

  it('does not create cached data when the list is not cached yet', async () => {
    fetchMock.mockResolvedValue(
      jsonResponse({ record: makeRecord({ pickupStatus: 'a_caminho' }) }),
    );

    const client = createClient();
    const { result } = await renderHook(() => useRecordStatusMutation(), {
      wrapper: createWrapper(client),
    });

    let mutationPromise!: Promise<PetRecord>;
    await act(async () => {
      mutationPromise = result.current.mutateAsync({
        id: 'rec-1',
        patch: { pickupStatus: 'a_caminho' },
      });
      mutationPromise.catch(() => undefined);
      await flush();
    });

    // No optimistic write happened, and the success response is not used to
    // seed a list that does not exist.
    expect(client.getQueryData(recordsQueryKey)).toBeUndefined();

    await act(async () => {
      await mutationPromise;
    });

    expect(client.getQueryData(recordsQueryKey)).toBeUndefined();
  });

  it('rolls back to the exact snapshot on 422 and keeps the ApiError', async () => {
    fetchMock.mockResolvedValue(validationErrorResponse());

    const client = createClient();
    const initial = makeState([
      makeRecord(),
      makeRecord({ id: 'rec-2', tutor: 'João' }),
    ]);
    client.setQueryData(recordsQueryKey, initial);

    const { result } = await renderHook(() => useRecordStatusMutation(), {
      wrapper: createWrapper(client),
    });

    let mutationPromise!: Promise<PetRecord>;
    await act(async () => {
      mutationPromise = result.current.mutateAsync({
        id: 'rec-1',
        patch: { pickupStatus: 'coletado' },
      });
      mutationPromise.catch(() => undefined);
      await expect(mutationPromise).rejects.toMatchObject({
        code: 'VALIDATION_ERROR',
        fields: { pickupStatus: 'Transição de status de retirada inválida.' },
      });
    });
    // TanStack Query batches the final mutation-state notification on a timer.
    await act(async () => {
      await flush();
    });

    // Byte-for-byte rollback: structural sharing may rebuild the outer object,
    // so compare the serialized state and the full snapshot.
    const rolledBack = client.getQueryData<AppState>(recordsQueryKey);
    expect(rolledBack).toEqual(initial);
    expect(JSON.stringify(rolledBack)).toBe(JSON.stringify(initial));
    expect(result.current.isError).toBe(true);
    expect(result.current.error).toBeInstanceOf(ApiError);
    expect(result.current.error?.message).toBe(
      'Não foi possível atualizar o status.',
    );
    expect(result.current.error?.fields.pickupStatus).toBe(
      'Transição de status de retirada inválida.',
    );

    // `retry: 0`: one request, no automatic retry.
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('replaces only the updated item with the authoritative server record', async () => {
    const other = makeRecord({ id: 'rec-2', tutor: 'João' });
    const serverRecord = makeRecord({
      pickupStatus: 'coletado',
      serviceStatus: null,
    });
    fetchMock.mockResolvedValue(jsonResponse({ record: serverRecord }));

    const client = createClient();
    client.setQueryData(recordsQueryKey, makeState([makeRecord(), other]));

    const { result } = await renderHook(() => useRecordStatusMutation(), {
      wrapper: createWrapper(client),
    });

    await act(async () => {
      await result.current.mutateAsync({
        id: 'rec-1',
        patch: { pickupStatus: 'coletado' },
      });
    });

    const cached = client.getQueryData<AppState>(recordsQueryKey);
    expect(cached?.items).toHaveLength(2);
    expect(cached?.items[0]).toEqual(serverRecord);
    expect(cached?.items[1]).toBe(other);
    expect(cached?.returningToStore).toBe(false);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('sends exactly one request for a failed mutation (retry: 0)', async () => {
    fetchMock.mockResolvedValue(
      jsonResponse(
        {
          error: {
            code: 'INTERNAL_ERROR',
            message: 'Erro interno do servidor.',
          },
        },
        500,
      ),
    );

    const client = createClient();
    const initial = makeState([makeRecord()]);
    client.setQueryData(recordsQueryKey, initial);

    const { result } = await renderHook(() => useRecordStatusMutation(), {
      wrapper: createWrapper(client),
    });

    await act(async () => {
      await expect(
        result.current.mutateAsync({
          id: 'rec-1',
          patch: { pickupStatus: 'a_caminho' },
        }),
      ).rejects.toMatchObject({ code: 'INTERNAL_ERROR' });
    });

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const rolledBack = client.getQueryData<AppState>(recordsQueryKey);
    expect(rolledBack).toEqual(initial);
    expect(JSON.stringify(rolledBack)).toBe(JSON.stringify(initial));
  });
});
