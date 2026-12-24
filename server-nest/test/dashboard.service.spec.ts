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

  const tiersA = [
    {
      minKm: 1,
      maxKm: 10,
      feeAmount: new Prisma.Decimal('15.00'),
      createdAt: new Date('2026-12-01T00:00:00.000Z'),
    },
    {
      minKm: 10,
      maxKm: 20,
      feeAmount: new Prisma.Decimal('25.00'),
      createdAt: new Date('2026-12-01T00:00:00.000Z'),
    },
  ];

  const tiersB = [
    {
      minKm: 1,
      maxKm: 15,
      feeAmount: new Prisma.Decimal('99.00'),
      createdAt: new Date('2026-12-01T00:00:00.000Z'),
    },
  ];

  function record(partial: {
    shopId: string;
    pickupDate: string;
    estimatedDistanceKm: number | null;
  }) {
    return {
      shopId: partial.shopId,
      pickupDate: new Date(`${partial.pickupDate}T00:00:00.000Z`),
      estimatedDistanceKm: partial.estimatedDistanceKm,
    };
  }

  function makePrisma(allRecords: ReturnType<typeof record>[], tiersByShop: Record<string, typeof tiersA>) {
    return {
      deliveryFeeTier: {
        findMany: jest.fn(async ({ where }: { where: { shopId: string } }) => tiersByShop[where.shopId] ?? []),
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

  it('aggregates today and week metrics for the authenticated shop only', async () => {
    // Week of 2026-12-21 (Mon) … 2026-12-27 (Sun); "today" = Wed 2026-12-23
    const now = new Date('2026-12-23T15:00:00.000Z');
    const records = [
      record({ shopId: 'shop-a', pickupDate: '2026-12-23', estimatedDistanceKm: 5 }), // fee 15, km 10
      record({ shopId: 'shop-a', pickupDate: '2026-12-23', estimatedDistanceKm: 12 }), // fee 25, km 24
      record({ shopId: 'shop-a', pickupDate: '2026-12-21', estimatedDistanceKm: 3 }), // fee 15, km 6
      record({ shopId: 'shop-a', pickupDate: '2026-12-20', estimatedDistanceKm: 8 }), // previous week — excluded
      record({ shopId: 'shop-b', pickupDate: '2026-12-23', estimatedDistanceKm: 4 }), // other shop — excluded
      record({ shopId: 'shop-b', pickupDate: '2026-12-22', estimatedDistanceKm: 2 }),
    ];
    const prisma = makePrisma(records, { 'shop-a': tiersA, 'shop-b': tiersB });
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
      select: { pickupDate: true, estimatedDistanceKm: true },
    });
    expect(prisma.deliveryFeeTier.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { shopId: 'shop-a' } }),
    );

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
      deliveryFeesTotal: 40, // 15 + 25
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
      record({ shopId: 'shop-a', pickupDate: '2026-12-23', estimatedDistanceKm: 5 }),
      record({ shopId: 'shop-b', pickupDate: '2026-12-23', estimatedDistanceKm: 5 }),
      record({ shopId: 'shop-b', pickupDate: '2026-12-23', estimatedDistanceKm: 5 }),
      record({ shopId: 'shop-b', pickupDate: '2026-12-22', estimatedDistanceKm: 40 }),
    ];
    const prisma = makePrisma(records, { 'shop-a': tiersA, 'shop-b': tiersB });
    const service = new DashboardService(prisma as any);

    const shopA = await service.getMetrics('shop-a', now);
    const shopB = await service.getMetrics('shop-b', now);

    expect(shopA.todayTotals.petsCount).toBe(1);
    expect(shopA.todayTotals.kmDriven).toBe(10);
    expect(shopA.todayTotals.deliveryFeesTotal).toBe(15);

    expect(shopB.todayTotals.petsCount).toBe(2);
    expect(shopB.todayTotals.kmDriven).toBe(20);
    // Store B tiers charge 99 for 5 km — must not leak into Store A
    expect(shopB.todayTotals.deliveryFeesTotal).toBe(198);
    expect(shopA.todayTotals.deliveryFeesTotal).not.toBe(shopB.todayTotals.deliveryFeesTotal);
    expect(shopA.weekTotals.petsCount).toBe(1);
    expect(shopB.weekTotals.petsCount).toBe(3);
  });

  it('tracks missing distance and out-of-range fees without inventing amounts', async () => {
    const now = new Date('2026-12-23T15:00:00.000Z');
    const records = [
      record({ shopId: 'shop-a', pickupDate: '2026-12-23', estimatedDistanceKm: null }),
      record({ shopId: 'shop-a', pickupDate: '2026-12-23', estimatedDistanceKm: 25 }), // above max 20
      record({ shopId: 'shop-a', pickupDate: '2026-12-23', estimatedDistanceKm: 8 }), // fee 15
    ];
    const prisma = makePrisma(records, { 'shop-a': tiersA });
    const service = new DashboardService(prisma as any);

    const result = await service.getMetrics('shop-a', now);

    expect(result.todayTotals.petsCount).toBe(3);
    expect(result.todayTotals.kmDriven).toBe(66); // only records with distance: 50 + 16
    expect(result.todayTotals.deliveryFeesTotal).toBe(15); // only matched fee
    expect(result.todayTotals.petsMissingDistance).toBe(1);
    expect(result.todayTotals.petsOutOfFeeRange).toBe(1);
    expect(result.todayTotals.petsUnresolvedFee).toBe(2);
  });

  it('reports zero tele totals when the shop has no fee tiers configured', async () => {
    const now = new Date('2026-12-23T15:00:00.000Z');
    const records = [
      record({ shopId: 'shop-a', pickupDate: '2026-12-23', estimatedDistanceKm: 5 }),
      record({ shopId: 'shop-a', pickupDate: '2026-12-22', estimatedDistanceKm: 7 }),
    ];
    const prisma = makePrisma(records, { 'shop-a': [] as any });
    const service = new DashboardService(prisma as any);

    const result = await service.getMetrics('shop-a', now);

    expect(result.hasDeliveryFeeTiers).toBe(false);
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
      [record({ shopId: 'shop-a', pickupDate: '2026-12-23', estimatedDistanceKm: 5 })],
      { 'shop-a': tiersA },
    );
    const service = new DashboardService(prisma as any);

    const result = await service.getMetrics('shop-a', now);
    expect(result.daily.map((day) => day.petsCount)).toEqual([0, 0, 1, 0, 0, 0, 0]);
    expect(result.daily.every((day) => typeof day.weekdayLabel === 'string')).toBe(true);
  });
});
