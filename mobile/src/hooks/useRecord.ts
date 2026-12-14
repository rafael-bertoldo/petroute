/**
 * Derives one record from the cached list.
 *
 * The API has **no** `GET /api/records/:id` endpoint (CONTRATO.md), so this
 * hook never fetches per record: it reuses `useRecords()` and looks the id up
 * in the cached `items`. That keeps the detail screen on the same poll and
 * avoids a request the backend cannot answer.
 *
 * Read-only: mutations belong to card A7.
 */

import { useRecords } from './useRecords';
import type { AppState, PetRecord } from '../api/types';

export type RecordLookupStatus = 'loading' | 'error' | 'not-found' | 'found';

export type RecordLookup = {
  status: RecordLookupStatus;
  record: PetRecord | undefined;
  error: Error | null;
};

/** Pure lookup, exported for tests and reusable outside React. */
export function selectRecord(
  state: AppState | undefined,
  id: string,
): PetRecord | undefined {
  return state?.items.find((item) => item.id === id);
}

export function useRecord(id: string): RecordLookup {
  const query = useRecords();

  // Cached data wins over the query status: on a failed background refetch
  // TanStack Query keeps `data` but sets `isError`. That failure must stay
  // silent (MOBILE.md §4) and the detail screen keeps the last known record.
  const record = selectRecord(query.data, id);
  if (record) {
    return { status: 'found', record, error: null };
  }

  if (query.isPending) {
    return { status: 'loading', record: undefined, error: null };
  }

  if (query.isError) {
    return { status: 'error', record: undefined, error: query.error };
  }

  return { status: 'not-found', record: undefined, error: null };
}
