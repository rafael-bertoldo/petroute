import { useQuery } from '@tanstack/react-query';
import { useEffect, useRef, useState } from 'react';
import { AppState, type AppStateStatus } from 'react-native';

import { useSessionConfirmed } from '../auth/AuthProvider';
import { isTrackingActive } from '../lib/tracking';
import {
  isBackgroundLocationGranted,
  isBackgroundLocationSharingActive,
  resetLocationEmitGuard,
  startLocationSharing,
  stopLocationSharing,
  type LocationShareStatus,
  type LocationWatcher,
} from '../location/shareLocation';
import { recordsQueryOptions } from './recordsQuery';
import { subscribeRealtimeReconnect, subscribeRealtimeStatus } from '../realtime/realtimeClient';

let currentStatus: LocationShareStatus = 'idle';
const statusListeners = new Set<(status: LocationShareStatus) => void>();

function setShareStatus(next: LocationShareStatus) {
  currentStatus = next;
  for (const listener of statusListeners) listener(next);
}

export function getLocationShareStatus(): LocationShareStatus {
  return currentStatus;
}

export function subscribeLocationShareStatus(listener: (status: LocationShareStatus) => void) {
  statusListeners.add(listener);
  listener(currentStatus);
  return () => {
    statusListeners.delete(listener);
  };
}

export function useDriverLocationShare(): LocationShareStatus {
  const sessionConfirmed = useSessionConfirmed();
  const { data } = useQuery({
    ...recordsQueryOptions,
    enabled: sessionConfirmed,
  });
  const tracking = isTrackingActive(data);
  const [status, setStatus] = useState<LocationShareStatus>('idle');

  const updateStatus = (next: LocationShareStatus) => {
    setStatus(next);
    setShareStatus(next);
  };
  const [appActive, setAppActive] = useState(AppState.currentState === 'active');
  const [socketEpoch, setSocketEpoch] = useState(0);
  const watcherRef = useRef<LocationWatcher | null>(null);

  useEffect(() => {
    const sub = AppState.addEventListener('change', (next: AppStateStatus) => {
      setAppActive(next === 'active');
    });
    return () => sub.remove();
  }, []);

  useEffect(() => {
    const unsubStatus = subscribeRealtimeStatus((next) => {
      if (next === 'connected') setSocketEpoch((value) => value + 1);
    });
    const unsubReconnect = subscribeRealtimeReconnect(() => {
      setSocketEpoch((value) => value + 1);
    });
    return () => {
      unsubStatus();
      unsubReconnect();
    };
  }, []);

  useEffect(() => {
    if (!sessionConfirmed || !tracking) {
      // Tracking ended or session dropped: tear down emitters + allow a fresh first fix.
      watcherRef.current = null;
      void stopLocationSharing();
      if (!tracking) resetLocationEmitGuard();
      updateStatus('idle');
      return;
    }

    let cancelled = false;

    void (async () => {
      const backgroundGranted = await isBackgroundLocationGranted();
      const backgroundRunning = isBackgroundLocationSharingActive();

      // Foreground-only: pause while the app is not active (socket is also down).
      // Background mode keeps `startLocationUpdatesAsync` running across locks / Waze.
      if (!backgroundGranted && !backgroundRunning && !appActive) {
        watcherRef.current?.stop();
        watcherRef.current = null;
        if (!cancelled) updateStatus('idle');
        return;
      }

      // Already on the background emitter: do not restart on AppState flips.
      if (backgroundRunning && watcherRef.current?.mode === 'background') {
        if (!cancelled) updateStatus('sharing');
        return;
      }

      const started = await startLocationSharing(
        (next) => {
          if (!cancelled) updateStatus(next);
        },
        // Only prompt for "Permitir o tempo todo" while the UI is visible.
        { requestBackground: appActive },
      );

      if (cancelled) {
        started?.stop();
        return;
      }
      watcherRef.current = started;
    })();

    return () => {
      cancelled = true;
      // Do not stop background updates on every AppState/socketEpoch flip —
      // full teardown happens when tracking/session ends (branch above) or unmount.
      if (watcherRef.current?.mode === 'foreground') {
        watcherRef.current.stop();
        watcherRef.current = null;
      }
    };
  }, [sessionConfirmed, tracking, appActive, socketEpoch]);

  useEffect(() => {
    return () => {
      watcherRef.current = null;
      void stopLocationSharing();
    };
  }, []);

  return tracking ? status : 'idle';
}

export function useLocationShareStatus(): LocationShareStatus {
  const [status, setStatus] = useState<LocationShareStatus>(getLocationShareStatus);
  useEffect(() => subscribeLocationShareStatus(setStatus), []);
  return status;
}
