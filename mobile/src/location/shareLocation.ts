import * as Location from 'expo-location';

import { postDriverLocationSafe } from '../api/driverLocation';
import { emitDriverLocation, type DriverLocationUpdatePayload } from '../realtime/realtimeClient';
import {
  loadLocationSession,
  markLocationSharingActive,
  markLocationSharingInactive,
  persistLastEmittedGpsMs,
} from './locationSession';
import { BACKGROUND_LOCATION_TASK } from './taskName';

export type LocationShareStatus =
  | 'idle'
  | 'sharing'
  | 'permission-denied'
  | 'unavailable'
  | 'error';

export type LocationShareMode = 'background' | 'foreground';

export type LocationWatcher = {
  mode: LocationShareMode;
  stop: () => void;
};

const WATCH_OPTIONS: Location.LocationOptions = {
  accuracy: Location.Accuracy.Balanced,
  timeInterval: 5000,
  distanceInterval: 15,
};

const BACKGROUND_UPDATE_OPTIONS: Location.LocationTaskOptions = {
  accuracy: Location.Accuracy.Balanced,
  timeInterval: 5000,
  distanceInterval: 15,
  deferredUpdatesInterval: 5000,
  showsBackgroundLocationIndicator: true,
  foregroundService: {
    notificationTitle: 'PetRoute',
    notificationBody:
      'Compartilhando a rota enquanto você entrega ou retorna à loja.',
    notificationColor: '#0F766E',
  },
};

/** Drop OS-cached fixes older than this (common right after resume from background). */
export const MAX_LOCATION_FIX_AGE_MS = 45_000;

let lastEmittedGpsMs = 0;
let foregroundSubscription: Location.LocationSubscription | null = null;
let backgroundUpdatesStarted = false;

/** Clears the monotonic emit guard when tracking becomes inactive. */
export function resetLocationEmitGuard() {
  lastEmittedGpsMs = 0;
}

/** Hydrates the in-memory guard from SecureStore (cold background wakes). */
export async function hydrateLocationEmitGuard(): Promise<void> {
  const session = await loadLocationSession();
  if (session.lastEmittedGpsMs > lastEmittedGpsMs) {
    lastEmittedGpsMs = session.lastEmittedGpsMs;
  }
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
  void persistLastEmittedGpsMs(timestampMs);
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

/** Builds the socket/HTTP payload; omits unknown optional metrics instead of sending sentinels. */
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

async function deliverDriverLocation(payload: DriverLocationUpdatePayload): Promise<void> {
  if (emitDriverLocation(payload)) return;
  await postDriverLocationSafe(payload);
}

export async function requestForegroundLocationPermission(): Promise<Location.PermissionStatus> {
  const current = await Location.getForegroundPermissionsAsync();
  if (current.status === Location.PermissionStatus.GRANTED) return current.status;
  const requested = await Location.requestForegroundPermissionsAsync();
  return requested.status;
}

/**
 * Requests "always" / background location after foreground is already granted.
 * Returns the resulting status without throwing when the driver denies it.
 */
export async function requestBackgroundLocationPermission(): Promise<Location.PermissionStatus> {
  const current = await Location.getBackgroundPermissionsAsync();
  if (current.status === Location.PermissionStatus.GRANTED) return current.status;
  const requested = await Location.requestBackgroundPermissionsAsync();
  return requested.status;
}

export async function isBackgroundLocationGranted(): Promise<boolean> {
  try {
    const current = await Location.getBackgroundPermissionsAsync();
    return current.status === Location.PermissionStatus.GRANTED;
  } catch {
    return false;
  }
}

function stopForegroundWatch() {
  foregroundSubscription?.remove();
  foregroundSubscription = null;
}

async function stopBackgroundUpdates(): Promise<void> {
  try {
    const started = await Location.hasStartedLocationUpdatesAsync(BACKGROUND_LOCATION_TASK);
    if (started) {
      await Location.stopLocationUpdatesAsync(BACKGROUND_LOCATION_TASK);
    }
  } catch {
    // Already stopped or native module unavailable in tests / web.
  }
  backgroundUpdatesStarted = false;
}

/**
 * Stops background + foreground emitters and clears the persisted sharing flag.
 * Safe to call repeatedly (logout, trip end, effect cleanup).
 */
export async function stopLocationSharing(): Promise<void> {
  stopForegroundWatch();
  await stopBackgroundUpdates();
  await markLocationSharingInactive();
}

async function startBackgroundUpdates(): Promise<boolean> {
  try {
    const already = await Location.hasStartedLocationUpdatesAsync(BACKGROUND_LOCATION_TASK);
    if (!already) {
      await Location.startLocationUpdatesAsync(BACKGROUND_LOCATION_TASK, BACKGROUND_UPDATE_OPTIONS);
    }
    backgroundUpdatesStarted = true;
    await markLocationSharingActive();
    return true;
  } catch {
    backgroundUpdatesStarted = false;
    return false;
  }
}

async function startForegroundWatch(
  onStatus: (status: LocationShareStatus) => void,
): Promise<LocationWatcher | null> {
  stopForegroundWatch();
  await markLocationSharingActive();
  onStatus('sharing');

  const subscription = await Location.watchPositionAsync(WATCH_OPTIONS, (position) => {
    if (!shouldEmitDriverLocation(position.timestamp)) return;
    void deliverDriverLocation(buildDriverLocationPayload(position.coords, position.timestamp));
  });
  foregroundSubscription = subscription;

  return {
    mode: 'foreground',
    stop: () => {
      stopForegroundWatch();
      void markLocationSharingInactive();
    },
  };
}

/**
 * Starts driver location sharing.
 *
 * Flow: foreground permission → optional background permission → either
 * `startLocationUpdatesAsync` (covers FG+BG) or `watchPositionAsync` (FG only).
 * Denying "Permitir o tempo todo" degrades to foreground-only without failing.
 */
export async function startLocationSharing(
  onStatus: (status: LocationShareStatus) => void,
  options: { requestBackground?: boolean } = {},
): Promise<LocationWatcher | null> {
  const { requestBackground = true } = options;

  try {
    const foreground = await requestForegroundLocationPermission();
    if (foreground !== Location.PermissionStatus.GRANTED) {
      onStatus('permission-denied');
      return null;
    }

    const servicesEnabled = await Location.hasServicesEnabledAsync();
    if (!servicesEnabled) {
      onStatus('unavailable');
      return null;
    }

    await hydrateLocationEmitGuard();

    let backgroundGranted = await isBackgroundLocationGranted();
    if (!backgroundGranted && requestBackground) {
      const background = await requestBackgroundLocationPermission();
      backgroundGranted = background === Location.PermissionStatus.GRANTED;
    }

    if (backgroundGranted) {
      // Prefer a single background emitter (works while locked / in Waze too).
      stopForegroundWatch();
      const started = await startBackgroundUpdates();
      if (started) {
        onStatus('sharing');
        return {
          mode: 'background',
          stop: () => {
            void stopLocationSharing();
          },
        };
      }
      // Native start failed: fall through to foreground watch.
    }

    return startForegroundWatch(onStatus);
  } catch {
    onStatus('error');
    return null;
  }
}

/** @deprecated Prefer `startLocationSharing` — kept for older call sites/tests. */
export async function startLocationWatch(
  onStatus: (status: LocationShareStatus) => void,
): Promise<LocationWatcher | null> {
  return startLocationSharing(onStatus, { requestBackground: true });
}

export function isBackgroundLocationSharingActive(): boolean {
  return backgroundUpdatesStarted;
}
