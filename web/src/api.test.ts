// @vitest-environment jsdom

import { afterEach, describe, expect, it, vi } from 'vitest';
import { ApiError, deleteRecord } from './api';

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('deleteRecord', () => {
  it('returns successfully for 204 No Content', async () => {
    const fetchMock = vi.fn(async () => new Response(null, { status: 204 }));
    vi.stubGlobal('fetch', fetchMock);

    await expect(deleteRecord('record-1')).resolves.toBeUndefined();
    expect(fetchMock).toHaveBeenCalledWith('/api/records/record-1', { method: 'DELETE' });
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
