/**
 * Server-side ViaCEP lookup for geocode hints only.
 * Never rewrites the customer address string — city/UF/postalcode feed Nominatim.
 */

export type CepLocalityHint = {
  city: string;
  state: string;
  postalcode: string;
};

export type ViaCepLookupDeps = {
  fetchImpl?: typeof fetch;
  timeoutMs?: number;
};

const DEFAULT_TIMEOUT_MS = 2500;

/**
 * Resolve city/UF from an 8-digit CEP. Returns null on not-found / network / malformed.
 * Does not throw.
 */
export async function lookupCepLocality(
  cep: string | null | undefined,
  deps: ViaCepLookupDeps = {},
): Promise<CepLocalityHint | null> {
  const digits = String(cep ?? '').replace(/\D/g, '');
  if (!/^\d{8}$/.test(digits)) return null;

  const fetchImpl = deps.fetchImpl ?? fetch;
  const timeoutMs = deps.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const response = await fetchImpl(`https://viacep.com.br/ws/${digits}/json/`, {
      signal: controller.signal,
      headers: { Accept: 'application/json' },
    });
    if (!response.ok) return null;
    const payload = await response.json() as Record<string, unknown>;
    if (payload.erro === true || payload.erro === 'true') return null;
    const city = typeof payload.localidade === 'string' ? payload.localidade.trim() : '';
    const state = typeof payload.uf === 'string' ? payload.uf.trim().toUpperCase() : '';
    if (!city) return null;
    return {
      city,
      state: /^[A-Z]{2}$/.test(state) ? state : 'RS',
      postalcode: digits,
    };
  } catch {
    return null;
  } finally {
    clearTimeout(timeoutId);
  }
}
