import { useCallback, useEffect, useRef, useState } from 'react';

import { getRouteMetrics } from '../api/records';
import type { RouteMetrics } from '../lib/route';

/** Saved-order metrics on open, version/stop-list change and pull-to-refresh. Never on location. */
export function useRouteMetrics(enabled: boolean, versionKey: string | null) {
  const [metrics, setMetrics] = useState<RouteMetrics | null>(null);
  const inFlight = useRef(false);
  const requestedKey = useRef<string | null>(null);

  const load = useCallback(async (force: boolean) => {
    if (!enabled || !versionKey) return;
    if (inFlight.current) return;
    if (!force && requestedKey.current === versionKey) return;
    inFlight.current = true;
    requestedKey.current = versionKey;
    try {
      setMetrics(await getRouteMetrics());
    } catch {
      setMetrics(null);
    } finally {
      inFlight.current = false;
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
    const timer = setTimeout(() => {
      void load(false);
    }, 300);
    return () => clearTimeout(timer);
  }, [enabled, versionKey, load]);

  return { metrics, refresh };
}
