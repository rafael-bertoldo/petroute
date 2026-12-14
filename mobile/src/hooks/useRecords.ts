/**
 * Thin wrapper over `recordsQueryOptions`.
 *
 * Mutations intentionally do not live here: card A7 owns status updates,
 * optimistic updates and error UX. This hook only reads the polled list.
 */

import { useQuery } from '@tanstack/react-query';
import { recordsQueryOptions } from './recordsQuery';

export function useRecords() {
  return useQuery(recordsQueryOptions);
}
