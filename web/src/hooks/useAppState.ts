import { useCallback, useEffect, useRef, useState } from 'react';
import { getState } from '../api';
import type { AppState } from '../types';
import {
  connectRealtime,
  disconnectRealtime,
  getRealtimeStatus,
  isDuplicateEvent,
  subscribeRealtime,
  subscribeRealtimeConnect,
  subscribeRealtimeStatus,
  type RealtimeStatus,
} from '../realtime';

// Fallback sync only; real-time updates are primary (see websocket subscriptions below).
const POLL_INTERVAL_MS = 300000; // 5 minutes
/** A request pending this long is treated as stuck and replaced on the next tick. */
const REQUEST_TIMEOUT_MS = 10000;

type UseAppStateResult = {
  state: AppState | null;
  loading: boolean;
  error: boolean;
  refresh: () => void;
  removeRecord: (id: string) => void;
  realtimeStatus: RealtimeStatus;
};

type UseAppStateOptions = {
  /**
   * When false, polling is suspended but already loaded data is kept.
   * Used by the admin shell to stop requests on non-operational routes
   * without losing the shared state.
   */
  enabled?: boolean;
  /**
   * When true, keep the reception socket connected even if records polling
   * is off. Defaults to `enabled` so Dashboard and similar screens still
   * disconnect. Motoristas uses this to receive driver.device.changed
   * without becoming an operational polling route.
   */
  realtimeEnabled?: boolean;
};

/**
 * Shared polling hook for the reception and driver pages.
 * Fetches immediately and then every 5 minutes as a fallback, keeping the last
 * successful data during transient failures. Real-time WS events are the
 * primary update mechanism and trigger an immediate refetch.
 */
export function useAppState({
  enabled = true,
  realtimeEnabled = enabled,
}: UseAppStateOptions = {}): UseAppStateResult {
  const [state, setState] = useState<AppState | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);
  const [realtimeStatus, setRealtimeStatus] = useState<RealtimeStatus>(() => getRealtimeStatus());

  const mountedRef = useRef(true);
  const hasLoadedRef = useRef(false);
  const requestSequenceRef = useRef(0);
  const activeControllerRef = useRef<AbortController | null>(null);
  const activeStartedAtRef = useRef(0);

  const load = useCallback(async (): Promise<void> => {
    activeControllerRef.current?.abort();

    const sequence = ++requestSequenceRef.current;
    const controller = new AbortController();
    activeControllerRef.current = controller;
    activeStartedAtRef.current = Date.now();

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
    return () => {
      mountedRef.current = false;
    };
  }, []);

  useEffect(() => {
    if (!realtimeEnabled) {
      disconnectRealtime();
      setRealtimeStatus('disconnected');
      return;
    }

    connectRealtime();
    const unsubStatus = subscribeRealtimeStatus((next) => {
      if (mountedRef.current) setRealtimeStatus(next);
    });

    return () => {
      unsubStatus();
      disconnectRealtime();
    };
  }, [realtimeEnabled]);

  useEffect(() => {
    if (!enabled) {
      activeControllerRef.current?.abort();
      activeControllerRef.current = null;
      return;
    }

    void load();

    const onRealtimeEvent = (envelope: { eventId?: string }) => {
      if (isDuplicateEvent(envelope.eventId)) return;
      void load();
    };
    const onReconnect = () => {
      // Resync after (re)connect to cover events missed while disconnected.
      void load();
    };
    const unsubCreated = subscribeRealtime('pet.created', onRealtimeEvent);
    const unsubReady = subscribeRealtime('pet.return.ready', onRealtimeEvent);
    // Additive mutation event (newer backends). Older backends simply never emit it.
    const unsubChanged = subscribeRealtime('records.changed', onRealtimeEvent);
    const unsubConnect = subscribeRealtimeConnect(onReconnect);

    const intervalId = window.setInterval(() => {
      // Let a slow response finish instead of aborting it on every tick.
      const pendingFor = Date.now() - activeStartedAtRef.current;
      if (activeControllerRef.current !== null && pendingFor < REQUEST_TIMEOUT_MS) return;
      void load();
    }, POLL_INTERVAL_MS);

    return () => {
      requestSequenceRef.current += 1;
      activeControllerRef.current?.abort();
      activeControllerRef.current = null;
      window.clearInterval(intervalId);
      unsubCreated();
      unsubReady();
      unsubChanged();
      unsubConnect();
    };
  }, [enabled, load]);

  const refresh = useCallback((): void => {
    void load();
  }, [load]);

  const removeRecord = useCallback((id: string): void => {
    setState((current) => current
      ? { ...current, items: current.items.filter((record) => record.id !== id) }
      : current);
  }, []);

  return { state, loading, error, refresh, removeRecord, realtimeStatus };
}
