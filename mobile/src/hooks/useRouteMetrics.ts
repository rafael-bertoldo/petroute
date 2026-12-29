import { useCallback, useEffect, useRef, useState } from 'react';

import { getRouteMetrics } from '../api/records';
import type { RouteMetrics } from '../lib/route';

/** Saved-order metrics on open, version change and pull-to-refresh. Never on location. */
export function useRouteMetrics(enabled: boolean, versionKey: string | null) {
  const [metrics, setMetrics] = useState<RouteMetrics | null>(null);
  const inFlight = useRef(false);

  const refresh = useCallback(async () => {
    if (!enabled || inFlight.current) return;
    inFlight.current = true;
    try {
      setMetrics(await getRouteMetrics());
    } catch {
      setMetrics(null);
    } finally {
      inFlight.current = false;
    }
  }, [enabled]);

  useEffect(() => {
    if (!enabled || !versionKey) {
      setMetrics(null);
      return;
    }
    const timer = setTimeout(() => {
      void refresh();
    }, 300);
    return () => clearTimeout(timer);
  }, [enabled, versionKey, refresh]);

  return { metrics, refresh };
}
