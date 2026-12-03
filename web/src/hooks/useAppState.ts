import { useCallback, useEffect, useRef, useState } from 'react';
import { getState } from '../api';
import type { AppState } from '../types';

const POLL_INTERVAL_MS = 2000;

type UseAppStateResult = {
  state: AppState | null;
  loading: boolean;
  error: boolean;
  refresh: () => void;
};

/**
 * Shared polling hook for the reception and driver pages.
 * Fetches immediately and then every 2 seconds, keeping the last successful
 * data during transient failures.
 */
export function useAppState(): UseAppStateResult {
  const [state, setState] = useState<AppState | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);

  const mountedRef = useRef(true);
  const hasLoadedRef = useRef(false);

  const load = useCallback(async (): Promise<void> => {
    try {
      const next = await getState();
      if (!mountedRef.current) return;

      hasLoadedRef.current = true;
      setState(next);
      setError(false);
      setLoading(false);
    } catch {
      if (!mountedRef.current) return;

      // A failure before the first successful load exposes the error state.
      // Failures after that are silent: keep the last known data on screen.
      if (!hasLoadedRef.current) {
        setLoading(false);
        setError(true);
      }
    }
  }, []);

  useEffect(() => {
    mountedRef.current = true;
    void load();

    const intervalId = window.setInterval(() => {
      void load();
    }, POLL_INTERVAL_MS);

    return () => {
      mountedRef.current = false;
      window.clearInterval(intervalId);
    };
  }, [load]);

  const refresh = useCallback((): void => {
    void load();
  }, [load]);

  return { state, loading, error, refresh };
}
