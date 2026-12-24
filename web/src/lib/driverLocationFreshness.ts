import type { DriverLocationSnapshot } from '../types';

/** Prefer GPS `timestamp`; fall back to server `updatedAt` for older payloads. */
export function locationTimeMs(
  location: Pick<DriverLocationSnapshot, 'timestamp' | 'updatedAt'> | null | undefined,
): number {
  if (!location) return 0;
  const raw = location.timestamp || location.updatedAt;
  const ms = Date.parse(raw);
  return Number.isFinite(ms) ? ms : 0;
}

/** True when `next` is strictly newer than `prev` (or `prev` is missing). */
export function isNewerDriverLocation(
  next: Pick<DriverLocationSnapshot, 'timestamp' | 'updatedAt'> | null | undefined,
  prev: Pick<DriverLocationSnapshot, 'timestamp' | 'updatedAt'> | null | undefined,
): boolean {
  if (!next) return false;
  if (!prev) return true;
  return locationTimeMs(next) > locationTimeMs(prev);
}
