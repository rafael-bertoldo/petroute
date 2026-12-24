/**
 * Minimal session state for background location delivery.
 *
 * Background tasks may wake a fresh JS context without React mounted, so the
 * active flag, API base URL and last emitted GPS timestamp live in SecureStore.
 * The device bearer token stays in its own SecureStore key (`deviceToken.ts`).
 */

import * as SecureStore from 'expo-secure-store';

import { API_BASE_URL } from '../config/env';

export const LOCATION_SESSION_KEY = 'petroute.driver.locationSession';

export type LocationSession = {
  active: boolean;
  apiBaseUrl: string;
  lastEmittedGpsMs: number;
};

const EMPTY_SESSION: LocationSession = {
  active: false,
  apiBaseUrl: API_BASE_URL,
  lastEmittedGpsMs: 0,
};

function parseSession(raw: string | null): LocationSession {
  if (!raw) return { ...EMPTY_SESSION };
  try {
    const value = JSON.parse(raw) as Partial<LocationSession>;
    return {
      active: Boolean(value.active),
      apiBaseUrl:
        typeof value.apiBaseUrl === 'string' && value.apiBaseUrl.trim()
          ? value.apiBaseUrl.trim()
          : API_BASE_URL,
      lastEmittedGpsMs:
        typeof value.lastEmittedGpsMs === 'number' && Number.isFinite(value.lastEmittedGpsMs)
          ? value.lastEmittedGpsMs
          : 0,
    };
  } catch {
    return { ...EMPTY_SESSION };
  }
}

export async function loadLocationSession(): Promise<LocationSession> {
  try {
    const raw = await SecureStore.getItemAsync(LOCATION_SESSION_KEY);
    return parseSession(raw);
  } catch {
    return { ...EMPTY_SESSION };
  }
}

export async function saveLocationSession(next: LocationSession): Promise<void> {
  try {
    await SecureStore.setItemAsync(LOCATION_SESSION_KEY, JSON.stringify(next));
  } catch {
    // Background delivery must not crash if SecureStore is briefly unavailable.
  }
}

export async function markLocationSharingActive(): Promise<LocationSession> {
  const current = await loadLocationSession();
  const next: LocationSession = {
    ...current,
    active: true,
    apiBaseUrl: API_BASE_URL,
  };
  await saveLocationSession(next);
  return next;
}

export async function markLocationSharingInactive(): Promise<void> {
  const current = await loadLocationSession();
  await saveLocationSession({
    ...current,
    active: false,
    lastEmittedGpsMs: 0,
  });
}

export async function persistLastEmittedGpsMs(timestampMs: number): Promise<void> {
  if (!Number.isFinite(timestampMs) || timestampMs <= 0) return;
  const current = await loadLocationSession();
  if (timestampMs <= current.lastEmittedGpsMs) return;
  await saveLocationSession({
    ...current,
    lastEmittedGpsMs: timestampMs,
  });
}
