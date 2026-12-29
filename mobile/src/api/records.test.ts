import { API_BASE_URL } from '../config/env';
import { ApiError } from './errors';
import { getRouteMetrics, getState, isPetRecord, setReturningToStore, updateRecordStatus } from './records';
import type { PetRecord } from './types';

function makeRecord(overrides: Partial<PetRecord> = {}): PetRecord {
  return {
    id: 'rec-1',
    tutor: 'Maria',
    address: 'Rua A, 123',
    pets: ['Rex', 'Mimi'],
    pickupDate: '2026-12-03',
    pickupTime: '14:30',
    observations: 'Cobrir ao sair',
    paymentStatus: 'pendente',
    paid: false,
    outstandingAmount: 25,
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

function jsonResponse(payload: unknown, status = 200): Response {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: async () => payload,
  } as unknown as Response;
}

const originalFetch = global.fetch;
const fetchMock = jest.fn();

function installFetch() {
  global.fetch = fetchMock as unknown as typeof fetch;
  fetchMock.mockReset();
}

function lastCall(): { url: string; init: RequestInit } {
  const call = fetchMock.mock.calls[fetchMock.mock.calls.length - 1];
  return { url: call[0] as string, init: (call[1] ?? {}) as RequestInit };
}

beforeEach(installFetch);
afterEach(() => {
  global.fetch = originalFetch;
  jest.clearAllMocks();
});

describe('isPetRecord', () => {
  it('accepts a full wire-shaped record', () => {
    expect(isPetRecord(makeRecord())).toBe(true);
  });

  it('accepts round-trip estimate values when present', () => {
    expect(
      isPetRecord(
        makeRecord({
          estimatedRoundTripDistanceKm: 12.3,
          estimatedRoundTripDurationMin: 25,
        }),
      ),
    ).toBe(true);
  });

  it('accepts null estimates and ignores stripped estimatedOriginAddress if present', () => {
    expect(
      isPetRecord(
        makeRecord({
          estimatedRoundTripDistanceKm: null,
          estimatedRoundTripDurationMin: null,
        }),
      ),
    ).toBe(true);
    // Wire strips estimatedOriginAddress; if an older payload still includes it, guard must not reject.
    expect(
      isPetRecord({
        ...makeRecord({
          estimatedRoundTripDistanceKm: null,
          estimatedRoundTripDurationMin: null,
        }),
        estimatedOriginAddress: null,
      } as PetRecord),
    ).toBe(true);
  });

  it('rejects records missing required wire fields', () => {
    const { completed, ...withoutCompleted } = makeRecord();
    expect(completed).toBe(false);
    expect(isPetRecord(withoutCompleted)).toBe(false);
    expect(isPetRecord({ ...makeRecord(), pets: ['Rex', 1] })).toBe(false);
    expect(isPetRecord({ ...makeRecord(), paymentStatus: 'invalido' })).toBe(false);
    expect(isPetRecord({ ...makeRecord(), serviceStatus: 'outro' })).toBe(false);
    expect(isPetRecord(null)).toBe(false);
    expect(isPetRecord([])).toBe(false);
  });

  it('rejects invalid round-trip estimate types', () => {
    expect(
      isPetRecord({ ...makeRecord(), estimatedRoundTripDistanceKm: '12' }),
    ).toBe(false);
    expect(
      isPetRecord({ ...makeRecord(), estimatedRoundTripDurationMin: '25' }),
    ).toBe(false);
  });
});

describe('getState', () => {
  it('fetches and validates the list', async () => {
    const record = makeRecord();
    fetchMock.mockResolvedValue(
      jsonResponse({ items: [record], returningToStore: true }),
    );

    await expect(getState()).resolves.toEqual({
      items: [record],
      returningToStore: true,
      routePlan: null,
    });

    const { url, init } = lastCall();
    expect(url).toBe(`${API_BASE_URL}/records`);
    expect(init.method).toBe('GET');
    expect(init.body).toBeUndefined();
    expect((init.headers as Record<string, string>)['Content-Type']).toBeUndefined();
    expect(init.signal).toBeInstanceOf(AbortSignal);
  });

  it('passes through shopAddress when the server sends it', async () => {
    const record = makeRecord();
    fetchMock.mockResolvedValue(
      jsonResponse({
        items: [record],
        returningToStore: false,
        shopAddress: '  Rua Loja, 10  ',
      }),
    );

    await expect(getState()).resolves.toEqual({
      items: [record],
      returningToStore: false,
      shopAddress: 'Rua Loja, 10',
      routePlan: null,
    });
  });

  it('keeps working when shopAddress is null or omitted (older servers)', async () => {
    const record = makeRecord();
    fetchMock
      .mockResolvedValueOnce(
        jsonResponse({ items: [record], returningToStore: false, shopAddress: null }),
      )
      .mockResolvedValueOnce(
        jsonResponse({ items: [record], returningToStore: true }),
      )
      .mockResolvedValueOnce(
        jsonResponse({ items: [record], returningToStore: false, shopAddress: '   ' }),
      );

    await expect(getState()).resolves.toEqual({
      items: [record],
      returningToStore: false,
      shopAddress: null,
      routePlan: null,
    });
    await expect(getState()).resolves.toEqual({
      items: [record],
      returningToStore: true,
      routePlan: null,
    });
    await expect(getState()).resolves.toEqual({
      items: [record],
      returningToStore: false,
      shopAddress: null,
      routePlan: null,
    });
  });

  it('keeps an optional routePlan and ignores a malformed one', async () => {
    const record = makeRecord();
    const plan = {
      routeDate: '2026-12-03',
      version: 1,
      source: 'manual',
      updatedAt: '2026-12-03T12:00:00.000Z',
      origin: 'shop',
      stops: [
        {
          sequence: 1,
          recordId: record.id,
          kind: 'pickup',
          pickupTime: '14:30',
          hasCoordinates: true,
          excludedFromTotal: false,
        },
      ],
    };
    fetchMock
      .mockResolvedValueOnce(jsonResponse({ items: [record], returningToStore: false, routePlan: plan }))
      .mockResolvedValueOnce(jsonResponse({ items: [record], returningToStore: false, routePlan: { version: 1 } }));

    await expect(getState()).resolves.toMatchObject({ routePlan: plan });
    await expect(getState()).resolves.toMatchObject({ routePlan: null });
  });

  it('treats missing metrics on an old server as no totals', async () => {
    fetchMock.mockResolvedValue(jsonResponse({ error: { code: 'NOT_FOUND', message: 'missing' } }, 404));
    await expect(getRouteMetrics()).resolves.toBeNull();
  });

  it('rejects an invalid payload with the list fallback message', async () => {
    fetchMock.mockResolvedValue(
      jsonResponse({ items: [{ id: 'x' }], returningToStore: false }),
    );

    await expect(getState()).rejects.toMatchObject({
      name: 'ApiError',
      code: 'INTERNAL_ERROR',
      message: 'Não foi possível carregar os cadastros.',
      isNetworkError: false,
    });
  });

  it('rejects a non-boolean returningToStore', async () => {
    fetchMock.mockResolvedValue(
      jsonResponse({ items: [makeRecord()], returningToStore: 'sim' }),
    );

    await expect(getState()).rejects.toBeInstanceOf(ApiError);
  });

  it('keeps the server envelope for a non-OK response', async () => {
    fetchMock.mockResolvedValue(
      jsonResponse(
        { error: { code: 'INTERNAL_ERROR', message: 'Erro interno do servidor.' } },
        500,
      ),
    );

    await expect(getState()).rejects.toMatchObject({
      code: 'INTERNAL_ERROR',
      message: 'Erro interno do servidor.',
      isNetworkError: false,
    });
  });

  it('marks fetch rejections as network errors', async () => {
    fetchMock.mockRejectedValue(new TypeError('Network request failed'));

    await expect(getState()).rejects.toMatchObject({
      code: 'INTERNAL_ERROR',
      message: 'Não foi possível carregar os cadastros.',
      isNetworkError: true,
    });
  });
});

describe('updateRecordStatus', () => {
  it('PATCHes an encoded id and returns the updated record', async () => {
    const updated = makeRecord({ pickupStatus: 'a_caminho' });
    fetchMock.mockResolvedValue(jsonResponse({ record: updated }));

    await expect(
      updateRecordStatus('id com espaço/1', { pickupStatus: 'a_caminho' }),
    ).resolves.toEqual(updated);

    const { url, init } = lastCall();
    expect(url).toBe(`${API_BASE_URL}/records/id%20com%20espa%C3%A7o%2F1`);
    expect(init.method).toBe('PATCH');
    expect((init.headers as Record<string, string>)['Content-Type']).toBe('application/json');
    expect(JSON.parse(init.body as string)).toEqual({ pickupStatus: 'a_caminho' });
  });

  it('sends only the provided fields', async () => {
    fetchMock.mockResolvedValue(jsonResponse({ record: makeRecord() }));

    await updateRecordStatus('rec-1', { returnStatus: 'a_caminho' });

    const { init } = lastCall();
    expect(JSON.parse(init.body as string)).toStrictEqual({
      returnStatus: 'a_caminho',
    });
    expect(JSON.parse(init.body as string)).not.toHaveProperty('pickupStatus');
  });

  it('surfaces a 422 envelope with fields', async () => {
    fetchMock.mockResolvedValue(
      jsonResponse(
        {
          error: {
            code: 'VALIDATION_ERROR',
            message: 'Não foi possível atualizar o status.',
            fields: { pickupStatus: 'Transição de status de retirada inválida.' },
          },
        },
        422,
      ),
    );

    await expect(
      updateRecordStatus('rec-1', { pickupStatus: 'coletado' }),
    ).rejects.toMatchObject({
      code: 'VALIDATION_ERROR',
      message: 'Não foi possível atualizar o status.',
      fields: { pickupStatus: 'Transição de status de retirada inválida.' },
      isNetworkError: false,
    });
  });

  it('rejects an invalid record payload', async () => {
    fetchMock.mockResolvedValue(jsonResponse({ record: { id: 'rec-1' } }));

    await expect(
      updateRecordStatus('rec-1', { pickupStatus: 'a_caminho' }),
    ).rejects.toMatchObject({
      code: 'INTERNAL_ERROR',
      message: 'Não foi possível atualizar o status.',
    });
  });

  it('marks network failures with the status fallback message', async () => {
    fetchMock.mockRejectedValue(new TypeError('Network request failed'));

    await expect(
      updateRecordStatus('rec-1', { pickupStatus: 'a_caminho' }),
    ).rejects.toMatchObject({
      message: 'Não foi possível atualizar o status.',
      isNetworkError: true,
    });
  });
});

describe('setReturningToStore', () => {
  it('PATCHes /state and returns the boolean flag', async () => {
    fetchMock.mockResolvedValue(jsonResponse({ returningToStore: true }));

    await expect(setReturningToStore(true)).resolves.toBe(true);

    const { url, init } = lastCall();
    expect(url).toBe(`${API_BASE_URL}/state`);
    expect(init.method).toBe('PATCH');
    expect(JSON.parse(init.body as string)).toEqual({ returningToStore: true });
  });

  it('rejects a response without a boolean flag', async () => {
    fetchMock.mockResolvedValue(jsonResponse({ returningToStore: 'true' }));

    await expect(setReturningToStore(false)).rejects.toMatchObject({
      code: 'INTERNAL_ERROR',
      message: 'Não foi possível atualizar o status.',
    });
  });

  it('surfaces the validation envelope for an invalid value', async () => {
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

    await expect(setReturningToStore(false)).rejects.toMatchObject({
      code: 'VALIDATION_ERROR',
      fields: { returningToStore: 'Informe verdadeiro ou falso.' },
    });
  });
});
