import type { PetRecord } from './types';

export function isActiveTrip(record: PetRecord): boolean {
  return record.pickupStatus === 'a_caminho' || record.returnStatus === 'a_caminho';
}

export function sortActiveTripRecords(records: PetRecord[]): PetRecord[] {
  function priority(record: PetRecord): number {
    if (record.pickupStatus === 'a_caminho') return 0;
    if (record.returnStatus === 'a_caminho') return 1;
    return 2;
  }

  return [...records].sort((left, right) => priority(left) - priority(right));
}
