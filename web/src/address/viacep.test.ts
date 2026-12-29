import { describe, expect, it, vi } from 'vitest';
import { fetchViaCep } from './viacep';

describe('fetchViaCep', () => {
  it('returns success for valid payload', async () => {
    const fetchImpl = vi.fn(async () =>
      Response.json({
        logradouro: 'Rua A',
        bairro: 'Centro',
        localidade: 'Porto Alegre',
        uf: 'RS',
      }),
    );
    const result = await fetchViaCep('90000000', { fetchImpl, timeoutMs: 500 });
    expect(fetchImpl).toHaveBeenCalledWith(
      'https://viacep.com.br/ws/90000000/json/',
      expect.objectContaining({ referrerPolicy: 'no-referrer' }),
    );
    expect(result).toEqual({
      ok: true,
      data: { logradouro: 'Rua A', bairro: 'Centro', localidade: 'Porto Alegre', uf: 'RS' },
    });
  });

  it('returns malformed without calling fetch when cep is not eight digits', async () => {
    const fetchImpl = vi.fn();
    expect(await fetchViaCep('9000000', { fetchImpl })).toEqual({ ok: false, reason: 'malformed' });
    expect(await fetchViaCep('900000000', { fetchImpl })).toEqual({ ok: false, reason: 'malformed' });
    expect(await fetchViaCep('9000-000', { fetchImpl })).toEqual({ ok: false, reason: 'malformed' });
    expect(await fetchViaCep('90000abc', { fetchImpl })).toEqual({ ok: false, reason: 'malformed' });
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it('maps erro to not_found without throwing', async () => {
    const fetchImpl = vi.fn(async () => Response.json({ erro: true }));
    const result = await fetchViaCep('90000000', { fetchImpl });
    expect(result).toEqual({ ok: false, reason: 'not_found' });
  });

  it('maps network failure without throwing', async () => {
    const fetchImpl = vi.fn(async () => {
      throw new TypeError('Network');
    });
    const result = await fetchViaCep('90000000', { fetchImpl });
    expect(result).toEqual({ ok: false, reason: 'network' });
  });

  it('times out within budget', async () => {
    const fetchImpl = vi.fn(
      (_input: RequestInfo | URL, init?: RequestInit) =>
        new Promise<Response>((_resolve, reject) => {
          init?.signal?.addEventListener('abort', () => {
            reject(new DOMException('Aborted', 'AbortError'));
          });
        }),
    ) as typeof fetch;
    const result = await fetchViaCep('90000000', { fetchImpl, timeoutMs: 30 });
    expect(result).toEqual({ ok: false, reason: 'timeout' });
  }, 10_000);
});