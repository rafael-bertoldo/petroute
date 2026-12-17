import * as Location from 'expo-location';
import { AppState } from 'react-native';

import { buildDriverLocationPayload, shouldEmitDriverLocation } from '../realtime/driverLocation';
import { emitDriverLocationUpdate, getRealtimeStatus } from '../realtime/realtimeClient';

export type DriverLocationSharingStatus =
  | 'idle'
  | 'requesting_permission'
  | 'sharing'
  | 'permission_denied'
  | 'unavailable'
  | 'waiting_connection'
  | 'error';

type StatusHandler = (status: DriverLocationSharingStatus) => void;

export const DRIVER_LOCATION_MIN_INTERVAL_MS = 5_000;
export const DRIVER_LOCATION_DISTANCE_METERS = 25;
export const DRIVER_LOCATION_TIME_MS = 10_000;

let status: DriverLocationSharingStatus = 'idle';
let watcher: Location.LocationSubscription | null = null;
let starting = false;
let startGeneration = 0;
let lastPayload: ReturnType<typeof buildDriverLocationPayload> = null;
let lastEmittedAt: number | null = null;
const statusHandlers = new Set<StatusHandler>();

function setStatus(next: DriverLocationSharingStatus) {
  if (status === next) return;
  status = next;
  for (const handler of statusHandlers) handler(next);
}

export function getDriverLocationSharingStatus() {
  return status;
}

export function subscribeDriverLocationSharingStatus(handler: StatusHandler) {
  statusHandlers.add(handler);
  handler(status);
  return () => {
    statusHandlers.delete(handler);
  };
}

function canShareNow() {
  return AppState.currentState === 'active';
}

function publishLocation(location: Location.LocationObject) {
  const payload = buildDriverLocationPayload(location.coords, location.timestamp);
  if (!payload) return;

  lastPayload = payload;
  if (getRealtimeStatus() !== 'connected') {
    setStatus('waiting_connection');
    return;
  }

  const now = Date.now();
  if (!shouldEmitDriverLocation(lastEmittedAt, now, DRIVER_LOCATION_MIN_INTERVAL_MS)) {
    setStatus('sharing');
    return;
  }

  const sent = emitDriverLocationUpdate(payload);
  if (sent) {
    lastEmittedAt = now;
    setStatus('sharing');
  } else {
    setStatus('waiting_connection');
  }
}

export function flushDriverLocationUpdate() {
  if (!canShareNow() || !lastPayload) return false;
  if (getRealtimeStatus() !== 'connected') {
    if (status === 'sharing') setStatus('waiting_connection');
    return false;
  }
  const now = Date.now();
  if (!shouldEmitDriverLocation(lastEmittedAt, now, DRIVER_LOCATION_MIN_INTERVAL_MS)) {
    return false;
  }
  const sent = emitDriverLocationUpdate(lastPayload);
  if (sent) {
    lastEmittedAt = now;
    setStatus('sharing');
  }
  return sent;
}

async function stopWatcher() {
  const current = watcher;
  watcher = null;
  if (!current) return;
  try {
    current.remove();
  } catch (err) {
    console.warn('[location] falha ao remover watcher', (err as Error)?.message ?? err);
  }
}

export async function stopDriverLocationSharing(): Promise<void> {
  startGeneration += 1;
  starting = false;
  await stopWatcher();
  setStatus('idle');
}

export async function startDriverLocationSharing(): Promise<void> {
  if (status !== 'idle' && status !== 'permission_denied' && status !== 'unavailable') return;
  if (starting || watcher) return;

  const generation = ++startGeneration;
  starting = true;
  setStatus('requesting_permission');

  try {
    const servicesEnabled = await Location.hasServicesEnabledAsync();
    if (generation !== startGeneration) return;
    if (!servicesEnabled) {
      setStatus('unavailable');
      return;
    }

    const existing = await Location.getForegroundPermissionsAsync();
    if (generation !== startGeneration) return;

    let permission = existing;
    if (existing.status !== 'granted') {
      if (!existing.canAskAgain && existing.status === 'denied') {
        setStatus('permission_denied');
        return;
      }
      permission = await Location.requestForegroundPermissionsAsync();
      if (generation !== startGeneration) return;
    }

    if (permission.status !== 'granted') {
      setStatus('permission_denied');
      return;
    }

    // Best-effort immediate position so UI/server gets a point without waiting.
    try {
      const current = await Location.getCurrentPositionAsync({
        accuracy: Location.Accuracy.Balanced,
        mayShowUserSettingsDialog: false,
      });
      if (generation === startGeneration) {
        publishLocation(current);
      }
    } catch (err) {
      console.warn('[location] posição inicial indisponível', (err as Error)?.message ?? err);
    }

    if (generation !== startGeneration) return;

    watcher = await Location.watchPositionAsync(
      {
        accuracy: Location.Accuracy.Balanced,
        timeInterval: DRIVER_LOCATION_TIME_MS,
        distanceInterval: DRIVER_LOCATION_DISTANCE_METERS,
      },
      (location) => {
        if (generation !== startGeneration) return;
        publishLocation(location);
      },
    );

    if (generation !== startGeneration) {
      await stopWatcher();
      return;
    }

    setStatus('sharing');
  } catch (err) {
    console.warn('[location] falha ao iniciar compartilhamento', (err as Error)?.message ?? err);
    if (generation === startGeneration) {
      setStatus('error');
    }
  } finally {
    if (generation === startGeneration) {
      starting = false;
    }
  }
}

/** Test helper. */
export function resetDriverLocationSharingForTests() {
  startGeneration += 1;
  starting = false;
  const current = watcher;
  watcher = null;
  if (current) {
    try {
      current.remove();
    } catch {
      // ignore
    }
  }
  lastPayload = null;
  lastEmittedAt = null;
  setStatus('idle');
  statusHandlers.clear();
}
