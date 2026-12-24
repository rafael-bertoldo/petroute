/**
 * HTTP fallback for driver GPS updates.
 *
 * Socket.IO is disconnected while the app is backgrounded (`useAppLifecycle`),
 * so background location tasks POST here. Foreground watchers still prefer the
 * socket and fall back to this endpoint when the socket is down.
 */

import { loadDeviceToken } from '../auth/deviceToken';
import type { DriverLocationUpdatePayload } from '../realtime/realtimeClient';
import { request } from './client';

const POST_FALLBACK = 'Não foi possível enviar a localização.';

export type PostDriverLocationResult = {
  accepted: boolean;
  tracking: boolean;
};

function parseResult(body: unknown): PostDriverLocationResult {
  if (!body || typeof body !== 'object') {
    return { accepted: false, tracking: false };
  }
  const value = body as Record<string, unknown>;
  return {
    accepted: value.accepted === true,
    tracking: value.tracking === true,
  };
}

/** Primes the bearer cache (needed on cold background wakes) then POSTs. */
export async function postDriverLocation(
  payload: DriverLocationUpdatePayload,
): Promise<PostDriverLocationResult> {
  await loadDeviceToken();
  const body = await request('/driver/location', {
    method: 'POST',
    body: payload,
    fallbackMessage: POST_FALLBACK,
  });
  return parseResult(body);
}

/** Best-effort wrapper that never throws into TaskManager. */
export async function postDriverLocationSafe(
  payload: DriverLocationUpdatePayload,
): Promise<boolean> {
  try {
    const result = await postDriverLocation(payload);
    return result.accepted || result.tracking;
  } catch {
    return false;
  }
}
