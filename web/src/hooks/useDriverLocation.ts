import { useCallback, useEffect, useState } from 'react';
import { getDriverLocation } from '../api';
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

export function useDriverLocation() {
  const [state, setState] = useState<DriverLocationState>({ tracking: false, location: null });
  const [error, setError] = useState(false);

  const refresh = useCallback(async () => {
    try {
      const next = await getDriverLocation();
      setState(next);
      setError(false);
    } catch {
      setError(true);
    }
  }, []);

  useEffect(() => {
    void refresh();

    const onLocation = (envelope: RealtimeEnvelope) => {
      if (isDuplicateEvent(envelope.eventId)) return;
      if (!isLocationPayload(envelope.payload)) return;
      const payload = envelope.payload;
      setState({
        tracking: true,
        location: {
          driverId: payload.driverId || 'single-driver',
          lat: payload.lat,
          lng: payload.lng,
          accuracyM: payload.accuracyM ?? null,
          heading: payload.heading ?? null,
          speedMps: payload.speedMps ?? null,
          timestamp: payload.timestamp || payload.updatedAt,
          updatedAt: payload.updatedAt,
        },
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
