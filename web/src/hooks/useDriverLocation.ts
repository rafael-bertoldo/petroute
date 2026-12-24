import { useCallback, useEffect, useRef, useState } from 'react';
import { getDriverLocation } from '../api';
import { isNewerDriverLocation } from '../lib/driverLocationFreshness';
import {
  isDuplicateEvent,
  subscribeRealtime,
  subscribeRealtimeConnect,
  type RealtimeEnvelope,
} from '../realtime';
import type { DriverLocationSnapshot, DriverLocationState } from '../types';

function isLocationPayload(payload: unknown): payload is DriverLocationSnapshot {
  if (typeof payload !== 'object' || payload === null) return false;
  const value = payload as Record<string, unknown>;
  return typeof value.lat === 'number' && typeof value.lng === 'number' && typeof value.updatedAt === 'string';
}

function toSnapshot(payload: DriverLocationSnapshot): DriverLocationSnapshot {
  return {
    driverId: payload.driverId || 'single-driver',
    lat: payload.lat,
    lng: payload.lng,
    accuracyM: payload.accuracyM ?? null,
    heading: payload.heading ?? null,
    speedMps: payload.speedMps ?? null,
    timestamp: payload.timestamp || payload.updatedAt,
    updatedAt: payload.updatedAt,
  };
}

export function useDriverLocation() {
  const [state, setState] = useState<DriverLocationState>({ tracking: false, location: null });
  const [error, setError] = useState(false);
  const mountedRef = useRef(true);
  const requestSequenceRef = useRef(0);

  const refresh = useCallback(async () => {
    const sequence = ++requestSequenceRef.current;
    try {
      const next = await getDriverLocation();
      if (!mountedRef.current || sequence !== requestSequenceRef.current) return;

      setState((prev) => {
        // Never let a slow HTTP resync (mount/reconnect) regress a newer socket fix.
        if (next.location && prev.location && !isNewerDriverLocation(next.location, prev.location)) {
          return { tracking: next.tracking, location: prev.location };
        }
        return next;
      });
      setError(false);
    } catch {
      if (!mountedRef.current || sequence !== requestSequenceRef.current) return;
      setError(true);
    }
  }, []);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  useEffect(() => {
    void refresh();

    const onLocation = (envelope: RealtimeEnvelope) => {
      if (isDuplicateEvent(envelope.eventId)) return;
      if (!isLocationPayload(envelope.payload)) return;
      const location = toSnapshot(envelope.payload);
      setState((prev) => {
        if (prev.location && !isNewerDriverLocation(location, prev.location)) {
          return prev;
        }
        return { tracking: true, location };
      });
    };

    const unsubLocation = subscribeRealtime('driver.location.updated', onLocation);
    const unsubConnect = subscribeRealtimeConnect(() => {
      void refresh();
    });

    return () => {
      unsubLocation();
      unsubConnect();
    };
  }, [refresh]);

  return { ...state, error, refresh };
}
