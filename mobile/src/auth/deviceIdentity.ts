/**
 * Stable per-install device identifier.
 *
 * The same value is sent on `POST /auth/driver/claim` and on
 * `POST /push/register`, so the driver device and its push registration can be
 * correlated by the API. A generated UUID is persisted in SecureStore; a
 * cached copy avoids a native round-trip on every claim/registration.
 */

import * as SecureStore from 'expo-secure-store';

export const DEVICE_ID_KEY = 'petroute.driver.deviceId';

let cachedDeviceId: string | null = null;

function createUuid(): string {
  const webCrypto = globalThis.crypto as Crypto | undefined;
  if (typeof webCrypto?.randomUUID === 'function') {
    return webCrypto.randomUUID();
  }

  const bytes = new Uint8Array(16);
  if (typeof webCrypto?.getRandomValues === 'function') {
    webCrypto.getRandomValues(bytes);
  } else {
    // Not a secret: this is a stable identifier, not an authentication token.
    for (let index = 0; index < bytes.length; index += 1) {
      bytes[index] = Math.floor(Math.random() * 256);
    }
  }
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;

  const hex = Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

export async function getStableDeviceId(): Promise<string> {
  if (cachedDeviceId) return cachedDeviceId;

  try {
    const stored = await SecureStore.getItemAsync(DEVICE_ID_KEY);
    if (stored && stored.trim()) {
      cachedDeviceId = stored.trim();
      return cachedDeviceId;
    }
  } catch {
    // Fall through to generating and caching an identifier for this session.
  }

  cachedDeviceId = createUuid();
  try {
    await SecureStore.setItemAsync(DEVICE_ID_KEY, cachedDeviceId);
  } catch {
    // Keep the in-memory value; a later call can try persisting again is not
    // needed here because the identifier is already cached.
  }
  return cachedDeviceId;
}

/** Synchronous cache read (usable by already-registered push clients). */
export function getCachedDeviceId(): string | null {
  return cachedDeviceId;
}
