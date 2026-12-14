/**
 * Mounts the app lifecycle wiring exactly once (card A9).
 *
 * Rendered by `app/_layout.tsx` inside `QueryClientProvider`, so the query
 * client is available for the foreground refetch listener. Keeping this in a
 * hook (instead of module side effects) makes the subscriptions testable and
 * lets React Native Fast Refresh tear them down without leaking listeners.
 *
 * It wires:
 * - TanStack Query `onlineManager` <- NetInfo connectivity;
 * - TanStack Query `focusManager` <- React Native `AppState`;
 * - a single records refetch when the app returns to the foreground.
 */

import { useQueryClient } from '@tanstack/react-query';
import { useEffect } from 'react';

import { setupFocusManager, setupForegroundRefetch } from '../query/focusManager';
import { setupOnlineManager } from '../query/onlineManager';

export function useAppLifecycle(): void {
  const queryClient = useQueryClient();

  useEffect(() => {
    const unsubscribeOnline = setupOnlineManager();
    const unsubscribeFocus = setupFocusManager();
    const unsubscribeRefetch = setupForegroundRefetch(queryClient);

    return () => {
      unsubscribeRefetch();
      unsubscribeFocus();
      unsubscribeOnline();
    };
  }, [queryClient]);
}
