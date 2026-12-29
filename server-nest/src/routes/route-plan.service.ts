import { Injectable } from '@nestjs/common';
import type { Prisma, RoutePlanSource } from '@prisma/client';
import { routeConflict } from '../common/errors';
import { PrismaService } from '../prisma/prisma.service';
import { getBusinessDateYmd } from '../records/notification-date';
import {
  eligibleStops,
  reconcileStops,
  stopKey,
  type PlanRecord,
  type PlanStop,
  type RoutePlanSnapshot,
  type StopKey,
} from './route-plan';

/** First key of the two-int advisory lock; keeps route plans apart from other lock users. */
const ROUTE_PLAN_LOCK_NAMESPACE = 0x52504c4e;

type Db = Prisma.TransactionClient;

export type RoutePlanWrite = {
  expectedVersion?: number;
  source: RoutePlanSource;
  /** Returns the visit order over today's eligible stops; throws to leave the plan untouched. */
  arrange: (eligible: PlanStop[]) => StopKey[];
};

function isForeignKeyViolation(error: unknown): boolean {
  return typeof error === 'object' && error !== null && 'code' in error && error.code === 'P2003';
}

/** Owns the persisted plan of each shop and business date. Never calls maps or the optimizer. */
@Injectable()
export class RoutePlanService {
  // Injectable field (not constructor param) so Nest DI metadata is unaffected.
  private now: () => Date = () => new Date();

  constructor(private readonly prisma: PrismaService) {}

  routeDate(): string {
    return getBusinessDateYmd(this.now());
  }

  async eligible(shopId: string, routeDate: string, db: Db = this.prisma): Promise<PlanStop[]> {
    const records: PlanRecord[] = await db.petRecord.findMany({
      where: { shopId, OR: [{ pickupStatus: { not: 'coletado' } }, { returnStatus: { not: 'entregue' } }] },
      select: {
        id: true,
        pickupDate: true,
        pickupTime: true,
        pickupStatus: true,
        returnStatus: true,
        returnReadyAt: true,
        latitude: true,
        longitude: true,
      },
    });
    return eligibleStops(records, routeDate);
  }

  /**
   * Today's plan reconciled against the shop's records, or null when none was saved.
   * Takes the lock only when the membership changed and has to be persisted.
   * Pass `records` when the caller already loaded them.
   */
  async read(shopId: string, records?: PlanRecord[]): Promise<RoutePlanSnapshot | null> {
    const routeDate = this.routeDate();
    const plan = await this.load(this.prisma, shopId, routeDate);
    if (!plan) return null;

    const eligible = records ? eligibleStops(records, routeDate) : await this.eligible(shopId, routeDate);
    const reconciled = reconcileStops(plan.stops, eligible);
    return reconciled.changed
      ? this.persistReconciled(shopId, routeDate)
      : this.snapshot(plan, reconciled.stops);
  }

  /** Atomically replaces today's order and bumps the version. */
  async write(shopId: string, routeDate: string, change: RoutePlanWrite): Promise<RoutePlanSnapshot> {
    return this.locked(shopId, routeDate, async (tx) => {
      const current = await this.load(tx, shopId, routeDate);
      if (change.expectedVersion !== undefined && change.expectedVersion !== (current?.version ?? 0)) {
        routeConflict();
      }

      const eligible = await this.eligible(shopId, routeDate, tx);
      const byKey = new Map(eligible.map((stop) => [stopKey(stop), stop]));
      const stops = change.arrange(eligible).map((key) => byKey.get(stopKey(key))!);

      const data = { source: change.source, updatedAt: this.now() };
      const saved = current
        ? await tx.routePlan.update({ where: { id: current.id }, data: { ...data, version: current.version + 1 } })
        : await tx.routePlan.create({ data: { ...data, shopId, routeDate, version: 1 } });
      await this.replaceStops(tx, saved.id, stops);
      return this.snapshot(saved, stops);
    });
  }

  private async persistReconciled(shopId: string, routeDate: string): Promise<RoutePlanSnapshot | null> {
    return this.locked(shopId, routeDate, async (tx) => {
      // Read again under the lock: a concurrent reorder may have replaced the plan.
      const current = await this.load(tx, shopId, routeDate);
      if (!current) return null;
      const reconciled = reconcileStops(current.stops, await this.eligible(shopId, routeDate, tx));
      if (!reconciled.changed) return this.snapshot(current, reconciled.stops);

      const saved = await tx.routePlan.update({ where: { id: current.id }, data: { updatedAt: this.now() } });
      await this.replaceStops(tx, current.id, reconciled.stops);
      return this.snapshot(saved, reconciled.stops);
    });
  }

  private load(db: Db, shopId: string, routeDate: string) {
    return db.routePlan.findUnique({
      where: { shopId_routeDate: { shopId, routeDate } },
      include: { stops: { orderBy: { position: 'asc' } } },
    });
  }

  private snapshot(
    plan: { routeDate: string; version: number; source: RoutePlanSource; updatedAt: Date },
    stops: PlanStop[],
  ): RoutePlanSnapshot {
    const { routeDate, version, source, updatedAt } = plan;
    return { routeDate, version, source, updatedAt, stops };
  }

  private async replaceStops(db: Db, planId: string, stops: PlanStop[]): Promise<void> {
    await db.routePlanStop.deleteMany({ where: { planId } });
    if (!stops.length) return;
    await db.routePlanStop.createMany({
      data: stops.map(({ recordId, kind }, position) => ({ planId, recordId, kind, position })),
    });
  }

  /** Serializes plan writes of one shop and date across API processes until commit. */
  private async locked<T>(shopId: string, routeDate: string, work: (tx: Db) => Promise<T>): Promise<T> {
    const run = () =>
      this.prisma.$transaction(
        async (tx) => {
          await tx.$executeRaw`SELECT pg_advisory_xact_lock(${ROUTE_PLAN_LOCK_NAMESPACE}::int, hashtext(${`${shopId}:${routeDate}`}))`;
          return work(tx);
        },
        { maxWait: 5000, timeout: 10000 },
      );

    try {
      return await run();
    } catch (error) {
      // A record deleted between the eligibility read and the stop insert breaks the FK: read again.
      if (!isForeignKeyViolation(error)) throw error;
      return run();
    }
  }
}
