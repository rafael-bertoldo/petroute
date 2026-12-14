/**
 * Binds TanStack Query's `onlineManager` to device connectivity (card A9).
 *
 * Why NetInfo: React Native has no `window` online/offline events, so
 * TanStack Query cannot recover paused/failed refetches on its own. The
 * `@react-native-community/netinfo` listener is the supported Expo-compatible
 * source of `isConnected` / `isInternetReachable`.
 *
 * The app is considered online when the device has a connection and
 * reachability did not explicitly fail:
 *
 *   isConnected === true && isInternetReachable !== false
 *
 * `isInternetReachable` can legitimately be `null` (unknown, for example right
 * after boot), so only an explicit `false` means offline.
 *
 * `setupOnlineManager` is called once from the root layout through
 * `useAppLifecycle`. The injected arguments exist so the wiring can be unit
 * tested without native modules.
 */

import NetInfo, { type NetInfoState } from '@react-native-community/netinfo';
import { onlineManager } from '@tanstack/react-query';

export type ConnectivityState = Pick<
  NetInfoState,
  'isConnected' | 'isInternetReachable'
>;

export type NetInfoLike = {
  addEventListener: (
    listener: (state: ConnectivityState) => void,
  ) => () => void;
};

export type OnlineManagerLike = {
  setOnline: (online: boolean) => void;
};

/** Pure connectivity rule, exported for tests and the offline banner hook. */
export function isOnline(state: ConnectivityState): boolean {
  return state.isConnected === true && state.isInternetReachable !== false;
}

/**
 * Subscribes TanStack Query's `onlineManager` to NetInfo.
 *
 * NetInfo invokes the listener soon after subscription with the current
 * state, so the manager is corrected on startup without an extra `fetch`.
 * Returns the unsubscribe function so the caller can tear the listener down.
 */
export function setupOnlineManager(
  netInfo: NetInfoLike = NetInfo,
  manager: OnlineManagerLike = onlineManager,
): () => void {
  return netInfo.addEventListener((state) => {
    manager.setOnline(isOnline(state));
  });
}
