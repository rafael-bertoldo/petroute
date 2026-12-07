import { RecordsService } from '../src/records/records.service';

describe('RecordsService', () => {
  it('maps database records to ISO createdAt and derived completed status', async () => {
    const date = new Date('2026-12-03T21:00:00.000Z');
    const prisma = {
      petRecord: { findMany: jest.fn().mockResolvedValue([{ id: '1', tutor: 'Ana', address: 'Rua', pets: ['Rex'], pickupDate: new Date('2026-12-03T00:00:00.000Z'), pickupTime: '14:30', observations: null, paymentStatus: 'pago', outstandingAmount: null, estimatedDistanceKm: null, estimatedDurationMin: null, estimatedOriginAddress: null, estimatedProvider: null, createdAt: date, pickupStatus: 'coletado', returnStatus: 'pendente', serviceStatus: 'em_servico' }]) },
      appState: { findUnique: jest.fn().mockResolvedValue({ id: 1, returningToStore: false }) },
    };
    const service = new RecordsService(prisma as never);
    await expect(service.getState()).resolves.toEqual({
      items: [{ id: '1', tutor: 'Ana', address: 'Rua', pets: ['Rex'], pickupDate: '2026-12-03', pickupTime: '14:30', observations: null, paymentStatus: 'pago', paid: true, outstandingAmount: null, estimatedRoundTripDistanceKm: null, estimatedRoundTripDurationMin: null, createdAt: date.toISOString(), pickupStatus: 'coletado', returnStatus: 'pendente', serviceStatus: 'em_servico', completed: false }],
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

  it('does not recalculate or persist estimates when an active record address changes', async () => {
    const date = new Date('2026-12-03T21:00:00.000Z');
    const existing = { id: '1', address: 'Rua Antiga', pickupStatus: 'pendente', returnStatus: 'pendente' };
    const estimate = { estimatedDistanceKm: 12.3, estimatedDurationMin: 25, estimatedRoundTripDistanceKm: 24.6, estimatedRoundTripDurationMin: 50, estimatedOriginAddress: 'Loja PetRoute', estimatedProvider: 'osrm-nominatim' as const };
    const updated = { id: '1', tutor: 'Ana', address: 'Rua Nova', pets: ['Rex'], pickupDate: new Date('2026-12-03T00:00:00.000Z'), pickupTime: '14:30', observations: 'Cobrir', paymentStatus: 'pago', outstandingAmount: null, ...estimate, createdAt: date, pickupStatus: 'pendente', returnStatus: 'pendente' };
    const prisma = { petRecord: { findUnique: jest.fn().mockResolvedValue(existing), update: jest.fn().mockResolvedValue(updated) } };
    const estimator = { estimate: jest.fn().mockResolvedValue(estimate) };
    const service = new RecordsService(prisma as never, estimator as never);

    const result = await service.updateDetails('1', { address: 'Rua Nova', pets: ['Rex', 'Mimi'], observations: 'Cobrir', paymentStatus: 'pago', outstandingAmount: null });
    expect(result).toMatchObject({ address: 'Rua Nova', observations: 'Cobrir', paymentStatus: 'pago', paid: true, outstandingAmount: null, estimatedRoundTripDistanceKm: 24.6, estimatedRoundTripDurationMin: 50, completed: false });
    expect(result).not.toHaveProperty('estimatedDistanceKm');
    expect(result).not.toHaveProperty('estimatedDurationMin');
    expect(result).not.toHaveProperty('estimatedOriginAddress');
    expect(result).not.toHaveProperty('estimatedProvider');
    expect(estimator.estimate).not.toHaveBeenCalled();
    expect(prisma.petRecord.update).toHaveBeenCalledWith(expect.objectContaining({ data: expect.not.objectContaining(estimate) }));
  });

  it('adds completed true after both statuses are concluded by forward transitions', async () => {
    const date = new Date('2026-12-03T21:00:00.000Z');
    const record = { id: '1', tutor: 'Ana', address: 'Rua', pets: ['Rex'], pickupDate: new Date('2026-12-03T00:00:00.000Z'), pickupTime: '14:30', observations: null, paymentStatus: 'pago', outstandingAmount: null, estimatedDistanceKm: null, estimatedDurationMin: null, estimatedOriginAddress: null, estimatedProvider: null, createdAt: date, pickupStatus: 'coletado', returnStatus: 'entregue' };
    const prisma = {
      petRecord: {
        findUnique: jest.fn().mockResolvedValue({ id: '1', pickupStatus: 'a_caminho', returnStatus: 'a_caminho' }),
        update: jest.fn().mockResolvedValue(record),
      },
    };
    const service = new RecordsService(prisma as never);

    await expect(service.updateStatus('1', { pickupStatus: 'coletado', returnStatus: 'entregue' })).resolves.toMatchObject({
      pickupStatus: 'coletado',
      returnStatus: 'entregue',
      completed: true,
    });
  });

  it.each([
    ['pickup direct', { pickupStatus: 'coletado' as const }, 'pendente', 'pendente'],
    ['pickup backward', { pickupStatus: 'pendente' as const }, 'a_caminho', 'pendente'],
    ['pickup same status', { pickupStatus: 'a_caminho' as const }, 'a_caminho', 'pendente'],
    ['return direct', { returnStatus: 'entregue' as const }, 'pendente', 'pendente'],
  ])('rejects invalid forward transition: %s', async (_name, patch, pickupStatus, returnStatus) => {
    const prisma = {
      petRecord: {
        findUnique: jest.fn().mockResolvedValue({ id: '1', pickupStatus, returnStatus }),
        update: jest.fn(),
      },
    };
    const service = new RecordsService(prisma as never);

    await expect(service.updateStatus('1', patch)).rejects.toMatchObject({ status: 422 });
    expect(prisma.petRecord.update).not.toHaveBeenCalled();
  });

  it('hard deletes an existing record', async () => {
    const prisma = { petRecord: { delete: jest.fn().mockResolvedValue({ id: '1' }) } };
    const service = new RecordsService(prisma as never);

    await expect(service.delete('1')).resolves.toBeUndefined();
    expect(prisma.petRecord.delete).toHaveBeenCalledWith({ where: { id: '1' } });
  });

  it('returns 404 when deleting a record that does not exist', async () => {
    const prisma = { petRecord: { delete: jest.fn().mockRejectedValue({ code: 'P2025' }) } };
    const service = new RecordsService(prisma as never);

    await expect(service.delete('missing')).rejects.toMatchObject({
      status: 404,
      response: { error: { code: 'NOT_FOUND', message: 'Cadastro não encontrado.' } },
    });
  });

  it('moves eligible collected records to em_servico when returning is disabled', async () => {
    const prisma = {
      appState: { upsert: jest.fn().mockResolvedValue({ id: 1, returningToStore: false }) },
      petRecord: { updateMany: jest.fn().mockResolvedValue({ count: 2 }) },
    };
    const service = new RecordsService(prisma as never);
    await expect(service.setState(false)).resolves.toBe(false);
    expect(prisma.petRecord.updateMany).toHaveBeenCalledWith({
      where: { pickupStatus: 'coletado', returnStatus: 'pendente' },
      data: { serviceStatus: 'em_servico' },
    });
  });

  it('does not change records when returning is enabled', async () => {
    const prisma = {
      appState: { upsert: jest.fn().mockResolvedValue({ id: 1, returningToStore: true }) },
      petRecord: { updateMany: jest.fn() },
    };
    const service = new RecordsService(prisma as never);
    await expect(service.setState(true)).resolves.toBe(true);
    expect(prisma.petRecord.updateMany).not.toHaveBeenCalled();
  });

  it('clears em_servico when return starts', async () => {
    const record = { id: '1', pickupStatus: 'coletado', returnStatus: 'a_caminho', serviceStatus: null, address: 'Rua', tutor: 'Ana', pets: ['Rex'], pickupDate: new Date('2026-12-03T00:00:00.000Z'), pickupTime: '14:30', observations: null, paymentStatus: 'pago', outstandingAmount: null, createdAt: new Date('2026-12-03T21:00:00.000Z') };
    const prisma = {
      petRecord: {
        findUnique: jest.fn().mockResolvedValue({ id: '1', pickupStatus: 'coletado', returnStatus: 'pendente', serviceStatus: 'em_servico' }),
        update: jest.fn().mockResolvedValue(record),
      },
    };
    const service = new RecordsService(prisma as never);
    await expect(service.updateStatus('1', { returnStatus: 'a_caminho' })).resolves.toMatchObject({ returnStatus: 'a_caminho', serviceStatus: null });
    expect(prisma.petRecord.update).toHaveBeenCalledWith({ where: { id: '1' }, data: { returnStatus: 'a_caminho', serviceStatus: null } });
  });

  it('allows the next forward status only', async () => {
    const date = new Date('2026-12-03T21:00:00.000Z');
    const record = { id: '1', pickupStatus: 'a_caminho', returnStatus: 'pendente', address: 'Rua', tutor: 'Ana', pets: ['Rex'], pickupDate: date, pickupTime: '14:30', observations: null, paymentStatus: 'pago', outstandingAmount: null, estimatedDistanceKm: null, estimatedDurationMin: null, estimatedOriginAddress: null, estimatedProvider: null, createdAt: date };
    const prisma = {
      petRecord: {
        findUnique: jest.fn().mockResolvedValue({ id: '1', pickupStatus: 'pendente', returnStatus: 'pendente' }),
        update: jest.fn().mockResolvedValue(record),
      },
    };
    const service = new RecordsService(prisma as never);

    await expect(service.updateStatus('1', { pickupStatus: 'a_caminho' })).resolves.toMatchObject({ pickupStatus: 'a_caminho' });
  });
});
