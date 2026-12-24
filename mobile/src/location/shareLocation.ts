import * as Location from 'expo-location';

import { emitDriverLocation } from '../realtime/realtimeClient';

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
      emitDriverLocation({
        lat: position.coords.latitude,
        lng: position.coords.longitude,
        accuracy: position.coords.accuracy ?? undefined,
        heading: position.coords.heading ?? undefined,
        speed: position.coords.speed ?? undefined,
        timestamp: new Date(position.timestamp).toISOString(),
      });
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
