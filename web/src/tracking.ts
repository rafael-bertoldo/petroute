import type { AppState } from './types';

export function isTrackingActive(state: Pick<AppState, 'items' | 'returningToStore'> | null | undefined): boolean {
  if (!state) return false;
  if (state.returningToStore) return true;
  return state.items.some(
    (record) => record.pickupStatus === 'a_caminho' || record.returnStatus === 'a_caminho',
  );
}
