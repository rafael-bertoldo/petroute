import { Injectable } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { getBusinessWeek, weekdayShortLabelPt } from './business-week';
import type {
  DashboardDayMetrics,
  DashboardMetricsResponse,
  DashboardPeriodTotals,
} from './dashboard.types';

type RecordRow = {
  pickupDate: Date;
  estimatedDistanceKm: number | null;
  deliveryFeeAmount: { toString(): string } | number | null;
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

function serializeMoney(value: RecordRow['deliveryFeeAmount']): number | null {
  if (value == null) return null;
  if (typeof value === 'number') return Number.isFinite(value) ? value : null;
  const parsed = Number(value.toString());
  return Number.isFinite(parsed) ? parsed : null;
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
    const [tierCount, records] = await Promise.all([
      this.prisma.deliveryFeeTier.count({ where: { shopId } }),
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
          deliveryFeeAmount: true,
        },
      }),
    ]);

    const hasDeliveryFeeTiers = tierCount > 0;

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
      } else {
        bucket.kmDriven += roundTripKmFromOneWay(oneWay);
      }

      // Tele totals ALWAYS use the fee saved on the card — never recompute from delivery_fee_tiers.
      const savedFee = serializeMoney(record.deliveryFeeAmount);
      if (savedFee != null && savedFee >= 0) {
        bucket.deliveryFeesTotal += savedFee;
      } else {
        // Legacy cards (null) or missing fee: count as unresolved; do not invent amounts.
        bucket.petsUnresolvedFee += 1;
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
      /**
       * Historical field: tier suggestions still use one-way km at registration time.
       * Dashboard totals themselves sum PetRecord.deliveryFeeAmount (saved on the card).
       */
      feeDistanceBasis: 'estimated_one_way',
      todayTotals: toPeriodTotals(todayBucket),
      weekTotals: toPeriodTotals(weekBucket),
      daily,
    };
  }
}
