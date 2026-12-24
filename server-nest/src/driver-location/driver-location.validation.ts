import type { DriverLocationUpdateInput } from './driver-location.types';

const MIN_LAT = -90;
const MAX_LAT = 90;
const MIN_LNG = -180;
const MAX_LNG = 180;

function isFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

function optionalFinite(value: unknown): number | null | undefined {
  if (value === undefined || value === null) return null;
  if (!isFiniteNumber(value)) return undefined;
  return value;
}

export function validateDriverLocationUpdate(payload: unknown): DriverLocationUpdateInput | null {
  if (typeof payload !== 'object' || payload === null || Array.isArray(payload)) return null;
  const value = payload as Record<string, unknown>;

  if (!isFiniteNumber(value.lat) || value.lat < MIN_LAT || value.lat > MAX_LAT) return null;
  if (!isFiniteNumber(value.lng) || value.lng < MIN_LNG || value.lng > MAX_LNG) return null;

  const accuracy = optionalFinite(value.accuracy ?? value.accuracyM);
  const heading = optionalFinite(value.heading);
  const speed = optionalFinite(value.speed ?? value.speedMps);
  if (accuracy === undefined || heading === undefined || speed === undefined) return null;
  if (accuracy !== null && accuracy < 0) return null;
  if (heading !== null && (heading < 0 || heading > 360)) return null;
  if (speed !== null && speed < 0) return null;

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
