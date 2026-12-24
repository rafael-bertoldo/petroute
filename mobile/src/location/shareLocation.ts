import * as Location from 'expo-location';

import { emitDriverLocation, type DriverLocationUpdatePayload } from '../realtime/realtimeClient';

export type LocationShareStatus =
  | 'idle'
  | 'sharing'
  | 'permission-denied'
  | 'unavailable'
  | 'error';

export type LocationWatcher = {
  stop: () => void;
};

const WATCH_OPTIONS: Location.LocationOptions = {
  accuracy: Location.Accuracy.Balanced,
  timeInterval: 5000,
  distanceInterval: 15,
};

/** Drop OS-cached fixes older than this (common right after resume from background). */
export const MAX_LOCATION_FIX_AGE_MS = 45_000;

let lastEmittedGpsMs = 0;

/** Clears the monotonic emit guard when tracking becomes inactive. */
export function resetLocationEmitGuard() {
  lastEmittedGpsMs = 0;
}

/**
 * Returns true when this GPS fix should be sent.
 * Rejects non-monotonic timestamps and fixes that are too old vs wall clock
 * (cached last-known positions after app resume / watcher restart).
 */
export function shouldEmitDriverLocation(
  timestampMs: number,
  nowMs: number = Date.now(),
): boolean {
  if (!Number.isFinite(timestampMs)) return false;
  if (nowMs - timestampMs > MAX_LOCATION_FIX_AGE_MS) return false;
  if (timestampMs <= lastEmittedGpsMs) return false;
  lastEmittedGpsMs = timestampMs;
  return true;
}

/**
 * Expo/iOS commonly reports heading/speed as `-1` when unknown. The backend
 * used to reject the whole fix for those sentinels, freezing the reception map
 * at the last accepted point (often the pickup address) during return-to-store.
 */
function optionalGpsMetric(
  value: number | null | undefined,
  max?: number,
): number | undefined {
  if (value == null || !Number.isFinite(value) || value < 0) return undefined;
  if (max != null && value > max) return undefined;
  return value;
}

/** Builds the socket payload; omits unknown optional metrics instead of sending sentinels. */
export function buildDriverLocationPayload(
  coords: Location.LocationObjectCoords,
  timestampMs: number,
): DriverLocationUpdatePayload {
  return {
    lat: coords.latitude,
    lng: coords.longitude,
    accuracy: optionalGpsMetric(coords.accuracy),
    heading: optionalGpsMetric(coords.heading, 360),
    speed: optionalGpsMetric(coords.speed),
    timestamp: new Date(timestampMs).toISOString(),
  };
}

export async function requestForegroundLocationPermission(): Promise<Location.PermissionStatus> {
  const current = await Location.getForegroundPermissionsAsync();
  if (current.status === Location.PermissionStatus.GRANTED) return current.status;
  const requested = await Location.requestForegroundPermissionsAsync();
  return requested.status;
}

export async function startLocationWatch(
  onStatus: (status: LocationShareStatus) => void,
): Promise<LocationWatcher | null> {
  try {
    const permission = await requestForegroundLocationPermission();
    if (permission !== Location.PermissionStatus.GRANTED) {
      onStatus('permission-denied');
      return null;
    }

    const servicesEnabled = await Location.hasServicesEnabledAsync();
    if (!servicesEnabled) {
      onStatus('unavailable');
      return null;
    }

    onStatus('sharing');
    const subscription = await Location.watchPositionAsync(WATCH_OPTIONS, (position) => {
      if (!shouldEmitDriverLocation(position.timestamp)) return;
      emitDriverLocation(buildDriverLocationPayload(position.coords, position.timestamp));
    });

    return {
      stop: () => {
        subscription.remove();
      },
    };
  } catch {
    onStatus('error');
    return null;
  }
}
