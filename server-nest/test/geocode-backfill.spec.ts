import { GeocodeUnavailableError } from '../src/records/geocode-errors';
import {
  GEOCODE_BACKFILL_LOCK_KEY,
  backfillEligibleWhere,
  backfillFailureWhere,
  backfillSuccessWhere,
  listBackfillCandidates,
  parseBackfillMinIntervalMs,
  runGeocodeBackfill,
} from '../src/records/geocode-backfill';

describe('geocode-backfill', () => {
  const now = () => new Date('2026-12-29T12:00:00.000Z');

  function makePrisma(overrides: Record<string, unknown> = {}) {
    return {
      petRecord: {
        findMany: jest.fn().mockResolvedValue([]),
        updateMany: jest.fn().mockResolvedValue({ count: 1 }),
        count: jest.fn().mockResolvedValue(0),
        ...(overrides.petRecord as object),
      },
      $queryRaw: jest.fn().mockResolvedValue([{ locked: true }]),
      ...overrides,
    };
  }

  it('eligible where requires null latitude and null geocodeFailedAt', () => {
    expect(backfillEligibleWhere()).toEqual({ latitude: null, geocodeFailedAt: null });
    expect(backfillEligibleWhere('shop-a')).toEqual({
      latitude: null,
      geocodeFailedAt: null,
      shopId: 'shop-a',
    });
  });

  it('success where is race-safe against address/CEP edits', () => {
    expect(
      backfillSuccessWhere({
        id: 'r1',
        shopId: 'shop-a',
        address: 'Rua A, 1 - Centro, Porto Alegre',
        cep: '90000000',
      }),
    ).toEqual({
      id: 'r1',
      shopId: 'shop-a',
      address: 'Rua A, 1 - Centro, Porto Alegre',
      cep: '90000000',
      latitude: null,
    });
  });

  it('failure where only marks still-eligible rows', () => {
    expect(
      backfillFailureWhere({
        id: 'r1',
        shopId: 'shop-a',
        address: 'Rua A, 1',
        cep: null,
      }),
    ).toEqual({
      id: 'r1',
      shopId: 'shop-a',
      address: 'Rua A, 1',
      cep: null,
      latitude: null,
      geocodeFailedAt: null,
    });
  });

  it('dry-run lists candidate ids without geocoding', async () => {
    const candidates = [
      { id: 'a', shopId: 'shop-1', address: 'Rua 1', cep: null },
      { id: 'b', shopId: 'shop-1', address: 'Rua 2', cep: '90000000' },
    ];
    const prisma = makePrisma({
      petRecord: {
        findMany: jest.fn().mockResolvedValue(candidates),
        updateMany: jest.fn(),
        count: jest.fn(),
      },
    });
    const estimator = { geocodeAddress: jest.fn() };

    const summary = await runGeocodeBackfill(prisma as never, estimator as never, {
      dryRun: true,
      limit: 10,
      now,
    });

    expect(summary).toMatchObject({
      dryRun: true,
      candidates: 2,
      candidateIds: ['a', 'b'],
      resolved: 0,
      failed: 0,
      remaining: 2,
    });
    expect(estimator.geocodeAddress).not.toHaveBeenCalled();
    expect(prisma.petRecord.updateMany).not.toHaveBeenCalled();
    expect(prisma.$queryRaw).toHaveBeenCalled();
  });

  it('resolves and fails with summary; skips when race loses', async () => {
    const candidates = [
      { id: 'ok', shopId: 'shop-1', address: 'Rua Ok', cep: null },
      { id: 'fail', shopId: 'shop-1', address: 'Rua Fail', cep: null },
      { id: 'race', shopId: 'shop-1', address: 'Rua Race', cep: null },
    ];
    const updateMany = jest
      .fn()
      .mockResolvedValueOnce({ count: 1 }) // ok
      .mockResolvedValueOnce({ count: 1 }) // fail
      .mockResolvedValueOnce({ count: 0 }); // race
    const prisma = makePrisma({
      petRecord: {
        findMany: jest.fn().mockResolvedValue(candidates),
        updateMany,
        count: jest.fn().mockResolvedValue(7),
      },
    });
    const estimator = {
      geocodeAddress: jest
        .fn()
        .mockResolvedValueOnce({ latitude: -30, longitude: -51 })
        .mockResolvedValueOnce(null)
        .mockResolvedValueOnce({ latitude: -30.1, longitude: -51.1 }),
    };

    const summary = await runGeocodeBackfill(prisma as never, estimator as never, {
      batchSize: 10,
      limit: 10,
      minIntervalMs: 0,
      now,
      logger: { info: jest.fn(), warn: jest.fn() },
    });

    expect(summary).toMatchObject({
      dryRun: false,
      candidates: 3,
      resolved: 1,
      failed: 1,
      skippedRace: 1,
      remaining: 7,
      stopped: false,
    });
    expect(updateMany).toHaveBeenNthCalledWith(1, {
      where: backfillSuccessWhere(candidates[0]),
      data: expect.objectContaining({
        latitude: -30,
        longitude: -51,
        geocodeFailedAt: null,
      }),
    });
    expect(updateMany).toHaveBeenNthCalledWith(2, {
      where: backfillFailureWhere(candidates[1]),
      data: { geocodeFailedAt: now() },
    });
  });

  it('does not overwrite a concurrent reception edit (race where mismatch)', async () => {
    const candidate = {
      id: 'r1',
      shopId: 'shop-1',
      address: 'Rua Antiga',
      cep: null as string | null,
    };
    const updateMany = jest.fn().mockResolvedValue({ count: 0 });
    const prisma = makePrisma({
      petRecord: {
        findMany: jest.fn().mockResolvedValue([candidate]),
        updateMany,
        count: jest.fn().mockResolvedValue(0),
      },
    });
    const estimator = {
      geocodeAddress: jest.fn().mockResolvedValue({ latitude: -30, longitude: -51 }),
    };

    const summary = await runGeocodeBackfill(prisma as never, estimator as never, {
      minIntervalMs: 0,
      now,
      logger: { info: jest.fn(), warn: jest.fn() },
    });

    expect(summary.resolved).toBe(0);
    expect(summary.skippedRace).toBe(1);
    expect(updateMany).toHaveBeenCalledWith({
      where: backfillSuccessWhere(candidate),
      data: expect.objectContaining({ latitude: -30 }),
    });
  });

  it('isolates candidates by shopId', async () => {
    const prisma = makePrisma({
      petRecord: {
        findMany: jest.fn().mockResolvedValue([{ id: 'x', shopId: 'shop-b', address: 'Rua', cep: null }]),
        updateMany: jest.fn(),
        count: jest.fn().mockResolvedValue(1),
      },
    });
    await listBackfillCandidates(prisma as never, { shopId: 'shop-b', limit: 5 });
    expect(prisma.petRecord.findMany).toHaveBeenCalledWith({
      where: backfillEligibleWhere('shop-b'),
      select: { id: true, shopId: true, address: true, cep: true },
      orderBy: { createdAt: 'asc' },
      take: 5,
    });
  });

  it('refuses when advisory lock is held', async () => {
    const prisma = makePrisma({
      $queryRaw: jest.fn().mockResolvedValue([{ locked: false }]),
    });
    await expect(
      runGeocodeBackfill(prisma as never, { geocodeAddress: jest.fn() } as never, { dryRun: true }),
    ).rejects.toThrow(/already running/i);
    expect(GEOCODE_BACKFILL_LOCK_KEY).toBe(746_283_901);
  });

  it('stops mid-run when shouldStop flips and leaves remaining', async () => {
    const candidates = [
      { id: '1', shopId: 'shop-1', address: 'Rua 1', cep: null },
      { id: '2', shopId: 'shop-1', address: 'Rua 2', cep: null },
      { id: '3', shopId: 'shop-1', address: 'Rua 3', cep: null },
    ];
    let geocodeCalls = 0;
    const prisma = makePrisma({
      petRecord: {
        findMany: jest.fn().mockResolvedValue(candidates),
        updateMany: jest.fn().mockResolvedValue({ count: 1 }),
        count: jest.fn().mockResolvedValue(2),
      },
    });
    const estimator = {
      geocodeAddress: jest.fn().mockImplementation(async () => {
        geocodeCalls += 1;
        return { latitude: -30, longitude: -51 };
      }),
    };
    const summary = await runGeocodeBackfill(prisma as never, estimator as never, {
      batchSize: 1,
      minIntervalMs: 0,
      now,
      shouldStop: () => geocodeCalls >= 1,
      logger: { info: jest.fn(), warn: jest.fn() },
    });

    expect(summary.stopped).toBe(true);
    expect(summary.resolved).toBe(1);
    expect(summary.remaining).toBe(2);
    expect(estimator.geocodeAddress).toHaveBeenCalledTimes(1);
  });

  it('rejects invalid minIntervalMs before touching candidates', async () => {
    expect(() => parseBackfillMinIntervalMs('abc')).toThrow(/Invalid GEOCODE_BACKFILL_MIN_INTERVAL_MS/);
    const prisma = makePrisma();
    const estimator = { geocodeAddress: jest.fn() };
    await expect(
      runGeocodeBackfill(prisma as never, estimator as never, {
        minIntervalMs: Number.NaN,
        dryRun: true,
      }),
    ).rejects.toThrow(/Invalid GEOCODE_BACKFILL_MIN_INTERVAL_MS/);
    expect(prisma.$queryRaw).not.toHaveBeenCalled();
    expect(estimator.geocodeAddress).not.toHaveBeenCalled();
  });

  it('does not mark geocodeFailedAt on temporary map failures and stops after streak', async () => {
    const candidates = [
      { id: 't1', shopId: 'shop-1', address: 'Rua T1', cep: null },
      { id: 't2', shopId: 'shop-1', address: 'Rua T2', cep: null },
      { id: 't3', shopId: 'shop-1', address: 'Rua T3', cep: null },
      { id: 't4', shopId: 'shop-1', address: 'Rua T4', cep: null },
    ];
    const updateMany = jest.fn();
    const prisma = makePrisma({
      petRecord: {
        findMany: jest.fn().mockResolvedValue(candidates),
        updateMany,
        count: jest.fn().mockResolvedValue(4),
      },
    });
    const estimator = {
      geocodeAddress: jest.fn().mockRejectedValue(new GeocodeUnavailableError('http_503')),
    };

    const summary = await runGeocodeBackfill(prisma as never, estimator as never, {
      minIntervalMs: 0,
      now,
      logger: { info: jest.fn(), warn: jest.fn() },
    });

    expect(summary.temporaryFailures).toBe(3);
    expect(summary.failed).toBe(0);
    expect(summary.stopped).toBe(true);
    expect(summary.stoppedReason).toBe('temporary_failures');
    expect(summary.remaining).toBe(4);
    expect(updateMany).not.toHaveBeenCalled();
    expect(estimator.geocodeAddress).toHaveBeenCalledTimes(3);
  });

  it('passes saved CEP into geocodeAddress', async () => {
    const candidate = {
      id: 'cep-1',
      shopId: 'shop-1',
      address: 'rua Aguias, 40- Jardim Algarve',
      cep: '94858570',
    };
    const prisma = makePrisma({
      petRecord: {
        findMany: jest.fn().mockResolvedValue([candidate]),
        updateMany: jest.fn().mockResolvedValue({ count: 1 }),
        count: jest.fn().mockResolvedValue(0),
      },
    });
    const geocodeAddress = jest.fn().mockResolvedValue({ latitude: -29.9, longitude: -51.0 });
    await runGeocodeBackfill(prisma as never, { geocodeAddress } as never, {
      minIntervalMs: 0,
      now,
      logger: { info: jest.fn(), warn: jest.fn() },
    });
    expect(geocodeAddress).toHaveBeenCalledWith(candidate.address, expect.objectContaining({
      cep: '94858570',
    }));
  });

  it('logs only ids — never address text in logger calls', async () => {
    const info = jest.fn();
    const prisma = makePrisma({
      petRecord: {
        findMany: jest.fn().mockResolvedValue([
          { id: 'secret-id', shopId: 'shop-1', address: 'Rua Segredo 99', cep: '90000000' },
        ]),
        updateMany: jest.fn().mockResolvedValue({ count: 1 }),
        count: jest.fn().mockResolvedValue(0),
      },
    });
    await runGeocodeBackfill(
      prisma as never,
      { geocodeAddress: jest.fn().mockResolvedValue(null) } as never,
      { minIntervalMs: 0, now, logger: { info, warn: jest.fn() } },
    );
    const joined = info.mock.calls.map((c) => String(c[0])).join('\n');
    expect(joined).toContain('secret-id');
    expect(joined).not.toContain('Segredo');
    expect(joined).not.toContain('90000000');
  });
});
