// @vitest-environment jsdom

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('./authSession', () => ({
  getAccessToken: vi.fn(() => null),
  refreshAccessTokenOnce: vi.fn(async () => null),
  clearAccessToken: vi.fn(),
  getApiUrl: vi.fn(() => '/api'),
  notifyUnauthorized: vi.fn(),
}));

import {
  ApiError,
  cancelDriverInvite,
  createDriverInvite,
  deleteRecord,
  getDriverDevices,
  getDriverInvites,
  getState,
  revokeDriverDevice,
  suggestDeliveryFee,
} from './api';
import * as authSession from './authSession';

beforeEach(() => {
  vi.mocked(authSession.getAccessToken).mockReset();
  vi.mocked(authSession.getAccessToken).mockReturnValue(null);
  vi.mocked(authSession.refreshAccessTokenOnce).mockReset();
  vi.mocked(authSession.refreshAccessTokenOnce).mockResolvedValue(null);
  vi.mocked(authSession.clearAccessToken).mockReset();
  vi.mocked(authSession.notifyUnauthorized).mockReset();
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('suggestDeliveryFee', () => {
  it('accepts missing_shop_address from the API', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        new Response(
          JSON.stringify({
            address: 'Rua B, 2 - Centro, Porto Alegre',
            estimatedDistanceKm: null,
            estimatedRoundTripDistanceKm: null,
            hasDeliveryFeeTiers: true,
            feeAmount: null,
            status: 'missing_shop_address',
            outOfConfiguredRange: false,
            lowestMinKm: 0,
            highestMaxKm: 12,
            createOmitsFeeUsesSuggestion: true,
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        ),
      ),
    );

    const result = await suggestDeliveryFee('Rua B, 2 - Centro, Porto Alegre');
    expect(result.status).toBe('missing_shop_address');
    expect(result.feeAmount).toBeNull();
    expect(result.estimatedDistanceKm).toBeNull();
  });
});

describe('deleteRecord', () => {
  it('returns successfully for 204 No Content', async () => {
    const fetchMock = vi.fn(async () => new Response(null, { status: 204 }));
    vi.stubGlobal('fetch', fetchMock);

    await expect(deleteRecord('record-1')).resolves.toBeUndefined();
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('/api/records/record-1');
    expect(init.method).toBe('DELETE');
    expect(init.credentials).toBe('include');
  });

  it('throws NOT_FOUND for 404', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response(
      JSON.stringify({ error: { code: 'NOT_FOUND', message: 'Cadastro não encontrado.' } }),
      { status: 404, headers: { 'Content-Type': 'application/json' } },
    )));

    try {
      await deleteRecord('missing');
      throw new Error('Expected deleteRecord to reject');
    } catch (error) {
      expect(error).toBeInstanceOf(ApiError);
      expect((error as ApiError).code).toBe('NOT_FOUND');
      expect((error as ApiError).message).toBe('Cadastro não encontrado.');
    }
  });
});

describe('api auth handling', () => {
  it('retries once on 401 after refresh and sends Authorization header', async () => {
    vi.mocked(authSession.getAccessToken)
      .mockReturnValueOnce('old-token')   // initial request
      .mockReturnValueOnce('new-token')   // retry request
      .mockReturnValue('new-token');
    vi.mocked(authSession.refreshAccessTokenOnce).mockResolvedValue('new-token');

    const fetchMock = vi.fn()
      .mockResolvedValueOnce(new Response(JSON.stringify({ error: { code: 'UNAUTHORIZED', message: 'Sessão inválida ou expirada.' } }), {
        status: 401,
        headers: { 'Content-Type': 'application/json' },
      }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ items: [], returningToStore: false }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      }));
    vi.stubGlobal('fetch', fetchMock);

    const state = await getState();
    expect(state).toEqual({ items: [], returningToStore: false, routePlan: null });
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(authSession.refreshAccessTokenOnce).toHaveBeenCalledTimes(1);

    const firstInit = fetchMock.mock.calls[0][1] as RequestInit;
    const secondInit = fetchMock.mock.calls[1][1] as RequestInit;
    expect((firstInit.headers as Headers).get('Authorization')).toBe('Bearer old-token');
    expect((secondInit.headers as Headers).get('Authorization')).toBe('Bearer new-token');
  });

  it('clears session and notifies unauthorized when refresh fails', async () => {
    vi.mocked(authSession.getAccessToken).mockReturnValue('old-token');
    vi.mocked(authSession.refreshAccessTokenOnce).mockResolvedValue(null);

    const fetchMock = vi.fn().mockResolvedValue(new Response(JSON.stringify({ error: { code: 'UNAUTHORIZED', message: 'Sessão inválida ou expirada.' } }), {
      status: 401,
      headers: { 'Content-Type': 'application/json' },
    }));
    vi.stubGlobal('fetch', fetchMock);

    await expect(getState()).rejects.toMatchObject({ code: 'UNAUTHORIZED' });
    expect(authSession.clearAccessToken).toHaveBeenCalled();
    expect(authSession.notifyUnauthorized).toHaveBeenCalled();
  });
});

function jsonResponse(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

const createdInvite = {
  id: 'inv-1',
  label: 'Manhã',
  status: 'pending',
  expiresAt: '2026-12-22T12:00:00.000Z',
  createdAt: '2026-12-21T12:00:00.000Z',
};

const listedInvite = {
  ...createdInvite,
  usedAt: null,
  canceledAt: null,
};

describe('AUTH-03 driver invites API', () => {
  it('creates an invite once and does not log the code', async () => {
    const secret = 'codigo-unico-do-convite';
    const fetchMock = vi.fn(async (_input: RequestInfo | URL, _init?: RequestInit) => jsonResponse(201, {
      invite: createdInvite,
      code: secret,
      deepLink: `petroute://invite?code=${secret}`,
      webLink: `https://app.petroute.test/motorista?invite=${secret}`,
    }));
    vi.stubGlobal('fetch', fetchMock);
    const consoleSpies = (['log', 'info', 'debug', 'warn', 'error'] as const).map((method) => vi.spyOn(console, method));

    try {
      fetchMock.mockImplementationOnce(async () => jsonResponse(201, {
        invite: { ...createdInvite, label: null },
        code: secret,
        deepLink: `petroute://invite?code=${secret}`,
        webLink: `https://app.petroute.test/motorista?invite=${secret}`,
      }));
      await expect(createDriverInvite('   ')).resolves.toMatchObject({ code: secret });

      const result = await createDriverInvite('  Manhã  ');
      expect(result).toEqual({
        invite: createdInvite,
        code: secret,
        deepLink: `petroute://invite?code=${secret}`,
        webLink: `https://app.petroute.test/motorista?invite=${secret}`,
      });
      expect(result.invite).not.toHaveProperty('code');

      const firstInit = fetchMock.mock.calls[0][1];
      const secondInit = fetchMock.mock.calls[1][1];
      expect(JSON.parse(String(firstInit?.body))).toEqual({});
      expect(JSON.parse(String(secondInit?.body))).toEqual({ label: 'Manhã' });
      expect(String(fetchMock.mock.calls[1][0])).toBe('/api/driver-invites');
      expect(secondInit?.method).toBe('POST');

      const logged = JSON.stringify(consoleSpies.map((spy) => spy.mock.calls));
      expect(logged).not.toContain(secret);
    } finally {
      consoleSpies.forEach((spy) => spy.mockRestore());
    }
  });

  it('rejects an empty code without echoing it in the error', async () => {
    const secret = 'codigo-invalido';
    vi.stubGlobal('fetch', vi.fn(async () => jsonResponse(201, {
      invite: createdInvite,
      code: '',
      deepLink: `petroute://invite?code=${secret}`,
      webLink: 'https://app.petroute.test/motorista',
    })));

    await expect(createDriverInvite()).rejects.toMatchObject({
      code: 'INTERNAL_ERROR',
      message: 'Não foi possível gerar o convite.',
    });
  });

  it('lists invites and devices without secrets and accepts nullable device fields', async () => {
    const secret = 'codigo-da-lista';
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.endsWith('/driver-invites')) {
        return jsonResponse(200, {
          invites: [{ ...listedInvite, code: secret, codeHash: 'hash' }],
        });
      }
      return jsonResponse(200, {
        devices: [{
          id: 'dev-1',
          label: null,
          platform: 'android',
          deviceId: null,
          lastSeenAt: null,
          revokedAt: null,
          createdAt: '2026-12-21T11:00:00.000Z',
          tokenHash: secret,
        }],
      });
    }));

    const invites = await getDriverInvites();
    expect(invites).toEqual([listedInvite]);
    expect(invites[0]).not.toHaveProperty('code');
    expect(JSON.stringify(invites)).not.toContain(secret);

    const devices = await getDriverDevices();
    expect(devices).toEqual([{
      id: 'dev-1',
      label: null,
      platform: 'android',
      deviceId: null,
      lastSeenAt: null,
      revokedAt: null,
      createdAt: '2026-12-21T11:00:00.000Z',
    }]);
    expect(devices[0]).not.toHaveProperty('tokenHash');
    expect(JSON.stringify(devices)).not.toContain(secret);
  });

  it('maps 401, 403 and 404 and drops a code echoed by cancel', async () => {
    const secret = 'codigo-no-cancelamento';
    vi.stubGlobal('fetch', vi.fn()
      .mockResolvedValueOnce(jsonResponse(401, { error: { code: 'UNAUTHORIZED', message: 'Não autenticado.' } }))
      .mockResolvedValueOnce(jsonResponse(403, { error: { code: 'OTHER', message: 'Acesso não permitido.' } }))
      .mockResolvedValueOnce(jsonResponse(404, { error: { code: 'NOT_FOUND', message: 'Convite não encontrado.' } }))
      .mockResolvedValueOnce(jsonResponse(200, {
        invite: { id: 'inv-1', status: 'canceled', canceledAt: '2026-12-21T12:00:00.000Z', code: secret },
      })));

    await expect(getDriverInvites()).rejects.toMatchObject({ code: 'UNAUTHORIZED' });
    await expect(getDriverDevices()).rejects.toMatchObject({ code: 'FORBIDDEN' });
    await expect(cancelDriverInvite('missing')).rejects.toMatchObject({ code: 'NOT_FOUND' });

    const canceled = await cancelDriverInvite('inv-1');
    expect(canceled).toEqual({
      invite: { id: 'inv-1', status: 'canceled', canceledAt: '2026-12-21T12:00:00.000Z' },
    });
    expect(JSON.stringify(canceled)).not.toContain(secret);
  });

  it('revokes a device and keeps the public shape', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => jsonResponse(200, {
      device: {
        id: 'dev-1',
        label: 'Celular',
        platform: 'ios',
        deviceId: 'abc',
        lastSeenAt: '2026-12-21T12:00:00.000Z',
        revokedAt: '2026-12-21T12:30:00.000Z',
        createdAt: '2026-12-21T11:00:00.000Z',
        tokenHash: 'nope',
      },
    })));

    const result = await revokeDriverDevice('dev-1');
    expect(result.device.revokedAt).toBe('2026-12-21T12:30:00.000Z');
    expect(result.device).not.toHaveProperty('tokenHash');
    expect(result.device.label).toBe('Celular');
  });
});
