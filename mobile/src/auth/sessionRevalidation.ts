/**
 * Revalidates a ready driver session with `GET /auth/driver/me`.
 *
 * `getDriverSession` opts out of the global 401 handler, so this path applies
 * the same bootstrap rule: clear the token only when it is still current, drop
 * driver queries, and return to binding. Network failures keep the session.
 */

import { useEffect, useRef } from 'react';
import { AppState } from 'react-native';

import { getDriverSession, isRevokedSessionError } from '../api/driverAuth';
import { recordsQueryKey } from '../hooks/recordsQuery';
import { stopLocationSharing } from '../location/shareLocation';
import { queryClient } from '../query/queryClient';
import { subscribeRealtimeReconnect } from '../realtime/realtimeClient';
import { clearDeviceToken, getCachedDeviceToken } from './deviceToken';

export const SESSION_REVALIDATE_MS = 15_000;

function dropDriverQueries(): void {
  void queryClient.cancelQueries({ queryKey: recordsQueryKey });
  queryClient.removeQueries({ queryKey: recordsQueryKey });
}

export async function revalidateDriverSession(
  onRevoked: () => void,
): Promise<void> {
  const token = getCachedDeviceToken();
  if (!token) return;

  try {
    await getDriverSession();
  } catch (error) {
    if (!isRevokedSessionError(error)) return;
    await stopLocationSharing();
    if (getCachedDeviceToken() === token) {
      await clearDeviceToken();
    }
    if (getCachedDeviceToken()) return;
    dropDriverQueries();
    onRevoked();
  }
}

export function useDriverSessionRevalidation(
  enabled: boolean,
  onRevoked: () => void,
): void {
  const onRevokedRef = useRef(onRevoked);
  onRevokedRef.current = onRevoked;

  useEffect(() => {
    if (!enabled) return;

    let cancelled = false;
    let inFlight = false;
    let appActive =
      AppState.currentState !== 'background' && AppState.currentState !== 'inactive';
    const run = () => {
      if (cancelled || inFlight || !appActive) return;
      inFlight = true;
      void revalidateDriverSession(() => {
        if (!cancelled) onRevokedRef.current();
      }).finally(() => {
        inFlight = false;
      });
    };

    const interval = setInterval(run, SESSION_REVALIDATE_MS);

    const appStateSub = AppState.addEventListener('change', (status) => {
      const returningToForeground = status === 'active' && !appActive;
      appActive = status === 'active';
      if (returningToForeground) run();
    });

    const unsubscribeReconnect = subscribeRealtimeReconnect(run);

    return () => {
      cancelled = true;
      clearInterval(interval);
      appStateSub.remove();
      unsubscribeReconnect();
    };
  }, [enabled]);
}
