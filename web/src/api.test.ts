// @vitest-environment jsdom

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('./authSession', () => ({
  getAccessToken: vi.fn(() => null),
  refreshAccessTokenOnce: vi.fn(async () => null),
  clearAccessToken: vi.fn(),
  getApiUrl: vi.fn(() => '/api'),
  notifyUnauthorized: vi.fn(),
}));

import { ApiError, deleteRecord, getState } from './api';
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
    expect(state).toEqual({ items: [], returningToStore: false });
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
