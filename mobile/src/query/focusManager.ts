/**
 * AppState wiring for TanStack Query (card A9).
 *
 * Two separate concerns live here:
 *
 * 1. `setupFocusManager` mirrors React Native `AppState` into TanStack Query's
 *    `focusManager` (`active` => focused) so query status and devtools reflect
 *    the real foreground state.
 * 2. `setupForegroundRefetch` explicitly refreshes the records query when the
 *    app returns to the foreground. The project keeps
 *    `refetchOnWindowFocus: false` globally (MOBILE.md §13), so the focus flag
 *    alone would not refetch; this listener is the single foreground refresh.
 *    It fires only on a background/inactive -> active transition and reuses
 *    the existing query options, so it never starts a second polling loop.
 *
 * Both functions accept injected dependencies for unit testing.
 */

import { focusManager, type QueryClient } from '@tanstack/react-query';
import { AppState, type AppStateStatus } from 'react-native';

import { recordsQueryKey } from '../hooks/recordsQuery';

export type AppStateLike = {
  currentState: string | null | undefined;
  addEventListener: (
    type: 'change',
    listener: (status: AppStateStatus) => void,
  ) => { remove: () => void };
};

export type FocusManagerLike = {
  setFocused: (focused: boolean) => void;
};

/** Mirrors `AppState` into TanStack Query's focus manager. */
export function setupFocusManager(
  appState: AppStateLike = AppState,
  manager: FocusManagerLike = focusManager,
): () => void {
  manager.setFocused(appState.currentState === 'active');

  const subscription = appState.addEventListener('change', (status) => {
    manager.setFocused(status === 'active');
  });

  return () => subscription.remove();
}

/**
 * Refetches the active records query when the app returns to the foreground.
 *
 * `invalidateQueries` marks the cache stale and, with `refetchType: 'active'`,
 * only refetches queries that are currently mounted (the daily list/detail).
 * Inactive queries simply stay stale and refetch on their next mount.
 */
export function setupForegroundRefetch(
  queryClient: Pick<QueryClient, 'invalidateQueries'>,
  appState: AppStateLike = AppState,
): () => void {
  let previousStatus = appState.currentState;

  const subscription = appState.addEventListener('change', (status) => {
    const returningToForeground =
      status === 'active' && previousStatus !== 'active';
    previousStatus = status;

    if (returningToForeground) {
      void queryClient.invalidateQueries({
        queryKey: recordsQueryKey,
        refetchType: 'active',
      });
    }
  });

  return () => subscription.remove();
}
