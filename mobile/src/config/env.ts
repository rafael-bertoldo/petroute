import { Platform } from 'react-native';

const LOCALHOST_API_BASE_URL = 'http://localhost:3002/api';
const ANDROID_EMULATOR_API_BASE_URL = 'http://10.0.2.2:3002/api';

/**
 * Normalizes an API base URL the same way the web client does:
 * trims surrounding whitespace, strips trailing slashes and appends `/api`
 * when it is missing.
 */
export function normalizeApiBase(value: string): string {
  const trimmed = value.trim().replace(/\/+$/, '');
  return trimmed.endsWith('/api') ? trimmed : `${trimmed}/api`;
}

/**
 * Resolves the API base URL from `EXPO_PUBLIC_API_URL`, falling back to the
 * platform default when the variable is missing or empty.
 *
 * Android emulators reach the host machine through `10.0.2.2`; every other
 * target (iOS simulator, web) can use `localhost`.
 */
export function resolveApiBaseUrl(
  raw: string | undefined = process.env.EXPO_PUBLIC_API_URL,
  platform: string = Platform.OS,
): string {
  const value = raw?.trim();
  if (value) {
    return normalizeApiBase(value);
  }

  return platform === 'android' ? ANDROID_EMULATOR_API_BASE_URL : LOCALHOST_API_BASE_URL;
}

// Expo inlines static `process.env.EXPO_PUBLIC_*` references at build time.
export const API_BASE_URL = resolveApiBaseUrl(process.env.EXPO_PUBLIC_API_URL);
