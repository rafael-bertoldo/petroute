import { RecordsService } from '../src/records/records.service';

describe('RecordsService', () => {
  it('maps database records to ISO createdAt and derived completed status', async () => {
    const date = new Date('2026-12-03T21:00:00.000Z');
    const prisma = {
      petRecord: { findMany: jest.fn().mockResolvedValue([{ id: '1', tutor: 'Ana', address: 'Rua', pets: ['Rex'], pickupDate: new Date('2026-12-03T00:00:00.000Z'), pickupTime: '14:30', observations: null, paymentStatus: 'pago', outstandingAmount: null, estimatedDistanceKm: null, estimatedDurationMin: null, estimatedOriginAddress: null, estimatedProvider: null, createdAt: date, pickupStatus: 'pendente', returnStatus: 'pendente' }]) },
      appState: { findUnique: jest.fn().mockResolvedValue({ id: 1, returningToStore: false }) },
    };
    const service = new RecordsService(prisma as never);
    await expect(service.getState()).resolves.toEqual({
      items: [{ id: '1', tutor: 'Ana', address: 'Rua', pets: ['Rex'], pickupDate: '2026-12-03', pickupTime: '14:30', observations: null, paymentStatus: 'pago', paid: true, outstandingAmount: null, estimatedDistanceKm: null, estimatedDurationMin: null, estimatedOriginAddress: null, estimatedProvider: null, createdAt: date.toISOString(), pickupStatus: 'pendente', returnStatus: 'pendente', completed: false }],
      returningToStore: false,
    });
  });

  it('rejects detail edits for completed records', async () => {
    const record = { id: '1', tutor: 'Ana', address: 'Rua', pets: ['Rex'], pickupDate: new Date('2026-12-03T00:00:00.000Z'), pickupTime: '14:30', observations: null, paymentStatus: 'pendente', outstandingAmount: 25, createdAt: new Date('2026-12-03T21:00:00.000Z'), pickupStatus: 'coletado', returnStatus: 'entregue' };
    const prisma = { petRecord: { findUnique: jest.fn().mockResolvedValue(record), update: jest.fn() } };
    const service = new RecordsService(prisma as never);

    await expect(service.updateDetails('1', { address: 'Rua Nova', pets: ['Rex'], observations: null, paymentStatus: 'pago', outstandingAmount: null })).rejects.toMatchObject({ status: 422 });
    expect(prisma.petRecord.update).not.toHaveBeenCalled();
  });

  it('updates active record details and serializes paid state', async () => {
    const date = new Date('2026-12-03T21:00:00.000Z');
    const existing = { id: '1', pickupStatus: 'pendente', returnStatus: 'pendente' };
    const updated = { id: '1', tutor: 'Ana', address: 'Rua Nova', pets: ['Rex'], pickupDate: new Date('2026-12-03T00:00:00.000Z'), pickupTime: '14:30', observations: 'Cobrir', paymentStatus: 'pago', outstandingAmount: null, estimatedDistanceKm: null, estimatedDurationMin: null, estimatedOriginAddress: null, estimatedProvider: null, createdAt: date, pickupStatus: 'pendente', returnStatus: 'pendente' };
    const prisma = { petRecord: { findUnique: jest.fn().mockResolvedValue(existing), update: jest.fn().mockResolvedValue(updated) } };
    const service = new RecordsService(prisma as never);

    await expect(service.updateDetails('1', { address: 'Rua Nova', pets: ['Rex', 'Mimi'], observations: 'Cobrir', paymentStatus: 'pago', outstandingAmount: null })).resolves.toMatchObject({ address: 'Rua Nova', observations: 'Cobrir', paymentStatus: 'pago', paid: true, outstandingAmount: null, completed: false });
  });

  it('adds completed true after both statuses are concluded', async () => {
    const date = new Date('2026-12-03T21:00:00.000Z');
    const record = { id: '1', tutor: 'Ana', address: 'Rua', pets: ['Rex'], pickupDate: new Date('2026-12-03T00:00:00.000Z'), pickupTime: '14:30', observations: null, paymentStatus: 'pago', outstandingAmount: null, estimatedDistanceKm: null, estimatedDurationMin: null, estimatedOriginAddress: null, estimatedProvider: null, createdAt: date, pickupStatus: 'coletado', returnStatus: 'entregue' };
    const prisma = {
      petRecord: { update: jest.fn().mockResolvedValue(record) },
    };
    const service = new RecordsService(prisma as never);

    await expect(service.updateStatus('1', { pickupStatus: 'coletado', returnStatus: 'entregue' })).resolves.toMatchObject({
      pickupStatus: 'coletado',
      returnStatus: 'entregue',
      completed: true,
    });
  });
});
