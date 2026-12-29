import { Linking } from 'react-native';

/**
 * Waze deep link (card A8).
 *
 * There are no coordinates in the record model, so both URLs are address-only.
 * The web URL keeps parity with `web/src/waze.ts`; the app scheme asks Waze to
 * start navigation directly. Nothing here needs GPS/location permission: the
 * Waze app owns geocoding and routing.
 */

/** Shown inline under the address when neither Waze URL can be opened. */
export const WAZE_ERROR_MESSAGE = 'Não foi possível abrir o Waze.';

export type WazeOpenRoute = 'deep-link' | 'web';

export type OpenWazeResult =
  | { ok: true; route: WazeOpenRoute; url: string }
  | { ok: false; error: typeof WAZE_ERROR_MESSAGE };

/**
 * Opener injected in tests; mirrors `Linking.openURL`.
 */
export type WazeUrlOpener = (url: string) => Promise<unknown>;

export type WazeCoords = { latitude: number; longitude: number };

function hasCoords(coords?: WazeCoords | null): coords is WazeCoords {
  return (
    coords != null &&
    Number.isFinite(coords.latitude) &&
    Number.isFinite(coords.longitude)
  );
}

/** Same URL built by the web driver screen. */
export function buildWazeWebUrl(address: string, coords?: WazeCoords | null): string {
  if (hasCoords(coords)) {
    return `https://waze.com/ul?ll=${coords.latitude},${coords.longitude}&navigate=yes`;
  }
  return `https://waze.com/ul?q=${encodeURIComponent(address.trim())}`;
}

/** Direct Waze app scheme; `navigate=yes` starts the route immediately. */
export function buildWazeDeepLink(address: string, coords?: WazeCoords | null): string {
  if (hasCoords(coords)) {
    return `waze://?ll=${coords.latitude},${coords.longitude}&navigate=yes`;
  }
  return `waze://?q=${encodeURIComponent(address.trim())}&navigate=yes`;
}

/**
 * Tries the Waze app scheme first, then the web URL.
 *
 * `Linking.canOpenURL` is intentionally not used: on Android 11+ package
 * visibility means it returns `false` unless the app declares a `queries`
 * entry for the `waze` scheme, so it would block a link that actually works.
 * Trying `openURL` and catching the rejection is the supported RN/Expo
 * approach.
 */
export async function openWaze(
  address: string,
  openUrl: WazeUrlOpener = (url) => Linking.openURL(url),
  coords?: WazeCoords | null,
): Promise<OpenWazeResult> {
  if (!hasCoords(coords) && !address.trim()) {
    return { ok: false, error: WAZE_ERROR_MESSAGE };
  }

  const deepLink = buildWazeDeepLink(address, coords);
  try {
    await openUrl(deepLink);
    return { ok: true, route: 'deep-link', url: deepLink };
  } catch {
    // Waze is probably not installed (or the scheme is blocked): fall back to
    // the web URL, which opens the app when present and the browser otherwise.
  }

  const webUrl = buildWazeWebUrl(address, coords);
  try {
    await openUrl(webUrl);
    return { ok: true, route: 'web', url: webUrl };
  } catch {
    return { ok: false, error: WAZE_ERROR_MESSAGE };
  }
}
