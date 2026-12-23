import { getDeviceToken, saveDeviceToken } from '../auth/deviceToken';
import { setUnauthorizedHandler } from '../auth/unauthorized';
import { REQUEST_TIMEOUT_MS, request, type FetchLike } from './client';
import { API_BASE_URL } from '../config/env';

const FALLBACK = 'Não foi possível atualizar o status.';

function jsonResponse(payload: unknown, status = 200): Response {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: async () => payload,
  } as unknown as Response;
}

function makeFetch(result: Response | Promise<Response>): jest.Mock {
  return jest.fn(() => Promise.resolve(result));
}

afterEach(() => {
  jest.useRealTimers();
  jest.clearAllMocks();
});

describe('request', () => {
  it('prefixes the base URL, parses JSON and sends only Accept without a body', async () => {
    const fetchImpl = makeFetch(jsonResponse({ items: [], returningToStore: false }));

    const payload = await request('/records', {
      fetchImpl: fetchImpl as unknown as FetchLike,
      fallbackMessage: FALLBACK,
    });

    expect(payload).toEqual({ items: [], returningToStore: false });
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    const [url, init] = fetchImpl.mock.calls[0] as [string, RequestInit];
    expect(url).toBe(`${API_BASE_URL}/records`);
    expect(init.method).toBe('GET');
    expect(init.headers).toEqual({ Accept: 'application/json' });
    expect(init.body).toBeUndefined();
  });

  it('sets Content-Type and serializes the body when present', async () => {
    const fetchImpl = makeFetch(jsonResponse({ returningToStore: true }));

    await request('/state', {
      method: 'PATCH',
      body: { returningToStore: true },
      fetchImpl: fetchImpl as unknown as FetchLike,
      fallbackMessage: FALLBACK,
    });

    const [, init] = fetchImpl.mock.calls[0] as [string, RequestInit];
    expect(init.headers).toEqual({
      Accept: 'application/json',
      'Content-Type': 'application/json',
    });
    expect(init.body).toBe('{"returningToStore":true}');
  });

  it('keeps the server code and fields for a non-OK response', async () => {
    const fetchImpl = makeFetch(
      jsonResponse(
        {
          error: {
            code: 'VALIDATION_ERROR',
            message: FALLBACK,
            fields: { returnStatus: 'Transição inválida.' },
          },
        },
        422,
      ),
    );

    await expect(
      request('/records/1', {
        method: 'PATCH',
        body: { returnStatus: 'entregue' },
        fetchImpl: fetchImpl as unknown as FetchLike,
        fallbackMessage: FALLBACK,
      }),
    ).rejects.toMatchObject({
      code: 'VALIDATION_ERROR',
      fields: { returnStatus: 'Transição inválida.' },
      isNetworkError: false,
    });
  });

  it('turns fetch rejections into network errors', async () => {
    const fetchImpl = jest.fn(() => Promise.reject(new TypeError('Network request failed')));

    await expect(
      request('/records', {
        fetchImpl: fetchImpl as unknown as FetchLike,
        fallbackMessage: FALLBACK,
      }),
    ).rejects.toMatchObject({
      code: 'INTERNAL_ERROR',
      message: FALLBACK,
      isNetworkError: true,
    });
  });

  it('treats an unparsable success body as a non-network INTERNAL_ERROR', async () => {
    const fetchImpl = makeFetch({
      ok: true,
      status: 200,
      json: async () => {
        throw new SyntaxError('Unexpected end of JSON input');
      },
    } as unknown as Response);

    await expect(
      request('/records', {
        fetchImpl: fetchImpl as unknown as FetchLike,
        fallbackMessage: FALLBACK,
      }),
    ).rejects.toMatchObject({
      code: 'INTERNAL_ERROR',
      message: FALLBACK,
      isNetworkError: false,
    });
  });

  it('returns undefined for 204 No Content', async () => {
    const fetchImpl = makeFetch({ ok: true, status: 204 } as unknown as Response);

    await expect(
      request('/records/1', {
        method: 'DELETE',
        fetchImpl: fetchImpl as unknown as FetchLike,
        fallbackMessage: FALLBACK,
      }),
    ).resolves.toBeUndefined();
  });

  it(`times out after ${REQUEST_TIMEOUT_MS} ms, aborts the request and reports a network error`, async () => {
    jest.useFakeTimers();
    let capturedSignal: AbortSignal | undefined;
    const fetchImpl = jest.fn((_url: string, init?: RequestInit) => {
      capturedSignal = init?.signal ?? undefined;
      return new Promise<Response>(() => {
        // Deliberately never settles: only the timeout can finish this test.
      });
    });

    const pending = request('/records', {
      fetchImpl: fetchImpl as unknown as FetchLike,
      fallbackMessage: FALLBACK,
    });
    const assertion = expect(pending).rejects.toMatchObject({
      code: 'INTERNAL_ERROR',
      message: FALLBACK,
      isNetworkError: true,
    });

    jest.advanceTimersByTime(REQUEST_TIMEOUT_MS);
    await assertion;

    expect(capturedSignal?.aborted).toBe(true);
  });

  it('forwards an external abort signal to fetch', async () => {
    const controller = new AbortController();
    const fetchImpl = jest.fn((_url: string, init?: RequestInit) => {
      return new Promise<Response>((_resolve, reject) => {
        init?.signal?.addEventListener('abort', () => {
          reject(new DOMException('Aborted', 'AbortError'));
        });
      });
    });

    const pending = request('/records', {
      signal: controller.signal,
      fetchImpl: fetchImpl as unknown as FetchLike,
      fallbackMessage: FALLBACK,
    });
    const assertion = expect(pending).rejects.toMatchObject({
      isNetworkError: true,
    });

    controller.abort();
    await assertion;
  });

  it('sends the device token and clears it on a 401 for that same token', async () => {
    await saveDeviceToken('token-a');
    const onUnauthorized = jest.fn();
    setUnauthorizedHandler(onUnauthorized);
    const fetchImpl = makeFetch(
      jsonResponse(
        { error: { code: 'DEVICE_UNAUTHORIZED', message: 'Aparelho não autorizado.' } },
        401,
      ),
    );

    await expect(
      request('/records', {
        fetchImpl: fetchImpl as unknown as FetchLike,
        fallbackMessage: FALLBACK,
      }),
    ).rejects.toMatchObject({ code: 'DEVICE_UNAUTHORIZED', status: 401 });

    const [, init] = fetchImpl.mock.calls[0] as [string, RequestInit];
    expect(init.headers).toEqual({
      Accept: 'application/json',
      Authorization: 'Bearer token-a',
    });
    expect(onUnauthorized).toHaveBeenCalledWith('Acesso revogado. Vincule o aparelho novamente.');
    expect(await getDeviceToken()).toBeNull();
  });

  it('does not clear a token saved while a 401 for the previous token is in flight', async () => {
    await saveDeviceToken('token-a');
    const onUnauthorized = jest.fn();
    setUnauthorizedHandler(onUnauthorized);
    const fetchImpl = jest.fn(async () => {
      await saveDeviceToken('token-b');
      return jsonResponse(
        { error: { code: 'DEVICE_UNAUTHORIZED', message: 'Aparelho não autorizado.' } },
        401,
      );
    });

    await expect(
      request('/records', {
        fetchImpl: fetchImpl as unknown as FetchLike,
        fallbackMessage: FALLBACK,
      }),
    ).rejects.toMatchObject({ status: 401 });

    expect(onUnauthorized).not.toHaveBeenCalled();
    expect(await getDeviceToken()).toBe('token-b');
  });

  it('does not treat a claim 401 as a revoked device', async () => {
    await saveDeviceToken('token-a');
    const onUnauthorized = jest.fn();
    setUnauthorizedHandler(onUnauthorized);
    const fetchImpl = makeFetch(
      jsonResponse(
        { error: { code: 'DRIVER_INVITE_INVALID', message: 'Convite inválido ou expirado.' } },
        401,
      ),
    );

    await expect(
      request('/auth/driver/claim', {
        method: 'POST',
        body: { code: 'usado', platform: 'android', deviceId: 'device-1' },
        handleUnauthorized: false,
        fetchImpl: fetchImpl as unknown as FetchLike,
        fallbackMessage: 'Convite inválido ou expirado.',
      }),
    ).rejects.toMatchObject({ code: 'DRIVER_INVITE_INVALID', status: 401 });

    expect(onUnauthorized).not.toHaveBeenCalled();
    expect(await getDeviceToken()).toBe('token-a');
  });

  it('does not clear the token on a 403 forbidden response', async () => {
    await saveDeviceToken('token-a');
    const onUnauthorized = jest.fn();
    setUnauthorizedHandler(onUnauthorized);
    const fetchImpl = makeFetch(
      jsonResponse(
        { error: { code: 'FORBIDDEN', message: 'Acesso não permitido.' } },
        403,
      ),
    );

    await expect(
      request('/records/1', {
        method: 'PATCH',
        body: { pickupStatus: 'a_caminho' },
        fetchImpl: fetchImpl as unknown as FetchLike,
        fallbackMessage: FALLBACK,
      }),
    ).rejects.toMatchObject({ code: 'FORBIDDEN', status: 403 });

    expect(onUnauthorized).not.toHaveBeenCalled();
    expect(await getDeviceToken()).toBe('token-a');
  });

  it('does not report unauthorized when a 401 arrives with no device token', async () => {
    const onUnauthorized = jest.fn();
    setUnauthorizedHandler(onUnauthorized);
    const fetchImpl = makeFetch(
      jsonResponse(
        { error: { code: 'DEVICE_UNAUTHORIZED', message: 'Aparelho não autorizado.' } },
        401,
      ),
    );

    await expect(
      request('/records', {
        fetchImpl: fetchImpl as unknown as FetchLike,
        fallbackMessage: FALLBACK,
      }),
    ).rejects.toMatchObject({ status: 401 });

    expect(onUnauthorized).not.toHaveBeenCalled();
  });
});
