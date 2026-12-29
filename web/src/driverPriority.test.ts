import { describe, expect, it } from 'vitest';
import { isActiveTrip, sortActiveTripRecords } from './driverPriority';
import type { PetRecord } from './types';

function record(id: string, pickupStatus: PetRecord['pickupStatus'], returnStatus: PetRecord['returnStatus']): PetRecord {
  return {
    id,
    tutor: id,
    address: 'Rua Teste, 1',
    cep: null,
    pets: ['Rex'],
    pickupDate: '2026-12-03',
    pickupTime: '14:30',
    paid: true,
    paymentStatus: 'pago',
    outstandingAmount: null,
    createdAt: '2026-12-03T12:00:00.000Z',
    pickupStatus,
    returnStatus,
  };
}

describe('US-01 driver priority', () => {
  it('puts pickup trips first, then return trips, then other records', () => {
    const records = [
      record('pending', 'pendente', 'pendente'),
      record('return', 'coletado', 'a_caminho'),
      record('pickup', 'a_caminho', 'pendente'),
      record('both', 'a_caminho', 'a_caminho'),
    ];

    expect(sortActiveTripRecords(records).map((item) => item.id)).toEqual(['pickup', 'both', 'return', 'pending']);
  });

  it('does not mutate the source records', () => {
    const records = [record('pending', 'pendente', 'pendente'), record('active', 'a_caminho', 'pendente')];
    sortActiveTripRecords(records);
    expect(records.map((item) => item.id)).toEqual(['pending', 'active']);
  });

  it('recognizes pickup or return in transit as active', () => {
    expect(isActiveTrip(record('pickup', 'a_caminho', 'pendente'))).toBe(true);
    expect(isActiveTrip(record('return', 'coletado', 'a_caminho'))).toBe(true);
    expect(isActiveTrip(record('done', 'coletado', 'entregue'))).toBe(false);
  });
});
