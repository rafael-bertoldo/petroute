import type { PetRecord } from '../api/types';
import { isActiveTrip, sortActiveTripRecords } from './driverPriority';

function record(
  id: string,
  pickupStatus: PetRecord['pickupStatus'],
  returnStatus: PetRecord['returnStatus'],
): PetRecord {
  return {
    id,
    tutor: id,
    address: 'Rua Teste, 1',
    pets: ['Rex'],
    pickupDate: '2026-12-03',
    pickupTime: '14:30',
    observations: null,
    paymentStatus: 'pago',
    paid: true,
    outstandingAmount: null,
    estimatedRoundTripDistanceKm: null,
    estimatedRoundTripDurationMin: null,
    pickupStatus,
    returnStatus,
    serviceStatus: null,
    createdAt: '2026-12-03T12:00:00.000Z',
    completed: pickupStatus === 'coletado' && returnStatus === 'entregue',
  };
}

describe('isActiveTrip', () => {
  it('recognizes pickup or return in transit as active', () => {
    expect(isActiveTrip(record('pickup', 'a_caminho', 'pendente'))).toBe(true);
    expect(isActiveTrip(record('return', 'coletado', 'a_caminho'))).toBe(true);
    expect(isActiveTrip(record('both', 'a_caminho', 'a_caminho'))).toBe(true);
    expect(isActiveTrip(record('done', 'coletado', 'entregue'))).toBe(false);
    expect(isActiveTrip(record('pending', 'pendente', 'pendente'))).toBe(false);
  });
});

describe('sortActiveTripRecords', () => {
  it('puts pickup trips first, then return trips, then other records', () => {
    const records = [
      record('pending', 'pendente', 'pendente'),
      record('return', 'coletado', 'a_caminho'),
      record('pickup', 'a_caminho', 'pendente'),
      record('both', 'a_caminho', 'a_caminho'),
    ];

    expect(sortActiveTripRecords(records).map((item) => item.id)).toEqual([
      'pickup',
      'both',
      'return',
      'pending',
    ]);
  });

  it('is stable inside each priority group', () => {
    const records = [
      record('pending-1', 'pendente', 'pendente'),
      record('return-1', 'coletado', 'a_caminho'),
      record('pending-2', 'coletado', 'pendente'),
      record('pickup-1', 'a_caminho', 'pendente'),
      record('return-2', 'coletado', 'a_caminho'),
      record('pickup-2', 'a_caminho', 'pendente'),
    ];

    expect(sortActiveTripRecords(records).map((item) => item.id)).toEqual([
      'pickup-1',
      'pickup-2',
      'return-1',
      'return-2',
      'pending-1',
      'pending-2',
    ]);
  });

  it('does not mutate the source records', () => {
    const records = [
      record('pending', 'pendente', 'pendente'),
      record('active', 'a_caminho', 'pendente'),
    ];

    sortActiveTripRecords(records);

    expect(records.map((item) => item.id)).toEqual(['pending', 'active']);
  });
});
