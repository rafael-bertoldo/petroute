import { useCallback, useEffect, useRef, useState } from 'react';
import { getState } from '../api';
import type { AppState } from '../types';

const POLL_INTERVAL_MS = 2000;

type UseAppStateResult = {
  state: AppState | null;
  loading: boolean;
  error: boolean;
  refresh: () => void;
  removeRecord: (id: string) => void;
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
  const requestSequenceRef = useRef(0);
  const activeControllerRef = useRef<AbortController | null>(null);

  const load = useCallback(async (): Promise<void> => {
    activeControllerRef.current?.abort();

    const sequence = ++requestSequenceRef.current;
    const controller = new AbortController();
    activeControllerRef.current = controller;

    try {
      const next = await getState(controller.signal);
      if (!mountedRef.current || sequence !== requestSequenceRef.current) return;

      hasLoadedRef.current = true;
      setState(next);
      setError(false);
      setLoading(false);
    } catch {
      if (!mountedRef.current || sequence !== requestSequenceRef.current) return;

      // A failure before the first successful load exposes the error state.
      // Failures after that are silent: keep the last known data on screen.
      if (!hasLoadedRef.current) {
        setLoading(false);
        setError(true);
      }
    } finally {
      if (sequence === requestSequenceRef.current && activeControllerRef.current === controller) {
        activeControllerRef.current = null;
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
      requestSequenceRef.current += 1;
      activeControllerRef.current?.abort();
      activeControllerRef.current = null;
      window.clearInterval(intervalId);
    };
  }, [load]);

  const refresh = useCallback((): void => {
    void load();
  }, [load]);

  const removeRecord = useCallback((id: string): void => {
    setState((current) => current
      ? { ...current, items: current.items.filter((record) => record.id !== id) }
      : current);
  }, []);

  return { state, loading, error, refresh, removeRecord };
}
