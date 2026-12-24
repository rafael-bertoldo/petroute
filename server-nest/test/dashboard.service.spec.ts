import { Prisma } from '@prisma/client';
import { DashboardService, roundTripKmFromOneWay } from '../src/dashboard/dashboard.service';

describe('DashboardService', () => {
  const originalTz = process.env.BUSINESS_TIME_ZONE;

  beforeEach(() => {
    process.env.BUSINESS_TIME_ZONE = 'America/Sao_Paulo';
  });

  afterEach(() => {
    if (originalTz === undefined) delete process.env.BUSINESS_TIME_ZONE;
    else process.env.BUSINESS_TIME_ZONE = originalTz;
  });

  function record(partial: {
    shopId: string;
    pickupDate: string;
    estimatedDistanceKm: number | null;
    deliveryFeeAmount?: number | null;
  }) {
    return {
      shopId: partial.shopId,
      pickupDate: new Date(`${partial.pickupDate}T00:00:00.000Z`),
      estimatedDistanceKm: partial.estimatedDistanceKm,
      deliveryFeeAmount:
        partial.deliveryFeeAmount === undefined || partial.deliveryFeeAmount === null
          ? partial.deliveryFeeAmount === null
            ? null
            : null
          : new Prisma.Decimal(partial.deliveryFeeAmount.toFixed(2)),
    };
  }

  function makePrisma(
    allRecords: ReturnType<typeof record>[],
    tierCountByShop: Record<string, number>,
  ) {
    return {
      deliveryFeeTier: {
        count: jest.fn(async ({ where }: { where: { shopId: string } }) => tierCountByShop[where.shopId] ?? 0),
        findMany: jest.fn(async () => {
          throw new Error('Dashboard must not recompute fees from delivery_fee_tiers');
        }),
      },
      petRecord: {
        findMany: jest.fn(
          async ({
            where,
          }: {
            where: { shopId: string; pickupDate: { gte: Date; lte: Date } };
          }) =>
            allRecords.filter(
              (row) =>
                row.shopId === where.shopId &&
                row.pickupDate >= where.pickupDate.gte &&
                row.pickupDate <= where.pickupDate.lte,
            ),
        ),
      },
    };
  }

  it('roundTripKmFromOneWay doubles one-way distance to one decimal', () => {
    expect(roundTripKmFromOneWay(12.3)).toBe(24.6);
    expect(roundTripKmFromOneWay(5)).toBe(10);
  });

  it('aggregates today and week metrics from saved card fees only', async () => {
    // Week of 2026-12-21 (Mon) … 2026-12-27 (Sun); "today" = Wed 2026-12-23
    const now = new Date('2026-12-23T15:00:00.000Z');
    const records = [
      record({ shopId: 'shop-a', pickupDate: '2026-12-23', estimatedDistanceKm: 5, deliveryFeeAmount: 15 }),
      record({ shopId: 'shop-a', pickupDate: '2026-12-23', estimatedDistanceKm: 12, deliveryFeeAmount: 25 }),
      record({ shopId: 'shop-a', pickupDate: '2026-12-21', estimatedDistanceKm: 3, deliveryFeeAmount: 15 }),
      record({ shopId: 'shop-a', pickupDate: '2026-12-20', estimatedDistanceKm: 8, deliveryFeeAmount: 99 }), // previous week
      record({ shopId: 'shop-b', pickupDate: '2026-12-23', estimatedDistanceKm: 4, deliveryFeeAmount: 99 }),
      record({ shopId: 'shop-b', pickupDate: '2026-12-22', estimatedDistanceKm: 2, deliveryFeeAmount: 99 }),
    ];
    const prisma = makePrisma(records, { 'shop-a': 2, 'shop-b': 1 });
    const service = new DashboardService(prisma as any);

    const result = await service.getMetrics('shop-a', now);

    expect(prisma.petRecord.findMany).toHaveBeenCalledWith({
      where: {
        shopId: 'shop-a',
        pickupDate: {
          gte: new Date('2026-12-21T00:00:00.000Z'),
          lte: new Date('2026-12-27T00:00:00.000Z'),
        },
      },
      select: { pickupDate: true, estimatedDistanceKm: true, deliveryFeeAmount: true },
    });
    expect(prisma.deliveryFeeTier.count).toHaveBeenCalledWith({ where: { shopId: 'shop-a' } });
    expect(prisma.deliveryFeeTier.findMany).not.toHaveBeenCalled();

    expect(result.today).toBe('2026-12-23');
    expect(result.weekStart).toBe('2026-12-21');
    expect(result.weekEnd).toBe('2026-12-27');
    expect(result.weekDefinition).toBe('monday_sunday');
    expect(result.timeZone).toBe('America/Sao_Paulo');
    expect(result.hasDeliveryFeeTiers).toBe(true);
    expect(result.kmBasis).toBe('estimated_round_trip');
    expect(result.feeDistanceBasis).toBe('estimated_one_way');

    expect(result.todayTotals).toEqual({
      petsCount: 2,
      kmDriven: 34, // 10 + 24
      deliveryFeesTotal: 40, // 15 + 25 from saved fees
      petsMissingDistance: 0,
      petsOutOfFeeRange: 0,
      petsUnresolvedFee: 0,
    });
    expect(result.weekTotals).toEqual({
      petsCount: 3,
      kmDriven: 40, // 34 + 6
      deliveryFeesTotal: 55, // 40 + 15
      petsMissingDistance: 0,
      petsOutOfFeeRange: 0,
      petsUnresolvedFee: 0,
    });

    const wednesday = result.daily.find((day) => day.date === '2026-12-23');
    expect(wednesday).toMatchObject({
      weekdayLabel: 'qua',
      isToday: true,
      petsCount: 2,
      kmDriven: 34,
      deliveryFeesTotal: 40,
    });
    expect(result.daily).toHaveLength(7);
    expect(result.daily.filter((day) => day.isToday)).toHaveLength(1);
  });

  it('never includes Store B pets, km, or fees in Store A metrics', async () => {
    const now = new Date('2026-12-23T15:00:00.000Z');
    const records = [
      record({ shopId: 'shop-a', pickupDate: '2026-12-23', estimatedDistanceKm: 5, deliveryFeeAmount: 15 }),
      record({ shopId: 'shop-b', pickupDate: '2026-12-23', estimatedDistanceKm: 5, deliveryFeeAmount: 99 }),
      record({ shopId: 'shop-b', pickupDate: '2026-12-23', estimatedDistanceKm: 5, deliveryFeeAmount: 99 }),
      record({ shopId: 'shop-b', pickupDate: '2026-12-22', estimatedDistanceKm: 40, deliveryFeeAmount: 50 }),
    ];
    const prisma = makePrisma(records, { 'shop-a': 2, 'shop-b': 1 });
    const service = new DashboardService(prisma as any);

    const shopA = await service.getMetrics('shop-a', now);
    const shopB = await service.getMetrics('shop-b', now);

    expect(shopA.todayTotals.petsCount).toBe(1);
    expect(shopA.todayTotals.kmDriven).toBe(10);
    expect(shopA.todayTotals.deliveryFeesTotal).toBe(15);

    expect(shopB.todayTotals.petsCount).toBe(2);
    expect(shopB.todayTotals.kmDriven).toBe(20);
    expect(shopB.todayTotals.deliveryFeesTotal).toBe(198);
    expect(shopA.todayTotals.deliveryFeesTotal).not.toBe(shopB.todayTotals.deliveryFeesTotal);
    expect(shopA.weekTotals.petsCount).toBe(1);
    expect(shopB.weekTotals.petsCount).toBe(3);
  });

  it('sums saved card fees and ignores later tier-table changes', async () => {
    const now = new Date('2026-12-23T15:00:00.000Z');
    // Card was created when tiers said 15; tiers later changed — dashboard still uses 15.
    const records = [
      record({ shopId: 'shop-a', pickupDate: '2026-12-23', estimatedDistanceKm: 5, deliveryFeeAmount: 15 }),
      record({ shopId: 'shop-a', pickupDate: '2026-12-23', estimatedDistanceKm: 8, deliveryFeeAmount: 40 }), // custom override
    ];
    const prisma = makePrisma(records, { 'shop-a': 99 });
    const service = new DashboardService(prisma as any);

    const result = await service.getMetrics('shop-a', now);

    expect(result.todayTotals.deliveryFeesTotal).toBe(55);
    expect(prisma.deliveryFeeTier.findMany).not.toHaveBeenCalled();
  });

  it('tracks missing distance and unresolved (null) card fees without inventing amounts', async () => {
    const now = new Date('2026-12-23T15:00:00.000Z');
    const records = [
      record({ shopId: 'shop-a', pickupDate: '2026-12-23', estimatedDistanceKm: null, deliveryFeeAmount: null }),
      record({ shopId: 'shop-a', pickupDate: '2026-12-23', estimatedDistanceKm: 25, deliveryFeeAmount: null }), // legacy / out-of-range never filled
      record({ shopId: 'shop-a', pickupDate: '2026-12-23', estimatedDistanceKm: 8, deliveryFeeAmount: 15 }),
    ];
    const prisma = makePrisma(records, { 'shop-a': 2 });
    const service = new DashboardService(prisma as any);

    const result = await service.getMetrics('shop-a', now);

    expect(result.todayTotals.petsCount).toBe(3);
    expect(result.todayTotals.kmDriven).toBe(66); // only records with distance: 50 + 16
    expect(result.todayTotals.deliveryFeesTotal).toBe(15); // only saved fee
    expect(result.todayTotals.petsMissingDistance).toBe(1);
    expect(result.todayTotals.petsOutOfFeeRange).toBe(0);
    expect(result.todayTotals.petsUnresolvedFee).toBe(2);
  });

  it('reports zero tele totals when cards have no saved fee even if tiers exist', async () => {
    const now = new Date('2026-12-23T15:00:00.000Z');
    const records = [
      record({ shopId: 'shop-a', pickupDate: '2026-12-23', estimatedDistanceKm: 5, deliveryFeeAmount: null }),
      record({ shopId: 'shop-a', pickupDate: '2026-12-22', estimatedDistanceKm: 7, deliveryFeeAmount: null }),
    ];
    const prisma = makePrisma(records, { 'shop-a': 2 });
    const service = new DashboardService(prisma as any);

    const result = await service.getMetrics('shop-a', now);

    expect(result.hasDeliveryFeeTiers).toBe(true);
    expect(result.todayTotals.petsCount).toBe(1);
    expect(result.todayTotals.kmDriven).toBe(10);
    expect(result.todayTotals.deliveryFeesTotal).toBe(0);
    expect(result.todayTotals.petsUnresolvedFee).toBe(1);
    expect(result.weekTotals.deliveryFeesTotal).toBe(0);
    expect(result.weekTotals.petsUnresolvedFee).toBe(2);
  });

  it('fills zero days in the daily series for empty weekdays', async () => {
    const now = new Date('2026-12-23T15:00:00.000Z');
    const prisma = makePrisma(
      [record({ shopId: 'shop-a', pickupDate: '2026-12-23', estimatedDistanceKm: 5, deliveryFeeAmount: 15 })],
      { 'shop-a': 1 },
    );
    const service = new DashboardService(prisma as any);

    const result = await service.getMetrics('shop-a', now);
    expect(result.daily.map((day) => day.petsCount)).toEqual([0, 0, 1, 0, 0, 0, 0]);
    expect(result.daily.every((day) => typeof day.weekdayLabel === 'string')).toBe(true);
  });
});
