import type { DriverLocationUpdateInput } from './driver-location.types';

const MIN_LAT = -90;
const MAX_LAT = 90;
const MIN_LNG = -180;
const MAX_LNG = 180;

function isFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

/**
 * Optional GPS metrics from mobile SDKs often use sentinels such as `-1`
 * (Expo/iOS heading & speed when unknown). Those must not invalidate an
 * otherwise good lat/lng fix — coerce out-of-range or non-finite values to null.
 */
function optionalMetric(value: unknown, isValid: (n: number) => boolean): number | null {
  if (value === undefined || value === null) return null;
  if (!isFiniteNumber(value) || !isValid(value)) return null;
  return value;
}

export function validateDriverLocationUpdate(payload: unknown): DriverLocationUpdateInput | null {
  if (typeof payload !== 'object' || payload === null || Array.isArray(payload)) return null;
  const value = payload as Record<string, unknown>;

  if (!isFiniteNumber(value.lat) || value.lat < MIN_LAT || value.lat > MAX_LAT) return null;
  if (!isFiniteNumber(value.lng) || value.lng < MIN_LNG || value.lng > MAX_LNG) return null;

  const accuracy = optionalMetric(value.accuracy ?? value.accuracyM, (n) => n >= 0);
  const heading = optionalMetric(value.heading, (n) => n >= 0 && n <= 360);
  const speed = optionalMetric(value.speed ?? value.speedMps, (n) => n >= 0);

  const timestamp = typeof value.timestamp === 'string' ? value.timestamp : '';
  if (!timestamp || Number.isNaN(Date.parse(timestamp))) return null;

  return {
    lat: value.lat,
    lng: value.lng,
    accuracyM: accuracy,
    heading,
    speedMps: speed,
    timestamp,
  };
}
