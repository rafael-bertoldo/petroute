/**
 * Active-trip priority within the selected pickup date.
 *
 * Copied from `web/src/driverPriority.ts` (MOBILE.md §3.5): pickup in transit
 * first, then return in transit, then everything else. The sort is stable so
 * server order is preserved inside each priority group, and it never reorders
 * dates or tabs.
 */

import type { PetRecord } from '../api/types';

export function isActiveTrip(
  record: Pick<PetRecord, 'pickupStatus' | 'returnStatus'>,
): boolean {
  return record.pickupStatus === 'a_caminho' || record.returnStatus === 'a_caminho';
}

function priority(record: Pick<PetRecord, 'pickupStatus' | 'returnStatus'>): number {
  if (record.pickupStatus === 'a_caminho') return 0;
  if (record.returnStatus === 'a_caminho') return 1;
  return 2;
}

/** Returns a new array; the source order is never mutated. */
export function sortActiveTripRecords(records: PetRecord[]): PetRecord[] {
  return [...records].sort((left, right) => priority(left) - priority(right));
}
