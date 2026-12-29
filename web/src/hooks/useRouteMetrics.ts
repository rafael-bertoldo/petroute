import { useCallback, useEffect, useRef, useState } from 'react';
import { ApiError, getRouteMetrics } from '../api';
import type { RouteMetrics } from '../route';

/** Fetches saved-order metrics on open, version change and manual refresh. Never on a timer tick. */
export function useRouteMetrics(enabled: boolean, versionKey: string | null) {
  const [metrics, setMetrics] = useState<RouteMetrics | null>(null);
  const [loading, setLoading] = useState(false);
  const inFlight = useRef(false);

  const refresh = useCallback(async () => {
    if (!enabled || inFlight.current) return;
    inFlight.current = true;
    setLoading(true);
    try {
      setMetrics(await getRouteMetrics());
    } catch (error) {
      if (error instanceof ApiError && error.code === 'NOT_FOUND') setMetrics(null);
    } finally {
      inFlight.current = false;
      setLoading(false);
    }
  }, [enabled]);

  useEffect(() => {
    if (!enabled || !versionKey) {
      setMetrics(null);
      return;
    }
    const timer = window.setTimeout(() => {
      void refresh();
    }, 300);
    return () => window.clearTimeout(timer);
  }, [enabled, versionKey, refresh]);

  return { metrics, loading, refresh };
}
