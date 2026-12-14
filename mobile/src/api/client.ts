/**
 * Minimal JSON HTTP client for the PetRoute API.
 *
 * Responsibilities:
 * - prefix every path with `API_BASE_URL` (`src/config/env.ts`);
 * - enforce a 10 s timeout per request through an `AbortController`;
 * - serialize/parse JSON and set `Content-Type` when there is a body;
 * - normalize non-OK responses via the `{ error: ... }` envelope parser;
 * - turn fetch rejections/timeouts into `ApiError` with `isNetworkError`.
 *
 * Payload validation stays in the services (`records.ts`), so this helper
 * returns the parsed `unknown` body and lets each operation validate it.
 */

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
  /** Test seam; defaults to the global `fetch`. */
  fetchImpl?: FetchLike;
};

function buildHeaders(hasBody: boolean): Record<string, string> {
  const headers: Record<string, string> = { Accept: 'application/json' };
  if (hasBody) {
    headers['Content-Type'] = 'application/json';
  }

  // Extension point: authentication is out of scope for this milestone
  // (MOBILE.md §8). When it lands, add the bearer/device header here so every
  // request gets it in one place.
  return headers;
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

  try {
    let response: Response;
    try {
      response = await Promise.race([
        fetchImpl(`${API_BASE_URL}${path}`, {
          method,
          headers: buildHeaders(body !== undefined),
          body: body === undefined ? undefined : JSON.stringify(body),
          signal: controller.signal,
        }),
        timeout,
      ]);
    } catch {
      throw new ApiError('INTERNAL_ERROR', fallbackMessage, {}, true);
    }

    if (!response.ok) {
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
