/**
 * Minimal JSON HTTP client for the PetRoute API.
 *
 * Responsibilities:
 * - prefix every path with `API_BASE_URL` (`src/config/env.ts`);
 * - enforce a 10 s timeout per request through an `AbortController`;
 * - serialize/parse JSON and set `Content-Type` when there is a body;
 * - add `Authorization: Bearer <deviceToken>` when a device is bound;
 * - normalize non-OK responses via the `{ error: ... }` envelope parser;
 * - clear the device token and return to binding on a 401;
 * - turn fetch rejections/timeouts into `ApiError` with `isNetworkError`.
 *
 * Payload validation stays in the services (`records.ts`), so this helper
 * returns the parsed `unknown` body and lets each operation validate it.
 */

import { getCachedDeviceToken } from '../auth/deviceToken';
import { reportUnauthorized } from '../auth/unauthorized';
import { API_BASE_URL } from '../config/env';
import { ApiError, readApiError } from './errors';

export const REQUEST_TIMEOUT_MS = 10_000;

export type FetchLike = (
  input: string,
  init?: RequestInit,
) => Promise<Response>;

export type RequestOptions = {
  method?: 'GET' | 'PATCH' | 'POST' | 'DELETE';
  /** JSON-serializable request body. Omitted for body-less requests. */
  body?: unknown;
  /** External cancellation (TanStack Query passes its own signal). */
  signal?: AbortSignal;
  /** pt-BR operation message used when the server gives none. */
  fallbackMessage: string;
  /**
   * Set to `false` for the claim endpoint, where a 401 means an invalid invite
   * rather than a revoked device. Defaults to `true` for every API request.
   */
  handleUnauthorized?: boolean;
  /** Test seam; defaults to the global `fetch`. */
  fetchImpl?: FetchLike;
};

function buildHeaders(hasBody: boolean): { headers: Record<string, string>; token: string | null } {
  const headers: Record<string, string> = { Accept: 'application/json' };
  if (hasBody) {
    headers['Content-Type'] = 'application/json';
  }

  // One centralized place for REST auth. Bootstrap primes the in-memory token
  // before any screen request, so this read stays synchronous and an abort
  // that arrives immediately can still cancel the fetch. The token is never logged.
  const token = getCachedDeviceToken();
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }
  return { headers, token };
}

/**
 * Sends one request and resolves with the parsed JSON payload (or `undefined`
 * for `204 No Content`). Rejects with `ApiError` on network failure, timeout,
 * non-OK HTTP status or an unparsable success body.
 */
export async function request(
  path: string,
  options: RequestOptions,
): Promise<unknown> {
  const {
    method = 'GET',
    body,
    signal,
    fallbackMessage,
    handleUnauthorized = true,
    fetchImpl = fetch,
  } = options;

  const controller = new AbortController();
  const onExternalAbort = () => controller.abort();
  if (signal) {
    if (signal.aborted) {
      controller.abort();
    } else {
      signal.addEventListener('abort', onExternalAbort);
    }
  }

  let timeoutId: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timeoutId = setTimeout(() => {
      // Cancel the in-flight request and fail fast, even if the fetch
      // implementation ignores the abort signal.
      controller.abort();
      reject(new ApiError('INTERNAL_ERROR', fallbackMessage, {}, true));
    }, REQUEST_TIMEOUT_MS);
  });
  // If this promise rejects after the race already settled, the extra rejection
  // must not surface as unhandled. `Promise.race` still observes it.
  void timeout.catch(() => undefined);

  try {
    let response: Response;
    const built = buildHeaders(body !== undefined);
    const tokenAtRequest = built.token;
    try {
      response = await Promise.race([
        fetchImpl(`${API_BASE_URL}${path}`, {
          method,
          headers: built.headers,
          body: body === undefined ? undefined : JSON.stringify(body),
          signal: controller.signal,
        }),
        timeout,
      ]);
    } catch {
      throw new ApiError('INTERNAL_ERROR', fallbackMessage, {}, true);
    }

    if (!response.ok) {
      // Only the token that was sent may be cleared. A 401 for an older
      // request must not wipe a token saved while it was in flight, and a
      // request that carried no token is not a revoked device. Claim opts out
      // via `handleUnauthorized: false`.
      if (
        response.status === 401 &&
        handleUnauthorized &&
        tokenAtRequest &&
        getCachedDeviceToken() === tokenAtRequest
      ) {
        await reportUnauthorized();
      }
      throw await readApiError(response, fallbackMessage);
    }

    if (response.status === 204) {
      return undefined;
    }

    try {
      return await response.json();
    } catch {
      throw new ApiError('INTERNAL_ERROR', fallbackMessage);
    }
  } finally {
    if (timeoutId !== undefined) {
      clearTimeout(timeoutId);
    }
    signal?.removeEventListener('abort', onExternalAbort);
  }
}
