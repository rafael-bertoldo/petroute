import { useCallback, useEffect, useRef, useState } from 'react';
import { ApiError, getRouteMetrics } from '../api';
import type { RouteMetrics } from '../route';

/** Fetches saved-order metrics on open, version/stop-list change and manual refresh. Never on a timer tick. */
export function useRouteMetrics(enabled: boolean, versionKey: string | null) {
  const [metrics, setMetrics] = useState<RouteMetrics | null>(null);
  const [loading, setLoading] = useState(false);
  const inFlight = useRef(false);
  const requestedKey = useRef<string | null>(null);

  const load = useCallback(async (force: boolean) => {
    if (!enabled || !versionKey) return;
    if (inFlight.current) return;
    if (!force && requestedKey.current === versionKey) return;
    inFlight.current = true;
    requestedKey.current = versionKey;
    setLoading(true);
    try {
      setMetrics(await getRouteMetrics());
    } catch (error) {
      if (error instanceof ApiError && error.code === 'NOT_FOUND') setMetrics(null);
    } finally {
      inFlight.current = false;
      setLoading(false);
    }
  }, [enabled, versionKey]);

  const refresh = useCallback(async () => {
    await load(true);
  }, [load]);

  useEffect(() => {
    if (!enabled || !versionKey) {
      requestedKey.current = null;
      setMetrics(null);
      return;
    }
    if (requestedKey.current === versionKey) return;
    const timer = window.setTimeout(() => {
      void load(false);
    }, 300);
    return () => window.clearTimeout(timer);
  }, [enabled, versionKey, load]);

  return { metrics, loading, refresh };
}
