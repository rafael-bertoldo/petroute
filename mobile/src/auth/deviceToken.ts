/**
 * Secure storage for the driver device token.
 *
 * The plaintext token is returned by `POST /auth/driver/claim` exactly once and
 * must never be logged. It lives in Expo SecureStore (Keychain / Keystore) and
 * is mirrored in memory for the synchronous consumers (HTTP headers and the
 * Socket.IO handshake). `loadDeviceToken()` primes the cache during bootstrap.
 */

import * as SecureStore from 'expo-secure-store';

export const DEVICE_TOKEN_KEY = 'petroute.driver.deviceToken';

/** `undefined` means "not read yet"; `null` means "no bound device". */
let cachedToken: string | null | undefined;

export async function loadDeviceToken(): Promise<string | null> {
  try {
    const stored = await SecureStore.getItemAsync(DEVICE_TOKEN_KEY);
    cachedToken = stored && stored.trim() ? stored.trim() : null;
  } catch {
    // Unavailable SecureStore (e.g. unsupported platform) behaves like a
    // missing token; never surface or log the storage error here.
    cachedToken = cachedToken ?? null;
  }
  return cachedToken;
}

export async function getDeviceToken(): Promise<string | null> {
  if (cachedToken !== undefined) return cachedToken;
  return loadDeviceToken();
}

/** Synchronous cache read for the Socket.IO handshake. */
export function getCachedDeviceToken(): string | null {
  return cachedToken ?? null;
}

export async function saveDeviceToken(token: string): Promise<void> {
  const value = token.trim();
  if (!value) throw new Error('Device token cannot be empty.');
  await SecureStore.setItemAsync(DEVICE_TOKEN_KEY, value);
  cachedToken = value;
}

export async function clearDeviceToken(): Promise<void> {
  cachedToken = null;
  try {
    await SecureStore.deleteItemAsync(DEVICE_TOKEN_KEY);
  } catch {
    // The in-memory cache is already cleared; a failed delete must not block
    // the UI from returning to the binding screen.
  }
}

/**
 * Drops only the in-memory copy. The next `loadDeviceToken()` reads SecureStore
 * again, which is what a cold start does. SecureStore itself is left intact.
 */
export function discardDeviceTokenCache(): void {
  cachedToken = undefined;
}
