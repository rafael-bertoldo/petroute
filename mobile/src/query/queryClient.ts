/**
 * Single TanStack Query client for the driver app.
 *
 * Defaults are deliberately conservative:
 * - `retry: 2` — transient failures are retried twice before surfacing;
 * - `refetchOnReconnect: true` — recover automatically when connectivity
 *   returns;
 * - `refetchOnWindowFocus: false` — the app is one screen per tab and we do
 *   not want focus-driven refetches competing with the polling interval;
 * - `staleTime: 1000` — data is fresh for a second, below the 5-minute fallback poll.
 *
 * Background refetch is controlled **per query** (`refetchInterval`,
 * `refetchIntervalInBackground`) instead of globally: only the driver list
 * opts into polling, and it must stop when the app is not active. Future
 * realtime queries can tune this without touching global defaults.
 */

import { QueryClient } from '@tanstack/react-query';

export const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      retry: 2,
      refetchOnReconnect: true,
      refetchOnWindowFocus: false,
      staleTime: 1000,
    },
  },
});

export default queryClient;
