import { Injectable } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { resolveDeliveryFee } from '../shop-settings/shop-settings.validation';
import { getBusinessWeek, weekdayShortLabelPt } from './business-week';
import type {
  DashboardDayMetrics,
  DashboardMetricsResponse,
  DashboardPeriodTotals,
} from './dashboard.types';

type RecordRow = {
  pickupDate: Date;
  estimatedDistanceKm: number | null;
};

type DayBucket = {
  petsCount: number;
  kmDriven: number;
  deliveryFeesTotal: number;
  petsMissingDistance: number;
  petsOutOfFeeRange: number;
  petsUnresolvedFee: number;
};

function emptyBucket(): DayBucket {
  return {
    petsCount: 0,
    kmDriven: 0,
    deliveryFeesTotal: 0,
    petsMissingDistance: 0,
    petsOutOfFeeRange: 0,
    petsUnresolvedFee: 0,
  };
}

function roundKm(value: number): number {
  return Math.round(value * 10) / 10;
}

function roundMoney(value: number): number {
  return Math.round(value * 100) / 100;
}

function pickupDateYmd(pickupDate: Date): string {
  return pickupDate.toISOString().slice(0, 10);
}

/** Round-trip km from persisted one-way estimate (same formula as RecordsService.serialize). */
export function roundTripKmFromOneWay(oneWayKm: number): number {
  return Math.round(oneWayKm * 2 * 10) / 10;
}

function toPeriodTotals(bucket: DayBucket): DashboardPeriodTotals {
  return {
    petsCount: bucket.petsCount,
    kmDriven: roundKm(bucket.kmDriven),
    deliveryFeesTotal: roundMoney(bucket.deliveryFeesTotal),
    petsMissingDistance: bucket.petsMissingDistance,
    petsOutOfFeeRange: bucket.petsOutOfFeeRange,
    petsUnresolvedFee: bucket.petsUnresolvedFee,
  };
}

@Injectable()
export class DashboardService {
  constructor(private readonly prisma: PrismaService) {}

  async getMetrics(shopId: string, now: Date = new Date()): Promise<DashboardMetricsResponse> {
    const week = getBusinessWeek(now);
    const [tiersRows, records] = await Promise.all([
      this.prisma.deliveryFeeTier.findMany({
        where: { shopId },
        orderBy: [{ minKm: 'asc' }, { createdAt: 'asc' }],
        select: { minKm: true, maxKm: true, feeAmount: true },
      }),
      this.prisma.petRecord.findMany({
        where: {
          shopId,
          pickupDate: {
            gte: new Date(`${week.weekStartYmd}T00:00:00.000Z`),
            lte: new Date(`${week.weekEndYmd}T00:00:00.000Z`),
          },
        },
        select: {
          pickupDate: true,
          estimatedDistanceKm: true,
        },
      }),
    ]);

    const tiers = tiersRows.map((tier) => ({
      minKm: Number(tier.minKm),
      maxKm: Number(tier.maxKm),
      feeAmount: Number(tier.feeAmount),
    }));
    const hasDeliveryFeeTiers = tiers.length > 0;

    const byDay = new Map<string, DayBucket>();
    for (const day of week.days) {
      byDay.set(day, emptyBucket());
    }

    for (const record of records as RecordRow[]) {
      const dateYmd = pickupDateYmd(record.pickupDate);
      const bucket = byDay.get(dateYmd);
      if (!bucket) continue;

      bucket.petsCount += 1;

      const oneWay =
        record.estimatedDistanceKm == null ? null : Number(record.estimatedDistanceKm);
      if (oneWay == null || !Number.isFinite(oneWay) || oneWay < 0) {
        bucket.petsMissingDistance += 1;
        bucket.petsUnresolvedFee += 1;
        continue;
      }

      bucket.kmDriven += roundTripKmFromOneWay(oneWay);

      const fee = resolveDeliveryFee(oneWay, tiers);
      if (fee.feeAmount != null) {
        bucket.deliveryFeesTotal += fee.feeAmount;
      } else {
        bucket.petsUnresolvedFee += 1;
        if (fee.outOfConfiguredRange || fee.status === 'above_maximum') {
          bucket.petsOutOfFeeRange += 1;
        }
      }
    }

    const daily: DashboardDayMetrics[] = week.days.map((date) => {
      const bucket = byDay.get(date) ?? emptyBucket();
      return {
        date,
        weekdayLabel: weekdayShortLabelPt(date),
        isToday: date === week.todayYmd,
        petsCount: bucket.petsCount,
        kmDriven: roundKm(bucket.kmDriven),
        deliveryFeesTotal: roundMoney(bucket.deliveryFeesTotal),
        petsMissingDistance: bucket.petsMissingDistance,
        petsOutOfFeeRange: bucket.petsOutOfFeeRange,
        petsUnresolvedFee: bucket.petsUnresolvedFee,
      };
    });

    const weekBucket = daily.reduce((acc, day) => {
      acc.petsCount += day.petsCount;
      acc.kmDriven += day.kmDriven;
      acc.deliveryFeesTotal += day.deliveryFeesTotal;
      acc.petsMissingDistance += day.petsMissingDistance;
      acc.petsOutOfFeeRange += day.petsOutOfFeeRange;
      acc.petsUnresolvedFee += day.petsUnresolvedFee;
      return acc;
    }, emptyBucket());

    const todayBucket = byDay.get(week.todayYmd) ?? emptyBucket();

    return {
      timeZone: week.timeZone,
      weekDefinition: 'monday_sunday',
      today: week.todayYmd,
      weekStart: week.weekStartYmd,
      weekEnd: week.weekEndYmd,
      hasDeliveryFeeTiers,
      kmBasis: 'estimated_round_trip',
      feeDistanceBasis: 'estimated_one_way',
      todayTotals: toPeriodTotals(todayBucket),
      weekTotals: toPeriodTotals(weekBucket),
      daily,
    };
  }
}
