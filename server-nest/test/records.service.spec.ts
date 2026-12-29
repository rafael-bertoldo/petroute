import { RecordsService } from '../src/records/records.service';

describe('RecordsService', () => {
  const originalBusinessTimeZone = process.env.BUSINESS_TIME_ZONE;

  beforeEach(() => {
    process.env.BUSINESS_TIME_ZONE = 'America/Sao_Paulo';
  });

  afterAll(() => {
    if (originalBusinessTimeZone === undefined) {
      delete process.env.BUSINESS_TIME_ZONE;
    } else {
      process.env.BUSINESS_TIME_ZONE = originalBusinessTimeZone;
    }
  });

  function makeDeps(overrides: any = {}) {
    const prisma = overrides.prisma ?? { petRecord: {}, appState: {} };
    if (!prisma.deliveryFeeTier) {
      prisma.deliveryFeeTier = { findMany: jest.fn().mockResolvedValue([]) };
    }
    const realtime = overrides.realtime ?? { emitToRole: jest.fn().mockReturnValue({ eventId: 'evt-1' }), emitToRoles: jest.fn().mockReturnValue({ eventId: 'evt-1' }) };
    const push = overrides.push ?? { sendToDrivers: jest.fn().mockResolvedValue({ ok: true, sent: 0 }) };
    const estimator = overrides.estimator ?? {
      estimate: jest.fn(),
      geocodeAddress: jest.fn().mockResolvedValue(null),
    };
    const shop = overrides.shop ?? {
      getDefaultShopId: jest.fn().mockResolvedValue('shop-1'),
      getShopOriginAddress: jest.fn().mockResolvedValue('Rua Exemplo, 100 - Centro, Porto Alegre'),
      getShopOriginCoords: jest.fn().mockResolvedValue(null),
    };
    const now = overrides.now ?? (() => new Date('2026-12-03T12:00:00.000Z'));
    return { prisma, realtime, push, estimator, shop, now };
  }

  it('maps database records to ISO createdAt and derived completed status', async () => {
    const date = new Date('2026-12-03T21:00:00.000Z');
    const prisma = {
      petRecord: { findMany: jest.fn().mockResolvedValue([{ id: '1', shopId: 'shop-1', tutor: 'Ana', address: 'Rua', pets: ['Rex'], pickupDate: new Date('2026-12-03T00:00:00.000Z'), pickupTime: '14:30', observations: null, paymentStatus: 'pago', outstandingAmount: null, estimatedDistanceKm: null, estimatedDurationMin: null, estimatedOriginAddress: null, estimatedProvider: null, createdAt: date, pickupStatus: 'coletado', returnStatus: 'pendente', serviceStatus: 'em_servico' }]) },
      appState: { findUnique: jest.fn().mockResolvedValue({ id: 'st-1', shopId: 'shop-1', returningToStore: false }) },
      routePlan: { findUnique: jest.fn().mockResolvedValue(null) },
    };
    const { realtime, push, estimator, shop, now } = makeDeps();
    const service = new RecordsService(prisma as never, realtime as never, push as never, estimator as never, shop as never);
    (service as any).now = now;
    await expect(service.getState()).resolves.toEqual({
      items: [{ id: '1', tutor: 'Ana', address: 'Rua', cep: null, pets: ['Rex'], pickupDate: '2026-12-03', pickupTime: '14:30', observations: null, paymentStatus: 'pago', paid: true, outstandingAmount: null, deliveryFeeAmount: null, estimatedRoundTripDistanceKm: null, estimatedRoundTripDurationMin: null, createdAt: date.toISOString(), pickupStatus: 'coletado', returnStatus: 'pendente', serviceStatus: 'em_servico', completed: false, latitude: null, longitude: null, geocodedAt: null, mapLocationStatus: 'pending', returnReadyAt: null }],
      returningToStore: false,
      shopAddress: 'Rua Exemplo, 100 - Centro, Porto Alegre',
      routePlan: null,
    });
    expect(prisma.petRecord.findMany).toHaveBeenCalledWith({ where: { shopId: 'shop-1' }, orderBy: { createdAt: 'desc' } });
    expect(prisma.appState.findUnique).toHaveBeenCalledWith({ where: { shopId: 'shop-1' } });
    expect(shop.getShopOriginAddress).toHaveBeenCalledWith('shop-1');
  });

  it('exposes null shopAddress when the bound shop has no cadastrado address', async () => {
    const prisma = {
      petRecord: { findMany: jest.fn().mockResolvedValue([]) },
      appState: { findUnique: jest.fn().mockResolvedValue({ id: 'st-1', shopId: 'shop-1', returningToStore: false }) },
      routePlan: { findUnique: jest.fn().mockResolvedValue(null) },
    };
    const shop = {
      getDefaultShopId: jest.fn().mockResolvedValue('shop-1'),
      getShopOriginAddress: jest.fn().mockResolvedValue(null),
      getShopOriginCoords: jest.fn().mockResolvedValue(null),
    };
    const { realtime, push, estimator, now } = makeDeps({ prisma, shop });
    const service = new RecordsService(prisma as never, realtime as never, push as never, estimator as never, shop as never);
    (service as any).now = now;

    await expect(service.getState()).resolves.toEqual({
      items: [],
      returningToStore: false,
      shopAddress: null,
      routePlan: null,
    });
  });

  it('resolves shopAddress for the actor shopId only', async () => {
    const prisma = {
      petRecord: { findMany: jest.fn().mockResolvedValue([]) },
      appState: { findUnique: jest.fn().mockResolvedValue(null) },
      routePlan: { findUnique: jest.fn().mockResolvedValue(null) },
    };
    const shop = {
      getDefaultShopId: jest.fn(),
      getShopOriginAddress: jest.fn().mockImplementation(async (id: string) =>
        id === 'shop-b' ? 'Rua Loja B, 20' : 'Rua Loja A, 10',
      ),
      getShopOriginCoords: jest.fn().mockResolvedValue(null),
    };
    const { realtime, push, estimator, now } = makeDeps({ prisma, shop });
    const service = new RecordsService(prisma as never, realtime as never, push as never, estimator as never, shop as never);
    (service as any).now = now;

    await expect(service.getState('shop-b')).resolves.toMatchObject({
      shopAddress: 'Rua Loja B, 20',
    });
    expect(shop.getShopOriginAddress).toHaveBeenCalledWith('shop-b');
    expect(shop.getDefaultShopId).not.toHaveBeenCalled();
  });

  it('rejects detail edits for completed records', async () => {
    const record = { id: '1', shopId: 'shop-1', tutor: 'Ana', address: 'Rua', pets: ['Rex'], pickupDate: new Date('2026-12-03T00:00:00.000Z'), pickupTime: '14:30', observations: null, paymentStatus: 'pendente', outstandingAmount: 25, createdAt: new Date('2026-12-03T21:00:00.000Z'), pickupStatus: 'coletado', returnStatus: 'entregue' };
    const prisma = { petRecord: { findFirst: jest.fn().mockResolvedValue(record), update: jest.fn() } };
    const { realtime, push, estimator, shop, now } = makeDeps();
    const service = new RecordsService(prisma as never, realtime as never, push as never, estimator as never, shop as never);
    (service as any).now = now;

    await expect(service.updateDetails('1', { address: 'Rua Nova', pets: ['Rex'], observations: null, paymentStatus: 'pago', outstandingAmount: null, deliveryFeeAmount: null, pickupDate: new Date('2026-12-10T00:00:00.000Z'), pickupTime: '09:00' })).rejects.toMatchObject({ status: 422 });
    expect(prisma.petRecord.update).not.toHaveBeenCalled();
  });

  it('persists cep on create and serializes null when omitted', async () => {
    const created = {
      id: 'r-cep',
      shopId: 'shop-1',
      tutor: 'Ana',
      address: 'Rua A',
      cep: '90000000',
      pets: ['Rex'],
      pickupDate: new Date('2026-12-03T00:00:00.000Z'),
      pickupTime: '14:30',
      observations: null,
      paymentStatus: 'pendente',
      outstandingAmount: 25,
      createdAt: new Date('2026-12-03T21:00:00.000Z'),
      pickupStatus: 'pendente',
      returnStatus: 'pendente',
    };
    const prisma = {
      petRecord: { create: jest.fn().mockResolvedValue(created) },
      deliveryFeeTier: { findMany: jest.fn().mockResolvedValue([]) },
    };
    const unavailable = { estimatedDistanceKm: null, estimatedDurationMin: null, estimatedRoundTripDistanceKm: null, estimatedRoundTripDurationMin: null, estimatedOriginAddress: 'Loja', estimatedProvider: 'unavailable' as const };
    const { realtime, push, shop, now } = makeDeps();
    const estimator = { estimate: jest.fn().mockResolvedValue(unavailable), geocodeAddress: jest.fn().mockResolvedValue(null) };
    const service = new RecordsService(prisma as never, realtime as never, push as never, estimator as never, shop as never);
    (service as any).now = now;

    const withCep = await service.create({
      tutor: 'Ana',
      address: 'Rua A',
      cep: '90000000',
      pets: ['Rex'],
      pickupDate: new Date('2026-12-03T00:00:00.000Z'),
      pickupTime: '14:30',
      observations: null,
      paymentStatus: 'pendente',
      outstandingAmount: 25,
      deliveryFeeAmount: undefined,
    });
    expect(withCep.cep).toBe('90000000');
    expect(prisma.petRecord.create).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ cep: '90000000' }) }));

    const createdNull = { ...created, id: 'r-cep-2', cep: null };
    prisma.petRecord.create.mockResolvedValue(createdNull);
    const withoutCep = await service.create({
      tutor: 'Ana',
      address: 'Rua A',
      cep: null,
      pets: ['Rex'],
      pickupDate: new Date('2026-12-03T00:00:00.000Z'),
      pickupTime: '14:30',
      observations: null,
      paymentStatus: 'pendente',
      outstandingAmount: 25,
      deliveryFeeAmount: undefined,
    });
    expect(withoutCep.cep).toBeNull();
  });

  it('sets, clears, and omits cep on updateDetails without touching cep when address unchanged', async () => {
    const date = new Date('2026-12-03T21:00:00.000Z');
    const existing: {
      id: string;
      shopId: string;
      address: string;
      cep: string | null;
      pickupStatus: string;
      returnStatus: string;
    } = {
      id: '1',
      shopId: 'shop-1',
      address: 'Rua Antiga',
      cep: '90000000',
      pickupStatus: 'pendente',
      returnStatus: 'pendente',
    };
    const updatedBase = {
      id: '1',
      shopId: 'shop-1',
      tutor: 'Ana',
      address: 'Rua Antiga',
      pets: ['Rex'],
      pickupDate: new Date('2026-12-10T00:00:00.000Z'),
      pickupTime: '16:15',
      observations: null,
      paymentStatus: 'pago',
      outstandingAmount: null,
      createdAt: date,
      pickupStatus: 'pendente',
      returnStatus: 'pendente',
    };
    const prisma = {
      petRecord: {
        findFirst: jest.fn().mockResolvedValue(existing),
        updateMany: jest.fn().mockResolvedValue({ count: 1 }),
      },
    };
    const { realtime, push, estimator, shop, now } = makeDeps();
    const service = new RecordsService(prisma as never, realtime as never, push as never, estimator as never, shop as never);
    (service as any).now = now;

    await service.updateDetails('1', {
      address: 'Rua Antiga',
      pets: ['Rex'],
      observations: null,
      paymentStatus: 'pago',
      outstandingAmount: null,
      deliveryFeeAmount: null,
      pickupDate: new Date('2026-12-10T00:00:00.000Z'),
      pickupTime: '16:15',
    });
    expect(prisma.petRecord.updateMany).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.not.objectContaining({ cep: expect.anything() }),
    }));

    prisma.petRecord.updateMany.mockClear();
    existing.cep = '90000000';
    const clearResult = await service.updateDetails('1', {
      address: 'Rua Antiga',
      cep: null,
      pets: ['Rex'],
      observations: null,
      paymentStatus: 'pago',
      outstandingAmount: null,
      deliveryFeeAmount: null,
      pickupDate: new Date('2026-12-10T00:00:00.000Z'),
      pickupTime: '16:15',
    });
    expect(prisma.petRecord.updateMany).toHaveBeenLastCalledWith(expect.objectContaining({ data: expect.objectContaining({ cep: null }) }));
    expect(clearResult.cep).toBeNull();

    prisma.petRecord.updateMany.mockClear();
    existing.cep = null;
    const setResult = await service.updateDetails('1', {
      address: 'Rua Antiga',
      cep: '91220000',
      pets: ['Rex'],
      observations: null,
      paymentStatus: 'pago',
      outstandingAmount: null,
      deliveryFeeAmount: null,
      pickupDate: new Date('2026-12-10T00:00:00.000Z'),
      pickupTime: '16:15',
    });
    expect(prisma.petRecord.updateMany).toHaveBeenLastCalledWith(expect.objectContaining({ data: expect.objectContaining({ cep: '91220000' }) }));
    expect(setResult.cep).toBe('91220000');
    void updatedBase;
  });

  it('recalculates and persists estimate when an active record address changes', async () => {
    const date = new Date('2026-12-03T21:00:00.000Z');
    const existing = { id: '1', shopId: 'shop-1', address: 'Rua Antiga', pickupStatus: 'pendente', returnStatus: 'pendente' };
    const estimate = { estimatedDistanceKm: 12.3, estimatedDurationMin: 25, estimatedRoundTripDistanceKm: 24.6, estimatedRoundTripDurationMin: 50, estimatedOriginAddress: 'Loja PetRoute', estimatedProvider: 'osrm-nominatim' as const };
    const updated = { id: '1', shopId: 'shop-1', tutor: 'Ana', address: 'Rua Nova', pets: ['Rex'], pickupDate: new Date('2026-12-10T00:00:00.000Z'), pickupTime: '16:15', observations: 'Cobrir', paymentStatus: 'pago', outstandingAmount: null, estimatedDistanceKm: 12.3, estimatedDurationMin: 25, estimatedOriginAddress: 'Loja PetRoute', estimatedProvider: 'osrm-nominatim', createdAt: date, pickupStatus: 'pendente', returnStatus: 'pendente' };
    const prisma = { petRecord: { findFirst: jest.fn().mockResolvedValue(existing), updateMany: jest.fn().mockResolvedValue({ count: 1 }), update: jest.fn().mockResolvedValue(updated) } };
    const estimator = {
      estimate: jest.fn().mockResolvedValue(estimate),
      geocodeAddress: jest.fn().mockResolvedValue(null),
    };
    const { realtime, push, shop } = makeDeps();
    const service = new RecordsService(prisma as never, realtime as never, push as never, estimator as never, shop as never);

    const result = await service.updateDetails('1', { address: 'Rua Nova', pets: ['Rex', 'Mimi'], observations: 'Cobrir', paymentStatus: 'pago', outstandingAmount: null, deliveryFeeAmount: null, pickupDate: new Date('2026-12-10T00:00:00.000Z'), pickupTime: '16:15' });
    expect(result).toMatchObject({ address: 'Rua Nova', observations: 'Cobrir', paymentStatus: 'pago', paid: true, outstandingAmount: null, estimatedRoundTripDistanceKm: 24.6, estimatedRoundTripDurationMin: 50, completed: false, pickupDate: '2026-12-10', pickupTime: '16:15' });
    expect(result).not.toHaveProperty('estimatedDistanceKm');
    expect(result).not.toHaveProperty('estimatedDurationMin');
    expect(result).not.toHaveProperty('estimatedOriginAddress');
    expect(result).not.toHaveProperty('estimatedProvider');
    expect(estimator.estimate).toHaveBeenCalledWith(
      'Rua Nova',
      'Rua Exemplo, 100 - Centro, Porto Alegre',
      expect.any(Object),
    );
    expect(prisma.petRecord.updateMany).toHaveBeenCalledWith({
      where: { id: '1', shopId: 'shop-1' },
      data: {
        address: 'Rua Nova',
        pets: ['Rex', 'Mimi'],
        observations: 'Cobrir',
        paymentStatus: 'pago',
        outstandingAmount: null,
        deliveryFeeAmount: null,
        pickupDate: new Date('2026-12-10T00:00:00.000Z'),
        pickupTime: '16:15',
        estimatedDistanceKm: 12.3,
        estimatedDurationMin: 25,
        estimatedOriginAddress: 'Loja PetRoute',
        estimatedProvider: 'osrm-nominatim',
        latitude: null,
        longitude: null,
        geocodedAt: null,
        geocodeFailedAt: expect.any(Date),
      },
    });
  });

  it('does not set geocodeFailedAt when Nominatim is temporarily unavailable', async () => {
    const { GeocodeUnavailableError } = await import('../src/records/geocode-errors');
    const date = new Date('2026-12-03T21:00:00.000Z');
    const existing = {
      id: '1',
      shopId: 'shop-1',
      address: 'Rua Antiga',
      cep: '90000000',
      pickupStatus: 'pendente',
      returnStatus: 'pendente',
      latitude: -30.1,
      longitude: -51.2,
      geocodedAt: new Date('2026-12-01T12:00:00.000Z'),
      geocodeFailedAt: null,
    };
    const unavailable = {
      estimatedDistanceKm: null,
      estimatedDurationMin: null,
      estimatedRoundTripDistanceKm: null,
      estimatedRoundTripDurationMin: null,
      estimatedOriginAddress: 'Loja PetRoute',
      estimatedProvider: 'unavailable' as const,
    };
    const prisma = {
      petRecord: {
        findFirst: jest.fn().mockResolvedValue(existing),
        updateMany: jest.fn().mockResolvedValue({ count: 1 }),
      },
    };
    const estimator = {
      estimate: jest.fn().mockResolvedValue(unavailable),
      geocodeAddress: jest.fn().mockRejectedValue(new GeocodeUnavailableError('http_503')),
    };
    const { realtime, push, shop, now } = makeDeps();
    const service = new RecordsService(prisma as never, realtime as never, push as never, estimator as never, shop as never);
    (service as any).now = now;

    const result = await service.updateDetails('1', {
      address: 'Rua Nova',
      pets: ['Rex'],
      observations: null,
      paymentStatus: 'pago',
      outstandingAmount: null,
      deliveryFeeAmount: null,
      pickupDate: new Date('2026-12-10T00:00:00.000Z'),
      pickupTime: '16:15',
    });

    expect(prisma.petRecord.updateMany).toHaveBeenCalledWith({
      where: { id: '1', shopId: 'shop-1' },
      data: expect.objectContaining({
        latitude: null,
        longitude: null,
        geocodedAt: null,
        geocodeFailedAt: null,
      }),
    });
    expect(result.mapLocationStatus).toBe('pending');
    expect(estimator.estimate).toHaveBeenCalledWith(
      'Rua Nova',
      expect.any(String),
      expect.objectContaining({ destinationGeocodeResolved: true }),
    );
    void date;
  });

  it('clears previous coordinates when address changes and geocode fails', async () => {
    const date = new Date('2026-12-03T21:00:00.000Z');
    const existing = {
      id: '1',
      shopId: 'shop-1',
      address: 'Rua Antiga',
      cep: '90000000',
      pickupStatus: 'pendente',
      returnStatus: 'pendente',
      latitude: -30.1,
      longitude: -51.2,
      geocodedAt: new Date('2026-12-01T12:00:00.000Z'),
      geocodeFailedAt: null,
      estimatedDistanceKm: 7,
      estimatedDurationMin: 10,
      estimatedOriginAddress: 'Loja PetRoute',
      estimatedProvider: 'osrm-nominatim',
    };
    const unavailable = {
      estimatedDistanceKm: null,
      estimatedDurationMin: null,
      estimatedRoundTripDistanceKm: null,
      estimatedRoundTripDurationMin: null,
      estimatedOriginAddress: 'Loja PetRoute',
      estimatedProvider: 'unavailable' as const,
    };
    const prisma = {
      petRecord: {
        findFirst: jest.fn().mockResolvedValue(existing),
        updateMany: jest.fn().mockResolvedValue({ count: 1 }),
      },
    };
    const estimator = {
      estimate: jest.fn().mockResolvedValue(unavailable),
      geocodeAddress: jest.fn().mockResolvedValue(null),
    };
    const { realtime, push, shop, now } = makeDeps();
    const service = new RecordsService(prisma as never, realtime as never, push as never, estimator as never, shop as never);
    (service as any).now = now;

    const result = await service.updateDetails('1', {
      address: 'Rua Nova Inexistente',
      pets: ['Rex'],
      observations: null,
      paymentStatus: 'pago',
      outstandingAmount: null,
      deliveryFeeAmount: null,
      pickupDate: new Date('2026-12-10T00:00:00.000Z'),
      pickupTime: '16:15',
    });

    expect(prisma.petRecord.updateMany).toHaveBeenCalledWith({
      where: { id: '1', shopId: 'shop-1' },
      data: expect.objectContaining({
        address: 'Rua Nova Inexistente',
        latitude: null,
        longitude: null,
        geocodedAt: null,
        geocodeFailedAt: now(),
      }),
    });
    expect(result.latitude).toBeNull();
    expect(result.longitude).toBeNull();
    expect(result.mapLocationStatus).toBe('not_found');
    expect(result).not.toHaveProperty('geocodeFailedAt');
  });

  it('does not recalculate estimate when address is unchanged (trimmed comparison)', async () => {
    const date = new Date('2026-12-03T21:00:00.000Z');
    const existing = { id: '1', shopId: 'shop-1', address: 'Rua Antiga', pickupStatus: 'pendente', returnStatus: 'pendente', estimatedDistanceKm: 7, estimatedDurationMin: 10, estimatedOriginAddress: 'Loja PetRoute', estimatedProvider: 'osrm-nominatim' };
    const updated = { ...existing, tutor: 'Ana', pets: ['Rex'], pickupDate: new Date('2026-12-10T00:00:00.000Z'), pickupTime: '16:15', observations: null, paymentStatus: 'pago', outstandingAmount: null, createdAt: date };
    const prisma = { petRecord: { findFirst: jest.fn().mockResolvedValue(existing), updateMany: jest.fn().mockResolvedValue({ count: 1 }), update: jest.fn().mockResolvedValue(updated) } };
    const estimator = { estimate: jest.fn() };
    const { realtime, push, shop } = makeDeps();
    const service = new RecordsService(prisma as never, realtime as never, push as never, estimator as never, shop as never);

    const result = await service.updateDetails('1', { address: 'Rua Antiga', pets: ['Rex'], observations: null, paymentStatus: 'pago', outstandingAmount: null, deliveryFeeAmount: null, pickupDate: new Date('2026-12-10T00:00:00.000Z'), pickupTime: '16:15' });

    expect(estimator.estimate).not.toHaveBeenCalled();
    expect(prisma.petRecord.updateMany).toHaveBeenCalledWith({
      where: { id: '1', shopId: 'shop-1' },
      data: {
        address: 'Rua Antiga',
        pets: ['Rex'],
        observations: null,
        paymentStatus: 'pago',
        outstandingAmount: null,
        deliveryFeeAmount: null,
        pickupDate: new Date('2026-12-10T00:00:00.000Z'),
        pickupTime: '16:15',
      },
    });
    expect(result.estimatedRoundTripDistanceKm).toBe(14);
    expect(result.estimatedRoundTripDurationMin).toBe(20);
  });

  it('retries estimate and coords when unavailable record gets only a CEP added (same address)', async () => {
    const date = new Date('2026-12-03T21:00:00.000Z');
    const existing = {
      id: '1',
      shopId: 'shop-1',
      address: 'Rua Águias, 40 - Jardim Algarve, Alvorada',
      cep: null as string | null,
      pickupStatus: 'pendente',
      returnStatus: 'pendente',
      estimatedDistanceKm: null,
      estimatedDurationMin: null,
      estimatedOriginAddress: 'Loja PetRoute',
      estimatedProvider: 'unavailable',
      latitude: null,
      longitude: null,
      geocodedAt: null,
    };
    const estimate = {
      estimatedDistanceKm: 9.5,
      estimatedDurationMin: 18,
      estimatedRoundTripDistanceKm: 19,
      estimatedRoundTripDurationMin: 36,
      estimatedOriginAddress: 'Loja PetRoute',
      estimatedProvider: 'osrm-nominatim' as const,
    };
    const prisma = {
      petRecord: {
        findFirst: jest.fn().mockResolvedValue(existing),
        updateMany: jest.fn().mockResolvedValue({ count: 1 }),
      },
    };
    const estimator = {
      estimate: jest.fn().mockResolvedValue(estimate),
      geocodeAddress: jest.fn().mockResolvedValue({ latitude: -30.0356, longitude: -51.0771 }),
    };
    const { realtime, push, shop, now } = makeDeps();
    const service = new RecordsService(prisma as never, realtime as never, push as never, estimator as never, shop as never);
    (service as any).now = now;

    const result = await service.updateDetails('1', {
      address: 'Rua Águias, 40 - Jardim Algarve, Alvorada',
      cep: '94858570',
      pets: ['Rex'],
      observations: null,
      paymentStatus: 'pago',
      outstandingAmount: null,
      deliveryFeeAmount: null,
      pickupDate: new Date('2026-12-10T00:00:00.000Z'),
      pickupTime: '16:15',
    });

    expect(estimator.geocodeAddress).toHaveBeenCalledWith(
      'Rua Águias, 40 - Jardim Algarve, Alvorada',
      expect.any(Object),
    );
    expect(estimator.estimate).toHaveBeenCalledWith(
      'Rua Águias, 40 - Jardim Algarve, Alvorada',
      'Rua Exemplo, 100 - Centro, Porto Alegre',
      expect.any(Object),
    );
    expect(prisma.petRecord.updateMany).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({
        cep: '94858570',
        address: 'Rua Águias, 40 - Jardim Algarve, Alvorada',
        estimatedDistanceKm: 9.5,
        estimatedDurationMin: 18,
        estimatedProvider: 'osrm-nominatim',
        latitude: -30.0356,
        longitude: -51.0771,
      }),
    }));
    expect(result.estimatedRoundTripDistanceKm).toBe(19);
    expect(result.cep).toBe('94858570');
  });

  it('persists null estimate when address changes but estimator is unavailable (no failure)', async () => {
    const date = new Date('2026-12-03T21:00:00.000Z');
    const existing = { id: '1', shopId: 'shop-1', address: 'Rua Antiga', pickupStatus: 'pendente', returnStatus: 'pendente', estimatedDistanceKm: 7, estimatedDurationMin: 10, estimatedOriginAddress: 'Loja PetRoute', estimatedProvider: 'osrm-nominatim' };
    const unavailable = { estimatedDistanceKm: null, estimatedDurationMin: null, estimatedRoundTripDistanceKm: null, estimatedRoundTripDurationMin: null, estimatedOriginAddress: 'Loja PetRoute', estimatedProvider: 'unavailable' as const };
    const updated = { id: '1', shopId: 'shop-1', tutor: 'Ana', address: 'Rua Nova', pets: ['Rex'], pickupDate: new Date('2026-12-10T00:00:00.000Z'), pickupTime: '16:15', observations: null, paymentStatus: 'pago', outstandingAmount: null, estimatedDistanceKm: null, estimatedDurationMin: null, estimatedOriginAddress: 'Loja PetRoute', estimatedProvider: 'unavailable', createdAt: date, pickupStatus: 'pendente', returnStatus: 'pendente' };
    const prisma = { petRecord: { findFirst: jest.fn().mockResolvedValue(existing), updateMany: jest.fn().mockResolvedValue({ count: 1 }), update: jest.fn().mockResolvedValue(updated) } };
    const estimator = {
      estimate: jest.fn().mockResolvedValue(unavailable),
      geocodeAddress: jest.fn().mockResolvedValue(null),
    };
    const { realtime, push, shop } = makeDeps();
    const service = new RecordsService(prisma as never, realtime as never, push as never, estimator as never, shop as never);

    const result = await service.updateDetails('1', { address: 'Rua Nova', pets: ['Rex'], observations: null, paymentStatus: 'pago', outstandingAmount: null, deliveryFeeAmount: null, pickupDate: new Date('2026-12-10T00:00:00.000Z'), pickupTime: '16:15' });

    expect(estimator.estimate).toHaveBeenCalledWith(
      'Rua Nova',
      'Rua Exemplo, 100 - Centro, Porto Alegre',
      expect.any(Object),
    );
    expect(prisma.petRecord.updateMany).toHaveBeenCalledWith(expect.objectContaining({
      where: { id: '1', shopId: 'shop-1' },
      data: expect.objectContaining({
        address: 'Rua Nova',
        estimatedDistanceKm: null,
        estimatedDurationMin: null,
        estimatedProvider: 'unavailable',
        latitude: null,
        longitude: null,
        geocodeFailedAt: expect.any(Date),
      }),
    }));
    expect(result.estimatedRoundTripDistanceKm).toBeNull();
    expect(result.estimatedRoundTripDurationMin).toBeNull();
  });

  it('adds completed true after both statuses are concluded by forward transitions', async () => {
    const date = new Date('2026-12-03T21:00:00.000Z');
    const record = { id: '1', shopId: 'shop-1', tutor: 'Ana', address: 'Rua', pets: ['Rex'], pickupDate: new Date('2026-12-03T00:00:00.000Z'), pickupTime: '14:30', observations: null, paymentStatus: 'pago', outstandingAmount: null, estimatedDistanceKm: null, estimatedDurationMin: null, estimatedOriginAddress: null, estimatedProvider: null, createdAt: date, pickupStatus: 'coletado', returnStatus: 'entregue' };
    const prisma = {
      petRecord: {
        findFirst: jest.fn().mockResolvedValue({ id: '1', shopId: 'shop-1', pickupStatus: 'a_caminho', returnStatus: 'a_caminho' }),
        updateMany: jest.fn().mockResolvedValue({ count: 1 }), update: jest.fn().mockResolvedValue(record),
      },
    };
    const { realtime, push, estimator, shop, now } = makeDeps();
    const service = new RecordsService(prisma as never, realtime as never, push as never, estimator as never, shop as never);
    (service as any).now = now;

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
        findFirst: jest.fn().mockResolvedValue({ id: '1', shopId: 'shop-1', pickupStatus, returnStatus }),
        update: jest.fn(),
      },
    };
    const { realtime, push, estimator, shop, now } = makeDeps();
    const service = new RecordsService(prisma as never, realtime as never, push as never, estimator as never, shop as never);
    (service as any).now = now;

    await expect(service.updateStatus('1', patch)).rejects.toMatchObject({ status: 422 });
    expect(prisma.petRecord.update).not.toHaveBeenCalled();
  });

  it('hard deletes an existing record', async () => {
    const prisma = { petRecord: { findFirst: jest.fn().mockResolvedValue({ id: '1' }), deleteMany: jest.fn().mockResolvedValue({ count: 1 }) } };
    const { realtime, push, estimator, shop, now } = makeDeps();
    const service = new RecordsService(prisma as never, realtime as never, push as never, estimator as never, shop as never);
    (service as any).now = now;

    await expect(service.delete('1')).resolves.toBeUndefined();
    expect(prisma.petRecord.deleteMany).toHaveBeenCalledWith({ where: { id: '1', shopId: 'shop-1' } });
  });

  it('returns 404 when deleting a record that does not exist', async () => {
    const prisma = { petRecord: { findFirst: jest.fn().mockResolvedValue(null), deleteMany: jest.fn() } };
    const { realtime, push, estimator, shop, now } = makeDeps();
    const service = new RecordsService(prisma as never, realtime as never, push as never, estimator as never, shop as never);
    (service as any).now = now;

    await expect(service.delete('missing')).rejects.toMatchObject({
      status: 404,
      response: { error: { code: 'NOT_FOUND', message: 'Cadastro não encontrado.' } },
    });
  });

  it('moves eligible collected records to em_servico when returning is disabled', async () => {
    const prisma = {
      appState: { upsert: jest.fn().mockResolvedValue({ id: 'st-1', shopId: 'shop-1', returningToStore: false }) },
      petRecord: { updateMany: jest.fn().mockResolvedValue({ count: 2 }) },
    };
    const { realtime, push, estimator, shop, now } = makeDeps();
    const service = new RecordsService(prisma as never, realtime as never, push as never, estimator as never, shop as never);
    (service as any).now = now;
    await expect(service.setState(false)).resolves.toBe(false);
    expect(prisma.appState.upsert).toHaveBeenCalledWith({
      where: { shopId: 'shop-1' },
      update: { returningToStore: false },
      create: { shopId: 'shop-1', returningToStore: false },
    });
    expect(prisma.petRecord.updateMany).toHaveBeenCalledWith({
      where: { shopId: 'shop-1', pickupStatus: 'coletado', returnStatus: 'pendente' },
      data: { serviceStatus: 'em_servico' },
    });
  });

  it('does not change records when returning is enabled', async () => {
    const prisma = {
      appState: { upsert: jest.fn().mockResolvedValue({ id: 'st-1', shopId: 'shop-1', returningToStore: true }) },
      petRecord: { updateMany: jest.fn() },
    };
    const { realtime, push, estimator, shop, now } = makeDeps();
    const service = new RecordsService(prisma as never, realtime as never, push as never, estimator as never, shop as never);
    (service as any).now = now;
    await expect(service.setState(true)).resolves.toBe(true);
    expect(prisma.petRecord.updateMany).not.toHaveBeenCalled();
  });

  it('clears em_servico when return starts', async () => {
    const record = { id: '1', shopId: 'shop-1', pickupStatus: 'coletado', returnStatus: 'a_caminho', serviceStatus: null, address: 'Rua', tutor: 'Ana', pets: ['Rex'], pickupDate: new Date('2026-12-03T00:00:00.000Z'), pickupTime: '14:30', observations: null, paymentStatus: 'pago', outstandingAmount: null, createdAt: new Date('2026-12-03T21:00:00.000Z') };
    const prisma = {
      petRecord: {
        findFirst: jest.fn().mockResolvedValue({ id: '1', shopId: 'shop-1', pickupStatus: 'coletado', returnStatus: 'pendente', serviceStatus: 'em_servico' }),
        updateMany: jest.fn().mockResolvedValue({ count: 1 }), update: jest.fn().mockResolvedValue(record),
      },
    };
    const { realtime, push, estimator, shop, now } = makeDeps();
    const service = new RecordsService(prisma as never, realtime as never, push as never, estimator as never, shop as never);
    (service as any).now = now;
    await expect(service.updateStatus('1', { returnStatus: 'a_caminho' })).resolves.toMatchObject({ returnStatus: 'a_caminho', serviceStatus: null });
    expect(prisma.petRecord.updateMany).toHaveBeenCalledWith({
      where: { id: '1', shopId: 'shop-1' },
      data: { returnStatus: 'a_caminho', serviceStatus: null, returnReadyAt: null },
    });
  });

  it('allows the next forward status only', async () => {
    const date = new Date('2026-12-03T21:00:00.000Z');
    const record = { id: '1', shopId: 'shop-1', pickupStatus: 'a_caminho', returnStatus: 'pendente', address: 'Rua', tutor: 'Ana', pets: ['Rex'], pickupDate: date, pickupTime: '14:30', observations: null, paymentStatus: 'pago', outstandingAmount: null, estimatedDistanceKm: null, estimatedDurationMin: null, estimatedOriginAddress: null, estimatedProvider: null, createdAt: date };
    const prisma = {
      petRecord: {
        findFirst: jest.fn().mockResolvedValue({ id: '1', shopId: 'shop-1', pickupStatus: 'pendente', returnStatus: 'pendente' }),
        updateMany: jest.fn().mockResolvedValue({ count: 1 }), update: jest.fn().mockResolvedValue(record),
      },
    };
    const { realtime, push, estimator, shop, now } = makeDeps();
    const service = new RecordsService(prisma as never, realtime as never, push as never, estimator as never, shop as never);
    (service as any).now = now;

    await expect(service.updateStatus('1', { pickupStatus: 'a_caminho' })).resolves.toMatchObject({ pickupStatus: 'a_caminho' });
  });

  it('calculates and persists pickup estimate on create, returning round-trip fields', async () => {
    const estimate = { estimatedDistanceKm: 12.3, estimatedDurationMin: 25, estimatedRoundTripDistanceKm: 24.6, estimatedRoundTripDurationMin: 50, estimatedOriginAddress: 'Loja PetRoute', estimatedProvider: 'osrm-nominatim' as const };
    const created = { id: 'r1', shopId: 'shop-1', tutor: 'Ana', address: 'Rua A', pets: ['Rex'], pickupDate: new Date('2026-12-03T00:00:00.000Z'), pickupTime: '14:30', observations: null, paymentStatus: 'pendente', outstandingAmount: 25, estimatedDistanceKm: 12.3, estimatedDurationMin: 25, estimatedOriginAddress: 'Loja PetRoute', estimatedProvider: 'osrm-nominatim', createdAt: new Date('2026-12-03T21:00:00.000Z'), pickupStatus: 'pendente', returnStatus: 'pendente', serviceStatus: null };
    const prisma = { petRecord: { create: jest.fn().mockResolvedValue(created) }, appState: {}, deliveryFeeTier: { findMany: jest.fn().mockResolvedValue([]) } };
    const { realtime, push, shop, now } = makeDeps({ now: () => new Date('2026-12-03T12:00:00.000Z') });
    const estimator = {
      estimate: jest.fn().mockResolvedValue(estimate),
      geocodeAddress: jest.fn().mockResolvedValue(null),
    };
    const service = new RecordsService(prisma as never, realtime as never, push as never, estimator as never, shop as never);
    (service as any).now = now;

    const result = await service.create({ tutor: 'Ana', address: 'Rua A', pets: ['Rex'], pickupDate: new Date('2026-12-03T00:00:00.000Z'), pickupTime: '14:30', observations: null, paymentStatus: 'pendente', outstandingAmount: 25 } as never);

    expect(estimator.estimate).toHaveBeenCalledWith(
      'Rua A',
      'Rua Exemplo, 100 - Centro, Porto Alegre',
      expect.any(Object),
    );
    expect(prisma.petRecord.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        address: 'Rua A',
        pickupStatus: 'pendente',
        returnStatus: 'pendente',
        estimatedDistanceKm: 12.3,
        estimatedDurationMin: 25,
        estimatedOriginAddress: 'Loja PetRoute',
        estimatedProvider: 'osrm-nominatim',
      }),
    });
    expect(result.estimatedRoundTripDistanceKm).toBe(24.6);
    expect(result.estimatedRoundTripDurationMin).toBe(50);
    expect(result).not.toHaveProperty('estimatedDistanceKm');
    expect(result).not.toHaveProperty('estimatedProvider');
  });

  it('creates record with null estimate when estimator is unavailable (no failure)', async () => {
    const unavailable = { estimatedDistanceKm: null, estimatedDurationMin: null, estimatedRoundTripDistanceKm: null, estimatedRoundTripDurationMin: null, estimatedOriginAddress: 'Loja PetRoute', estimatedProvider: 'unavailable' as const };
    const created = { id: 'r1', shopId: 'shop-1', tutor: 'Ana', address: 'Rua A', pets: ['Rex'], pickupDate: new Date('2026-12-03T00:00:00.000Z'), pickupTime: '14:30', observations: null, paymentStatus: 'pendente', outstandingAmount: 25, estimatedDistanceKm: null, estimatedDurationMin: null, estimatedOriginAddress: 'Loja PetRoute', estimatedProvider: 'unavailable', createdAt: new Date('2026-12-03T21:00:00.000Z'), pickupStatus: 'pendente', returnStatus: 'pendente', serviceStatus: null };
    const prisma = { petRecord: { create: jest.fn().mockResolvedValue(created) }, appState: {}, deliveryFeeTier: { findMany: jest.fn().mockResolvedValue([]) } };
    const { realtime, push, shop, now } = makeDeps({ now: () => new Date('2026-12-03T12:00:00.000Z') });
    const estimator = {
      estimate: jest.fn().mockResolvedValue(unavailable),
      geocodeAddress: jest.fn().mockResolvedValue(null),
    };
    const service = new RecordsService(prisma as never, realtime as never, push as never, estimator as never, shop as never);
    (service as any).now = now;

    const result = await service.create({ tutor: 'Ana', address: 'Rua A', pets: ['Rex'], pickupDate: new Date('2026-12-03T00:00:00.000Z'), pickupTime: '14:30', observations: null, paymentStatus: 'pendente', outstandingAmount: 25 } as never);

    expect(estimator.estimate).toHaveBeenCalledWith(
      'Rua A',
      'Rua Exemplo, 100 - Centro, Porto Alegre',
      expect.any(Object),
    );
    expect(prisma.petRecord.create).toHaveBeenCalled();
    expect(result.estimatedRoundTripDistanceKm).toBeNull();
    expect(result.estimatedRoundTripDurationMin).toBeNull();
  });

  it('emits pet.created realtime event and push after creating a record when pickupDate is today', async () => {
    const created = { id: 'r1', tutor: 'Ana', address: 'Rua A', pets: ['Rex'], pickupDate: new Date('2026-12-03T00:00:00.000Z'), pickupTime: '14:30', observations: null, paymentStatus: 'pendente', outstandingAmount: 25, estimatedDistanceKm: null, estimatedDurationMin: null, estimatedOriginAddress: null, estimatedProvider: null, createdAt: new Date('2026-12-03T21:00:00.000Z'), pickupStatus: 'pendente', returnStatus: 'pendente', serviceStatus: null };
    const prisma = { petRecord: { create: jest.fn().mockResolvedValue(created) }, appState: {}, deliveryFeeTier: { findMany: jest.fn().mockResolvedValue([]) } };
    // 09:00 BRT on 2026-12-03 == 12:00:00Z (business "today" is 2026-12-03)
    const { realtime, push, estimator, shop, now } = makeDeps({ now: () => new Date('2026-12-03T12:00:00.000Z') });
    const service = new RecordsService(prisma as never, realtime as never, push as never, estimator as never, shop as never);
    (service as any).now = now;

    await service.create({ tutor: 'Ana', address: 'Rua A', pets: ['Rex'], pickupDate: new Date('2026-12-03T00:00:00.000Z'), pickupTime: '14:30', observations: null, paymentStatus: 'pendente', outstandingAmount: 25 } as never);

    expect(realtime.emitToRoles).toHaveBeenCalledWith(['driver', 'reception'], 'pet.created', expect.objectContaining({
      recordId: 'r1',
      tutor: 'Ana',
      pets: ['Rex'],
      pickupDate: '2026-12-03',
      pickupTime: '14:30',
      address: 'Rua A',
    }), 'shop-1');
    expect(push.sendToDrivers).toHaveBeenCalledWith(expect.objectContaining({
      title: 'Novo pet na agenda',
      body: 'Tutor: Ana — Pets: Rex',
      data: { event: 'pet.created', eventId: 'evt-1', recordId: 'r1' },
    }), 'shop-1');
  });

  it('emits pet.created but skips push when pickupDate is in the future', async () => {
    const created = { id: 'r2', tutor: 'Bia', address: 'Rua B', pets: ['Luna'], pickupDate: new Date('2026-12-04T00:00:00.000Z'), pickupTime: '09:00', observations: null, paymentStatus: 'pendente', outstandingAmount: null, estimatedDistanceKm: null, estimatedDurationMin: null, estimatedOriginAddress: null, estimatedProvider: null, createdAt: new Date('2026-12-03T21:00:00.000Z'), pickupStatus: 'pendente', returnStatus: 'pendente', serviceStatus: null };
    const prisma = { petRecord: { create: jest.fn().mockResolvedValue(created) }, appState: {}, deliveryFeeTier: { findMany: jest.fn().mockResolvedValue([]) } };
    // business "today" is 2026-12-03 in Sao_Paulo
    const { realtime, push, estimator, shop, now } = makeDeps({ now: () => new Date('2026-12-03T12:00:00.000Z') });
    const service = new RecordsService(prisma as never, realtime as never, push as never, estimator as never, shop as never);
    (service as any).now = now;

    await service.create({ tutor: 'Bia', address: 'Rua B', pets: ['Luna'], pickupDate: new Date('2026-12-04T00:00:00.000Z'), pickupTime: '09:00', observations: null, paymentStatus: 'pendente', outstandingAmount: null } as never);

    expect(realtime.emitToRoles).toHaveBeenCalledWith(['driver', 'reception'], 'pet.created', expect.objectContaining({ recordId: 'r2', pickupDate: '2026-12-04' }), 'shop-1');
    expect(push.sendToDrivers).not.toHaveBeenCalled();
  });

  it('skips push for pet.created when pickupDate is in the past (strict equality)', async () => {
    const created = { id: 'r3', shopId: 'shop-1', tutor: 'Caio', address: 'Rua C', pets: ['Bob'], pickupDate: new Date('2026-12-02T00:00:00.000Z'), pickupTime: '08:00', observations: null, paymentStatus: 'pendente', outstandingAmount: null, estimatedDistanceKm: null, estimatedDurationMin: null, estimatedOriginAddress: null, estimatedProvider: null, createdAt: new Date('2026-12-03T21:00:00.000Z'), pickupStatus: 'pendente', returnStatus: 'pendente', serviceStatus: null };
    const prisma = { petRecord: { create: jest.fn().mockResolvedValue(created) }, appState: {}, deliveryFeeTier: { findMany: jest.fn().mockResolvedValue([]) } };
    const { realtime, push, estimator, shop, now } = makeDeps({ now: () => new Date('2026-12-03T12:00:00.000Z') });
    const service = new RecordsService(prisma as never, realtime as never, push as never, estimator as never, shop as never);
    (service as any).now = now;

    await service.create({ tutor: 'Caio', address: 'Rua C', pets: ['Bob'], pickupDate: new Date('2026-12-02T00:00:00.000Z'), pickupTime: '08:00', observations: null, paymentStatus: 'pendente', outstandingAmount: null } as never);

    expect(realtime.emitToRoles).toHaveBeenCalledWith(['driver', 'reception'], 'pet.created', expect.objectContaining({ recordId: 'r3', pickupDate: '2026-12-02' }), 'shop-1');
    expect(push.sendToDrivers).not.toHaveBeenCalled();
  });

  it('uses America/Sao_Paulo business date for pet.created push decision (avoids UTC midnight bug)', async () => {
    const created = { id: 'r4', shopId: 'shop-1', tutor: 'Duda', address: 'Rua D', pets: ['Nina'], pickupDate: new Date('2026-12-03T00:00:00.000Z'), pickupTime: '07:00', observations: null, paymentStatus: 'pendente', outstandingAmount: null, estimatedDistanceKm: null, estimatedDurationMin: null, estimatedOriginAddress: null, estimatedProvider: null, createdAt: new Date('2026-12-03T21:00:00.000Z'), pickupStatus: 'pendente', returnStatus: 'pendente', serviceStatus: null };
    const prisma = { petRecord: { create: jest.fn().mockResolvedValue(created) }, appState: {}, deliveryFeeTier: { findMany: jest.fn().mockResolvedValue([]) } };
    // 2026-12-04T02:30:00Z is still 2026-12-03 23:30:00 in America/Sao_Paulo, so push MUST be sent.
    const { realtime, push, estimator, shop, now } = makeDeps({ now: () => new Date('2026-12-04T02:30:00.000Z') });
    const service = new RecordsService(prisma as never, realtime as never, push as never, estimator as never, shop as never);
    (service as any).now = now;

    await service.create({ tutor: 'Duda', address: 'Rua D', pets: ['Nina'], pickupDate: new Date('2026-12-03T00:00:00.000Z'), pickupTime: '07:00', observations: null, paymentStatus: 'pendente', outstandingAmount: null } as never);

    expect(realtime.emitToRoles).toHaveBeenCalledWith(['driver', 'reception'], 'pet.created', expect.objectContaining({ recordId: 'r4' }), 'shop-1');
    expect(push.sendToDrivers).toHaveBeenCalledTimes(1);
  });

  it('persists returnReadyAt on notify without setting returnStatus a_caminho', async () => {
    const record = {
      id: 'r1',
      shopId: 'shop-1',
      tutor: 'Ana',
      address: 'Rua A',
      pets: ['Rex'],
      pickupDate: new Date('2026-12-03T00:00:00.000Z'),
      pickupTime: '14:30',
      observations: null,
      paymentStatus: 'pago',
      outstandingAmount: null,
      estimatedDistanceKm: null,
      estimatedDurationMin: null,
      estimatedOriginAddress: null,
      estimatedProvider: null,
      createdAt: new Date('2026-12-03T21:00:00.000Z'),
      pickupStatus: 'coletado',
      returnStatus: 'pendente',
      serviceStatus: 'em_servico',
      returnReadyAt: null,
    };
    const updateMany = jest.fn().mockResolvedValue({ count: 1 });
    const prisma = { petRecord: { findFirst: jest.fn().mockResolvedValue(record), updateMany }, appState: {} };
    const { realtime, push, estimator, shop, now } = makeDeps();
    const service = new RecordsService(prisma as never, realtime as never, push as never, estimator as never, shop as never);
    (service as any).now = now;

    const result = await service.notifyReturnReady('r1');
    expect(result).toMatchObject({ ok: true, eventId: 'evt-1' });
    expect(result.record?.returnReadyAt).toBe(now().toISOString());
    expect(result.record?.returnStatus).toBe('pendente');
    expect(updateMany).toHaveBeenCalledWith({
      where: expect.objectContaining({
        id: 'r1',
        pickupStatus: 'coletado',
        returnStatus: 'pendente',
        returnReadyAt: null,
      }),
      data: { returnReadyAt: now() },
    });
    expect(realtime.emitToRoles).toHaveBeenCalledWith(
      ['driver', 'reception'],
      'pet.return.ready',
      expect.objectContaining({ recordId: 'r1' }),
      'shop-1',
    );
    expect(realtime.emitToRoles).toHaveBeenCalledWith(
      ['driver', 'reception'],
      'records.changed',
      expect.objectContaining({ reason: 'status', recordId: 'r1' }),
      'shop-1',
    );
    expect(push.sendToDrivers).toHaveBeenCalledWith(expect.objectContaining({
      title: 'Pet pronto para retorno',
      data: expect.objectContaining({ event: 'pet.return.ready', recordId: 'r1' }),
    }), 'shop-1');
  });

  it('notify return ready is idempotent when returnReadyAt already set', async () => {
    const readyAt = new Date('2026-12-03T15:00:00.000Z');
    const record = {
      id: 'r1',
      shopId: 'shop-1',
      tutor: 'Ana',
      address: 'Rua A',
      pets: ['Rex'],
      pickupDate: new Date('2026-12-03T00:00:00.000Z'),
      pickupTime: '14:30',
      observations: null,
      paymentStatus: 'pago',
      outstandingAmount: null,
      createdAt: new Date('2026-12-03T21:00:00.000Z'),
      pickupStatus: 'coletado',
      returnStatus: 'pendente',
      serviceStatus: 'em_servico',
      returnReadyAt: readyAt,
    };
    const updateMany = jest.fn();
    const prisma = { petRecord: { findFirst: jest.fn().mockResolvedValue(record), updateMany }, appState: {} };
    const { realtime, push, estimator, shop, now } = makeDeps();
    const service = new RecordsService(prisma as never, realtime as never, push as never, estimator as never, shop as never);
    (service as any).now = now;

    const result = await service.notifyReturnReady('r1');
    expect(updateMany).not.toHaveBeenCalled();
    expect(result.record?.returnReadyAt).toBe(readyAt.toISOString());
    expect(realtime.emitToRoles).toHaveBeenCalledWith(
      ['driver', 'reception'],
      'pet.return.ready',
      expect.any(Object),
      'shop-1',
    );
  });

  it('rejects notify when pickup is not coletado', async () => {
    const record = {
      id: 'r1',
      shopId: 'shop-1',
      pickupStatus: 'a_caminho',
      returnStatus: 'pendente',
      returnReadyAt: null,
    };
    const prisma = { petRecord: { findFirst: jest.fn().mockResolvedValue(record), updateMany: jest.fn() }, appState: {} };
    const { realtime, push, estimator, shop, now } = makeDeps();
    const service = new RecordsService(prisma as never, realtime as never, push as never, estimator as never, shop as never);
    (service as any).now = now;

    await expect(service.notifyReturnReady('r1')).rejects.toMatchObject({ status: 422 });
    expect(prisma.petRecord.updateMany).not.toHaveBeenCalled();
    expect(realtime.emitToRoles).not.toHaveBeenCalled();
  });

  it('clears returnReadyAt when return starts (a_caminho)', async () => {
    const existing = {
      id: '1',
      shopId: 'shop-1',
      pickupStatus: 'coletado',
      returnStatus: 'pendente',
      serviceStatus: 'em_servico',
      returnReadyAt: new Date('2026-12-03T15:00:00.000Z'),
    };
    const prisma = {
      petRecord: {
        findFirst: jest.fn().mockResolvedValue(existing),
        updateMany: jest.fn().mockResolvedValue({ count: 1 }),
      },
    };
    const { realtime, push, estimator, shop } = makeDeps();
    const service = new RecordsService(prisma as never, realtime as never, push as never, estimator as never, shop as never);

    const result = await service.updateStatus('1', { returnStatus: 'a_caminho' });
    expect(prisma.petRecord.updateMany).toHaveBeenCalledWith({
      where: { id: '1', shopId: 'shop-1' },
      data: expect.objectContaining({
        returnStatus: 'a_caminho',
        serviceStatus: null,
        returnReadyAt: null,
      }),
    });
    expect(result.returnReadyAt).toBeNull();
  });

  it('returns 404 when notifying return ready for missing record', async () => {
    const prisma = { petRecord: { findFirst: jest.fn().mockResolvedValue(null) }, appState: {} };
    const { realtime, push, estimator, shop, now } = makeDeps();
    const service = new RecordsService(prisma as never, realtime as never, push as never, estimator as never, shop as never);
    (service as any).now = now;

    await expect(service.notifyReturnReady('missing')).rejects.toMatchObject({
      status: 404,
      response: { error: { code: 'NOT_FOUND', message: 'Cadastro não encontrado.' } },
    });
    expect(realtime.emitToRoles).not.toHaveBeenCalled();
  });

  it('rejects notify return ready for completed record', async () => {
    const record = {
      id: 'r1',
      shopId: 'shop-1',
      tutor: 'Ana',
      address: 'Rua A',
      pets: ['Rex'],
      pickupDate: new Date('2026-12-03T00:00:00.000Z'),
      pickupTime: '14:30',
      observations: null,
      paymentStatus: 'pago',
      outstandingAmount: null,
      estimatedDistanceKm: null,
      estimatedDurationMin: null,
      estimatedOriginAddress: null,
      estimatedProvider: null,
      createdAt: new Date('2026-12-03T21:00:00.000Z'),
      pickupStatus: 'coletado',
      returnStatus: 'entregue',
      serviceStatus: null,
      returnReadyAt: null,
    };
    const prisma = { petRecord: { findFirst: jest.fn().mockResolvedValue(record), updateMany: jest.fn() }, appState: {} };
    const { realtime, push, estimator, shop, now } = makeDeps();
    const service = new RecordsService(prisma as never, realtime as never, push as never, estimator as never, shop as never);
    (service as any).now = now;

    await expect(service.notifyReturnReady('r1')).rejects.toMatchObject({ status: 422 });
    expect(realtime.emitToRoles).not.toHaveBeenCalled();
  });

  it('emits records.changed (created) in addition to pet.created on create', async () => {
    const created = { id: 'r1', tutor: 'Ana', address: 'Rua A', pets: ['Rex'], pickupDate: new Date('2026-12-03T00:00:00.000Z'), pickupTime: '14:30', observations: null, paymentStatus: 'pendente', outstandingAmount: 25, estimatedDistanceKm: null, estimatedDurationMin: null, estimatedOriginAddress: null, estimatedProvider: null, createdAt: new Date('2026-12-03T21:00:00.000Z'), pickupStatus: 'pendente', returnStatus: 'pendente', serviceStatus: null };
    const prisma = { petRecord: { create: jest.fn().mockResolvedValue(created) }, appState: {}, deliveryFeeTier: { findMany: jest.fn().mockResolvedValue([]) } };
    const { realtime, push, estimator, shop, now } = makeDeps({ now: () => new Date('2026-12-03T12:00:00.000Z') });
    const service = new RecordsService(prisma as never, realtime as never, push as never, estimator as never, shop as never);
    (service as any).now = now;

    await service.create({ tutor: 'Ana', address: 'Rua A', pets: ['Rex'], pickupDate: new Date('2026-12-03T00:00:00.000Z'), pickupTime: '14:30', observations: null, paymentStatus: 'pendente', outstandingAmount: 25 } as never);

    expect(realtime.emitToRoles).toHaveBeenCalledWith(['driver', 'reception'], 'records.changed', { reason: 'created', recordId: 'r1' }, 'shop-1');
  });

  it('emits records.changed (updated) on updateDetails', async () => {
    const date = new Date('2026-12-03T21:00:00.000Z');
    const existing = { id: '1', address: 'Rua Antiga', pickupStatus: 'pendente', returnStatus: 'pendente' };
    const updated = { id: '1', tutor: 'Ana', address: 'Rua Antiga', pets: ['Rex'], pickupDate: new Date('2026-12-10T00:00:00.000Z'), pickupTime: '16:15', observations: null, paymentStatus: 'pago', outstandingAmount: null, estimatedDistanceKm: null, estimatedDurationMin: null, estimatedOriginAddress: null, estimatedProvider: null, createdAt: date, pickupStatus: 'pendente', returnStatus: 'pendente' };
    const prisma = { petRecord: { findFirst: jest.fn().mockResolvedValue(existing), updateMany: jest.fn().mockResolvedValue({ count: 1 }), update: jest.fn().mockResolvedValue(updated) } };
    const { realtime, push, estimator, shop } = makeDeps();
    const service = new RecordsService(prisma as never, realtime as never, push as never, estimator as never, shop as never);

    await service.updateDetails('1', { address: 'Rua Antiga', pets: ['Rex'], observations: null, paymentStatus: 'pago', outstandingAmount: null, deliveryFeeAmount: null, pickupDate: new Date('2026-12-10T00:00:00.000Z'), pickupTime: '16:15' });

    expect(realtime.emitToRoles).toHaveBeenCalledWith(['driver', 'reception'], 'records.changed', { reason: 'updated', recordId: '1' }, 'shop-1');
  });

  it('emits records.changed (status) on updateStatus', async () => {
    const date = new Date('2026-12-03T21:00:00.000Z');
    const record = { id: '1', shopId: 'shop-1', pickupStatus: 'a_caminho', returnStatus: 'pendente', address: 'Rua', tutor: 'Ana', pets: ['Rex'], pickupDate: date, pickupTime: '14:30', observations: null, paymentStatus: 'pago', outstandingAmount: null, estimatedDistanceKm: null, estimatedDurationMin: null, estimatedOriginAddress: null, estimatedProvider: null, createdAt: date };
    const prisma = {
      petRecord: {
        findFirst: jest.fn().mockResolvedValue({ id: '1', shopId: 'shop-1', pickupStatus: 'pendente', returnStatus: 'pendente' }),
        updateMany: jest.fn().mockResolvedValue({ count: 1 }), update: jest.fn().mockResolvedValue(record),
      },
    };
    const { realtime, push, estimator, shop } = makeDeps();
    const service = new RecordsService(prisma as never, realtime as never, push as never, estimator as never, shop as never);

    await service.updateStatus('1', { pickupStatus: 'a_caminho' });

    expect(realtime.emitToRoles).toHaveBeenCalledWith(['driver', 'reception'], 'records.changed', { reason: 'status', recordId: '1' }, 'shop-1');
  });

  it('emits records.changed (deleted) on delete', async () => {
    const prisma = { petRecord: { findFirst: jest.fn().mockResolvedValue({ id: '1' }), deleteMany: jest.fn().mockResolvedValue({ count: 1 }) } };
    const { realtime, push, estimator, shop } = makeDeps();
    const service = new RecordsService(prisma as never, realtime as never, push as never, estimator as never, shop as never);

    await service.delete('1');

    expect(realtime.emitToRoles).toHaveBeenCalledWith(['driver', 'reception'], 'records.changed', { reason: 'deleted', recordId: '1' }, 'shop-1');
  });

  it('emits records.changed (state) on setState', async () => {
    const prisma = {
      appState: { upsert: jest.fn().mockResolvedValue({ id: 'st-1', shopId: 'shop-1', returningToStore: true }) },
      petRecord: { updateMany: jest.fn() },
    };
    const { realtime, push, estimator, shop } = makeDeps();
    const service = new RecordsService(prisma as never, realtime as never, push as never, estimator as never, shop as never);

    await service.setState(true);

    expect(realtime.emitToRoles).toHaveBeenCalledWith(['driver', 'reception'], 'records.changed', { reason: 'state' }, 'shop-1');
  });

  it('uses the actor shopId and ignores a client shopId', async () => {
    const shop = {
      getDefaultShopId: jest.fn(),
      getShopOriginAddress: jest.fn().mockResolvedValue('Rua Exemplo, 100 - Centro, Porto Alegre'),
      getShopOriginCoords: jest.fn().mockResolvedValue(null),
    };
    const prisma = {
      petRecord: {
        findMany: jest.fn().mockResolvedValue([]),
        create: jest.fn().mockImplementation(async ({ data }: { data: { shopId: string } }) => ({
          id: 'r9',
          ...data,
          estimatedDistanceKm: null,
          estimatedDurationMin: null,
          estimatedOriginAddress: null,
          estimatedProvider: null,
          createdAt: new Date('2026-12-03T21:00:00.000Z'),
          pickupStatus: 'pendente',
          returnStatus: 'pendente',
        })),
      },
      appState: { findUnique: jest.fn().mockResolvedValue(null) },
      routePlan: { findUnique: jest.fn().mockResolvedValue(null) },
      deliveryFeeTier: { findMany: jest.fn().mockResolvedValue([]) },
    };
    const { realtime, push, estimator, now } = makeDeps({ shop, prisma, now: () => new Date('2026-12-04T12:00:00.000Z') });
    const service = new RecordsService(prisma as never, realtime as never, push as never, estimator as never, shop as never);
    (service as any).now = now;

    await service.getState('shop-b');
    expect(shop.getDefaultShopId).not.toHaveBeenCalled();
    expect(prisma.petRecord.findMany).toHaveBeenCalledWith({ where: { shopId: 'shop-b' }, orderBy: { createdAt: 'desc' } });
    expect(prisma.appState.findUnique).toHaveBeenCalledWith({ where: { shopId: 'shop-b' } });

    await service.create({
      tutor: 'Ana',
      address: 'Rua',
      pets: ['Rex'],
      pickupDate: new Date('2026-12-04T00:00:00.000Z'),
      pickupTime: '14:30',
      observations: null,
      paymentStatus: 'pendente',
      outstandingAmount: 25,
      shopId: 'shop-evil',
    } as never, 'shop-b');

    expect(prisma.petRecord.create).toHaveBeenCalledWith({
      data: expect.objectContaining({ shopId: 'shop-b', tutor: 'Ana' }),
    });
    expect(prisma.petRecord.create.mock.calls[0][0].data.shopId).toBe('shop-b');
  });

  it('snapshots suggested tier fee onto the card when create omits deliveryFeeAmount', async () => {
    const estimate = {
      estimatedDistanceKm: 5,
      estimatedDurationMin: 12,
      estimatedRoundTripDistanceKm: 10,
      estimatedRoundTripDurationMin: 24,
      estimatedOriginAddress: 'Loja',
      estimatedProvider: 'osrm-nominatim' as const,
    };
    const created = {
      id: 'r-fee',
      shopId: 'shop-1',
      tutor: 'Ana',
      address: 'Rua A',
      pets: ['Rex'],
      pickupDate: new Date('2026-12-03T00:00:00.000Z'),
      pickupTime: '14:30',
      observations: null,
      paymentStatus: 'pago',
      outstandingAmount: null,
      deliveryFeeAmount: 15,
      estimatedDistanceKm: 5,
      estimatedDurationMin: 12,
      estimatedOriginAddress: 'Loja',
      estimatedProvider: 'osrm-nominatim',
      createdAt: new Date('2026-12-03T21:00:00.000Z'),
      pickupStatus: 'pendente',
      returnStatus: 'pendente',
      serviceStatus: null,
    };
    const prisma = {
      petRecord: { create: jest.fn().mockResolvedValue(created) },
      deliveryFeeTier: {
        findMany: jest.fn().mockResolvedValue([
          { minKm: 1, maxKm: 10, feeAmount: 15 },
          { minKm: 10, maxKm: 20, feeAmount: 25 },
        ]),
      },
    };
    const estimator = { estimate: jest.fn().mockResolvedValue(estimate) };
    const { realtime, push, shop, now } = makeDeps({ prisma, now: () => new Date('2026-12-03T12:00:00.000Z') });
    const service = new RecordsService(prisma as never, realtime as never, push as never, estimator as never, shop as never);
    (service as any).now = now;

    const result = await service.create({
      tutor: 'Ana',
      address: 'Rua A',
      cep: null,
      pets: ['Rex'],
      pickupDate: new Date('2026-12-03T00:00:00.000Z'),
      pickupTime: '14:30',
      observations: null,
      paymentStatus: 'pago',
      outstandingAmount: null,
      deliveryFeeAmount: undefined,
    });

    expect(prisma.deliveryFeeTier.findMany).toHaveBeenCalledWith(expect.objectContaining({ where: { shopId: 'shop-1' } }));
    expect(prisma.petRecord.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        deliveryFeeAmount: expect.objectContaining({}), // Prisma.Decimal(15.00)
      }),
    });
    const persistedFee = prisma.petRecord.create.mock.calls[0][0].data.deliveryFeeAmount;
    expect(Number(persistedFee.toString())).toBe(15);
    expect(result.deliveryFeeAmount).toBe(15);
  });

  it('persists explicit delivery fee override on create without reading tier amount as authority', async () => {
    const estimate = {
      estimatedDistanceKm: 5,
      estimatedDurationMin: 12,
      estimatedRoundTripDistanceKm: 10,
      estimatedRoundTripDurationMin: 24,
      estimatedOriginAddress: 'Loja',
      estimatedProvider: 'osrm-nominatim' as const,
    };
    const created = {
      id: 'r-override',
      shopId: 'shop-1',
      tutor: 'Ana',
      address: 'Rua A',
      pets: ['Rex'],
      pickupDate: new Date('2026-12-03T00:00:00.000Z'),
      pickupTime: '14:30',
      observations: null,
      paymentStatus: 'pago',
      outstandingAmount: null,
      deliveryFeeAmount: 42.5,
      estimatedDistanceKm: 5,
      estimatedDurationMin: 12,
      estimatedOriginAddress: 'Loja',
      estimatedProvider: 'osrm-nominatim',
      createdAt: new Date('2026-12-03T21:00:00.000Z'),
      pickupStatus: 'pendente',
      returnStatus: 'pendente',
      serviceStatus: null,
    };
    const prisma = {
      petRecord: { create: jest.fn().mockResolvedValue(created) },
      deliveryFeeTier: { findMany: jest.fn().mockResolvedValue([{ minKm: 1, maxKm: 10, feeAmount: 15 }]) },
    };
    const estimator = { estimate: jest.fn().mockResolvedValue(estimate) };
    const { realtime, push, shop, now } = makeDeps({ prisma, now: () => new Date('2026-12-03T12:00:00.000Z') });
    const service = new RecordsService(prisma as never, realtime as never, push as never, estimator as never, shop as never);
    (service as any).now = now;

    const result = await service.create({
      tutor: 'Ana',
      address: 'Rua A',
      cep: null,
      pets: ['Rex'],
      pickupDate: new Date('2026-12-03T00:00:00.000Z'),
      pickupTime: '14:30',
      observations: null,
      paymentStatus: 'pago',
      outstandingAmount: null,
      deliveryFeeAmount: 42.5,
    });

    expect(prisma.deliveryFeeTier.findMany).not.toHaveBeenCalled();
    const persistedFee = prisma.petRecord.create.mock.calls[0][0].data.deliveryFeeAmount;
    expect(Number(persistedFee.toString())).toBe(42.5);
    expect(result.deliveryFeeAmount).toBe(42.5);
  });

  it('updates delivery fee on details independently of the tier table', async () => {
    const existing = {
      id: '1',
      shopId: 'shop-1',
      address: 'Rua Antiga',
      pickupStatus: 'pendente',
      returnStatus: 'pendente',
      deliveryFeeAmount: 15,
      estimatedDistanceKm: 5,
      estimatedDurationMin: 10,
      estimatedOriginAddress: 'Loja',
      estimatedProvider: 'osrm-nominatim',
    };
    const prisma = {
      petRecord: {
        findFirst: jest.fn().mockResolvedValue(existing),
        updateMany: jest.fn().mockResolvedValue({ count: 1 }),
      },
      deliveryFeeTier: { findMany: jest.fn() },
    };
    const { realtime, push, estimator, shop } = makeDeps({ prisma });
    const service = new RecordsService(prisma as never, realtime as never, push as never, estimator as never, shop as never);

    const result = await service.updateDetails('1', {
      address: 'Rua Antiga',
      pets: ['Rex'],
      observations: null,
      paymentStatus: 'pago',
      outstandingAmount: null,
      deliveryFeeAmount: 33,
      pickupDate: new Date('2026-12-10T00:00:00.000Z'),
      pickupTime: '16:15',
    });

    expect(prisma.deliveryFeeTier.findMany).not.toHaveBeenCalled();
    expect(prisma.petRecord.updateMany).toHaveBeenCalledWith({
      where: { id: '1', shopId: 'shop-1' },
      data: expect.objectContaining({
        deliveryFeeAmount: expect.anything(),
      }),
    });
    const persistedFee = prisma.petRecord.updateMany.mock.calls[0][0].data.deliveryFeeAmount;
    expect(Number(persistedFee.toString())).toBe(33);
    expect(result.deliveryFeeAmount).toBe(33);
  });

  it('does not update delivery fee for a record from another shop', async () => {
    const prisma = {
      petRecord: {
        findFirst: jest.fn().mockResolvedValue(null),
        updateMany: jest.fn(),
      },
    };
    const { realtime, push, estimator, shop } = makeDeps({ prisma });
    const service = new RecordsService(prisma as never, realtime as never, push as never, estimator as never, shop as never);

    await expect(
      service.updateDetails(
        'foreign-id',
        {
          address: 'Rua',
          pets: ['Rex'],
          observations: null,
          paymentStatus: 'pago',
          outstandingAmount: null,
          deliveryFeeAmount: 99,
          pickupDate: new Date('2026-12-10T00:00:00.000Z'),
          pickupTime: '10:00',
        },
        'shop-a',
      ),
    ).rejects.toMatchObject({ status: 404 });
    expect(prisma.petRecord.findFirst).toHaveBeenCalledWith({ where: { id: 'foreign-id', shopId: 'shop-a' } });
    expect(prisma.petRecord.updateMany).not.toHaveBeenCalled();
  });

  it('suggests delivery fee from shop tiers for an address', async () => {
    const estimate = {
      estimatedDistanceKm: 12,
      estimatedDurationMin: 20,
      estimatedRoundTripDistanceKm: 24,
      estimatedRoundTripDurationMin: 40,
      estimatedOriginAddress: 'Loja',
      estimatedProvider: 'osrm-nominatim' as const,
    };
    const prisma = {
      deliveryFeeTier: {
        findMany: jest.fn().mockResolvedValue([
          { minKm: 1, maxKm: 10, feeAmount: 15 },
          { minKm: 10, maxKm: 20, feeAmount: 25 },
        ]),
      },
    };
    const estimator = { estimate: jest.fn().mockResolvedValue(estimate) };
    const { realtime, push, shop } = makeDeps({ prisma });
    const service = new RecordsService(prisma as never, realtime as never, push as never, estimator as never, shop as never);

    const suggestion = await service.suggestDeliveryFee('Rua Longe', 'shop-1');
    expect(suggestion).toMatchObject({
      feeAmount: 25,
      status: 'matched',
      outOfConfiguredRange: false,
      estimatedDistanceKm: 12,
      estimatedRoundTripDistanceKm: 24,
      hasDeliveryFeeTiers: true,
      createOmitsFeeUsesSuggestion: true,
    });
  });

  it('returns missing_shop_address when shop has no origin address', async () => {
    const prisma = {
      deliveryFeeTier: {
        findMany: jest.fn().mockResolvedValue([{ minKm: 1, maxKm: 20, feeAmount: 25 }]),
      },
    };
    const shop = {
      getDefaultShopId: jest.fn().mockResolvedValue('shop-1'),
      getShopOriginAddress: jest.fn().mockResolvedValue(null),
      getShopOriginCoords: jest.fn().mockResolvedValue(null),
    };
    const estimator = { estimate: jest.fn(), geocodeAddress: jest.fn() };
    const { realtime, push } = makeDeps({ prisma, shop });
    const service = new RecordsService(prisma as never, realtime as never, push as never, estimator as never, shop as never);

    const suggestion = await service.suggestDeliveryFee('Rua Longe', 'shop-1');
    expect(suggestion).toMatchObject({
      feeAmount: null,
      status: 'missing_shop_address',
      estimatedDistanceKm: null,
      estimatedRoundTripDistanceKm: null,
    });
    expect(estimator.estimate).not.toHaveBeenCalled();
  });

  it('geocodes destination once and passes coords into estimate on create', async () => {
    const coords = { latitude: -30.1, longitude: -51.3 };
    const estimate = {
      estimatedDistanceKm: 8,
      estimatedDurationMin: 15,
      estimatedRoundTripDistanceKm: 16,
      estimatedRoundTripDurationMin: 30,
      estimatedOriginAddress: 'Rua Exemplo, 100 - Centro, Porto Alegre',
      estimatedProvider: 'osrm-nominatim' as const,
    };
    const created = {
      id: 'r-geo',
      shopId: 'shop-1',
      tutor: 'Ana',
      address: 'Rua B, 2 - Centro, Porto Alegre',
      pets: ['Rex'],
      pickupDate: new Date('2026-12-03T00:00:00.000Z'),
      pickupTime: '14:30',
      observations: null,
      paymentStatus: 'pendente',
      outstandingAmount: null,
      latitude: coords.latitude,
      longitude: coords.longitude,
      geocodedAt: new Date('2026-12-03T12:00:00.000Z'),
      estimatedDistanceKm: 8,
      estimatedDurationMin: 15,
      estimatedOriginAddress: estimate.estimatedOriginAddress,
      estimatedProvider: 'osrm-nominatim',
      createdAt: new Date('2026-12-03T21:00:00.000Z'),
      pickupStatus: 'pendente',
      returnStatus: 'pendente',
    };
    const prisma = {
      petRecord: { create: jest.fn().mockResolvedValue(created) },
      deliveryFeeTier: { findMany: jest.fn().mockResolvedValue([]) },
    };
    const estimator = {
      geocodeAddress: jest.fn().mockResolvedValue(coords),
      estimate: jest.fn().mockResolvedValue(estimate),
    };
    const shop = {
      getDefaultShopId: jest.fn().mockResolvedValue('shop-1'),
      getShopOriginAddress: jest.fn().mockResolvedValue('Rua Exemplo, 100 - Centro, Porto Alegre'),
      getShopOriginCoords: jest.fn().mockResolvedValue({ latitude: -30, longitude: -51.2 }),
    };
    const { realtime, push, now } = makeDeps({ prisma, shop, now: () => new Date('2026-12-03T12:00:00.000Z') });
    const service = new RecordsService(prisma as never, realtime as never, push as never, estimator as never, shop as never);
    (service as any).now = now;

    await service.create({
      tutor: 'Ana',
      address: 'Rua B, 2 - Centro, Porto Alegre',
      pets: ['Rex'],
      pickupDate: new Date('2026-12-03T00:00:00.000Z'),
      pickupTime: '14:30',
      observations: null,
      paymentStatus: 'pendente',
      outstandingAmount: null,
    } as never);

    expect(estimator.geocodeAddress).toHaveBeenCalledTimes(1);
    expect(estimator.estimate).toHaveBeenCalledWith(
      'Rua B, 2 - Centro, Porto Alegre',
      'Rua Exemplo, 100 - Centro, Porto Alegre',
      expect.objectContaining({
        destinationCoords: coords,
        originCoords: { latitude: -30, longitude: -51.2 },
      }),
    );
    expect(prisma.petRecord.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        latitude: coords.latitude,
        longitude: coords.longitude,
      }),
    });
  });

  it('flags out-of-range suggestion when distance exceeds highest maxKm', async () => {
    const estimate = {
      estimatedDistanceKm: 30,
      estimatedDurationMin: 40,
      estimatedRoundTripDistanceKm: 60,
      estimatedRoundTripDurationMin: 80,
      estimatedOriginAddress: 'Loja',
      estimatedProvider: 'osrm-nominatim' as const,
    };
    const prisma = {
      deliveryFeeTier: {
        findMany: jest.fn().mockResolvedValue([{ minKm: 1, maxKm: 20, feeAmount: 25 }]),
      },
    };
    const estimator = { estimate: jest.fn().mockResolvedValue(estimate) };
    const { realtime, push, shop } = makeDeps({ prisma });
    const service = new RecordsService(prisma as never, realtime as never, push as never, estimator as never, shop as never);

    const suggestion = await service.suggestDeliveryFee('Rua Muito Longe', 'shop-1');
    expect(suggestion).toMatchObject({
      feeAmount: null,
      status: 'above_maximum',
      outOfConfiguredRange: true,
      highestMaxKm: 20,
    });
  });
});
