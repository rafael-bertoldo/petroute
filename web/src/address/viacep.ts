import type { ViaCepData, ViaCepFetchResult, ViaCepLookupFailureReason } from './types';

export const VIACEP_TIMEOUT_MS = 3000;

export const VIACEP_HINT_COPY: Record<ViaCepLookupFailureReason, string> = {
  not_found: 'CEP não encontrado. Preencha o endereço manualmente.',
  timeout: 'Não foi possível consultar o CEP a tempo. Preencha o endereço manualmente.',
  network: 'Não foi possível consultar o CEP. Preencha o endereço manualmente.',
  malformed: 'Resposta inválida ao consultar o CEP. Preencha o endereço manualmente.',
};

export const VIACEP_LOADING_COPY = 'Buscando CEP…';

export const VIACEP_CITY_WIDE_COPY =
  'Este CEP é geral da cidade. Informe logradouro e bairro manualmente.';

export const LEGACY_NUMERO_UNCERTAIN_COPY =
  'Confira o número do endereço; não foi possível identificá-lo com segurança no texto antigo.';

export const CEP_HELP_COPY = 'Informe o CEP para preencher logradouro, bairro, cidade e UF.';

type FetchImpl = typeof fetch;

function parseViaCepPayload(payload: unknown): ViaCepData | ViaCepLookupFailureReason {
  if (typeof payload !== 'object' || payload === null || Array.isArray(payload)) {
    return 'malformed';
  }

  const row = payload as Record<string, unknown>;
  if (row.erro === true || row.erro === 'true') {
    return 'not_found';
  }

  const logradouro = typeof row.logradouro === 'string' ? row.logradouro.trim() : '';
  const bairro = typeof row.bairro === 'string' ? row.bairro.trim() : '';
  const localidade = typeof row.localidade === 'string' ? row.localidade.trim() : '';
  const uf = typeof row.uf === 'string' ? row.uf.trim() : '';

  if (!logradouro && !bairro && !localidade && !uf) {
    return 'malformed';
  }

  return { logradouro, bairro, localidade, uf };
}

/**
 * Fetches ViaCEP. Never throws — failures are returned as `{ ok: false, reason }`.
 */
export async function fetchViaCep(
  cepDigits: string,
  options?: {
    signal?: AbortSignal;
    timeoutMs?: number;
    fetchImpl?: FetchImpl;
  },
): Promise<ViaCepFetchResult> {
  if (!/^\d{8}$/.test(cepDigits)) {
    return { ok: false, reason: 'malformed' };
  }

  const fetchImpl = options?.fetchImpl ?? fetch;
  const timeoutMs = options?.timeoutMs ?? VIACEP_TIMEOUT_MS;

  const controller = new AbortController();
  const parentSignal = options?.signal;
  const onParentAbort = (): void => controller.abort();
  if (parentSignal) {
    if (parentSignal.aborted) {
      return { ok: false, reason: 'network' };
    }
    parentSignal.addEventListener('abort', onParentAbort, { once: true });
  }

  const timeoutId = globalThis.setTimeout(() => controller.abort(), timeoutMs);

  try {
    const response = await fetchImpl(`https://viacep.com.br/ws/${cepDigits}/json/`, {
      signal: controller.signal,
      referrerPolicy: 'no-referrer',
    });

    let payload: unknown;
    try {
      payload = await response.json();
    } catch {
      return { ok: false, reason: 'malformed' };
    }

    const parsed = parseViaCepPayload(payload);
    if (typeof parsed === 'string') {
      return { ok: false, reason: parsed };
    }

    return { ok: true, data: parsed };
  } catch (error) {
    if (error instanceof DOMException && error.name === 'AbortError') {
      if (parentSignal?.aborted) {
        return { ok: false, reason: 'network' };
      }
      return { ok: false, reason: 'timeout' };
    }
    return { ok: false, reason: 'network' };
  } finally {
    globalThis.clearTimeout(timeoutId);
    if (parentSignal) {
      parentSignal.removeEventListener('abort', onParentAbort);
    }
  }
}