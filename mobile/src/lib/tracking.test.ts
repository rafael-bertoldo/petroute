import { isTrackingActive } from './tracking';
import type { PetRecord } from '../api/types';

function record(overrides: Partial<PetRecord> = {}): PetRecord {
  return {
    id: 'rec-1',
    tutor: 'Maria',
    address: 'Rua A, 123',
    pets: ['Rex'],
    pickupDate: '2026-12-03',
    pickupTime: '14:30',
    observations: null,
    paymentStatus: 'pago',
    paid: true,
    outstandingAmount: null,
    estimatedRoundTripDistanceKm: null,
    estimatedRoundTripDurationMin: null,
    pickupStatus: 'pendente',
    returnStatus: 'pendente',
    serviceStatus: null,
    createdAt: '2026-12-03T21:00:00.000Z',
    completed: false,
    ...overrides,
  };
}

describe('isTrackingActive', () => {
  it('is active for pickup, return, or returning to the store', () => {
    expect(isTrackingActive({ items: [record({ pickupStatus: 'a_caminho' })], returningToStore: false })).toBe(true);
    expect(isTrackingActive({ items: [record({ pickupStatus: 'coletado', returnStatus: 'a_caminho' })], returningToStore: false })).toBe(true);
    expect(isTrackingActive({ items: [record()], returningToStore: true })).toBe(true);
  });

  it('is idle when no trip status is active', () => {
    expect(isTrackingActive({ items: [record()], returningToStore: false })).toBe(false);
    expect(isTrackingActive(null)).toBe(false);
  });
});
