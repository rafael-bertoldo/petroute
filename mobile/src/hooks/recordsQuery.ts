/**
 * Query definition for the driver record list.
 *
 * Exported as an options object (not only a hook) so tests and future
 * screens can assert/inspect the polling configuration without mounting
 * components or running timers. `useRecords` is the thin hook wrapper.
 */

import { keepPreviousData, queryOptions } from '@tanstack/react-query';
import { getState } from '../api/records';

/**
 * There is a single list endpoint, so the cache is keyed globally as
 * `['records']`. The detail screen derives its record from this cache instead
 * of fetching per id (no `GET /records/:id` exists).
 */
export const recordsQueryKey = ['records'] as const;

export const recordsQueryOptions = queryOptions({
  queryKey: recordsQueryKey,
  queryFn: ({ signal }) => getState(signal),
  // Parity with the web driver screen until realtime lands (MOBILE.md §4).
  refetchInterval: 2000,
  refetchIntervalInBackground: false,
  retry: 2,
  // Keep the last successful list visible across refetches: polling must not
  // flash a loading state, and a failure after the first success stays silent.
  placeholderData: keepPreviousData,
});
