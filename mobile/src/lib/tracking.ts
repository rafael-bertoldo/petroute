import type { AppState } from '../api/types';

/** Live location is shared only while a pickup, return, or store-return trip is active. */
export function isTrackingActive(state: Pick<AppState, 'items' | 'returningToStore'> | null | undefined): boolean {
  if (!state) return false;
  if (state.returningToStore) return true;
  return state.items.some(
    (record) => record.pickupStatus === 'a_caminho' || record.returnStatus === 'a_caminho',
  );
}
