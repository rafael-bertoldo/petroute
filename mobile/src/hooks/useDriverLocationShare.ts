import { useQuery } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { AppState, type AppStateStatus } from 'react-native';

import { useSessionConfirmed } from '../auth/AuthProvider';
import { isTrackingActive } from '../lib/tracking';
import {
  resetLocationEmitGuard,
  startLocationWatch,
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
    if (!sessionConfirmed || !tracking || !appActive) {
      // Tracking ended: allow the next session to emit a fresh first fix.
      // Keep the guard across socketEpoch/appActive restarts so a cached OS
      // position cannot jump the map backward after reconnect.
      if (!tracking) resetLocationEmitGuard();
      updateStatus('idle');
      return;
    }

    let cancelled = false;
    let watcher: LocationWatcher | null = null;

    void startLocationWatch((next) => {
      if (!cancelled) updateStatus(next);
    }).then((started) => {
      if (cancelled) {
        started?.stop();
        return;
      }
      watcher = started;
    });

    return () => {
      cancelled = true;
      watcher?.stop();
    };
  }, [sessionConfirmed, tracking, appActive, socketEpoch]);

  return tracking ? status : 'idle';
}

export function useLocationShareStatus(): LocationShareStatus {
  const [status, setStatus] = useState<LocationShareStatus>(getLocationShareStatus);
  useEffect(() => subscribeLocationShareStatus(setStatus), []);
  return status;
}
