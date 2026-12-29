/** Pure rules of the persisted route: eligibility, reconciliation and the order-only wire shape. */

import type { PickupStatus, ReturnStatus, RoutePlanSource } from '@prisma/client';
import type { GeoPoint, RouteStopKind } from './route-optimize.algorithm';

export type StopKey = { recordId: string; kind: RouteStopKind };

export type PlanRecord = {
  id: string;
  pickupDate: Date;
  pickupTime: string;
  pickupStatus: PickupStatus;
  returnStatus: ReturnStatus;
  returnReadyAt: Date | null;
  latitude: number | null;
  longitude: number | null;
};

export type PlanStop = StopKey & {
  pickupTime: string;
  latitude: number | null;
  longitude: number | null;
};

export type RoutePlanSnapshot = {
  routeDate: string;
  version: number;
  source: RoutePlanSource;
  updatedAt: Date;
  stops: PlanStop[];
};

export type RoutePlanStopWire = StopKey & {
  sequence: number;
  pickupTime: string;
  hasCoordinates: boolean;
  excludedFromTotal: boolean;
};

/** Order only: distances and durations are never part of the plan. */
export type RoutePlanWire = {
  routeDate: string;
  version: number;
  source: RoutePlanSource;
  updatedAt: string;
  origin: 'shop';
  stops: RoutePlanStopWire[];
};

export function stopKey(stop: StopKey): string {
  return `${stop.kind}:${stop.recordId}`;
}

function compareText(a: string, b: string): number {
  if (a === b) return 0;
  return a < b ? -1 : 1;
}

function compareStops(a: PlanStop, b: PlanStop): number {
  return (
    compareText(a.pickupTime, b.pickupTime) ||
    compareText(a.recordId, b.recordId) ||
    compareText(a.kind, b.kind)
  );
}

function eligibleKind(record: PlanRecord, routeDate: string): RouteStopKind | null {
  if (record.pickupStatus !== 'coletado') {
    return record.pickupDate.toISOString().slice(0, 10) === routeDate ? 'pickup' : null;
  }
  if (record.returnStatus === 'a_caminho') return 'return';
  return record.returnStatus === 'pendente' && record.returnReadyAt != null ? 'return' : null;
}

/** Stops of the business date in stable order (pickupTime, recordId, kind). */
export function eligibleStops(records: PlanRecord[], routeDate: string): PlanStop[] {
  const stops: PlanStop[] = [];
  for (const record of records) {
    const kind = eligibleKind(record, routeDate);
    if (!kind) continue;
    stops.push({
      recordId: record.id,
      kind,
      pickupTime: record.pickupTime,
      latitude: record.latitude,
      longitude: record.longitude,
    });
  }
  return stops.sort(compareStops);
}

/**
 * Keeps the saved order of stops that are still eligible and appends the new ones at the end.
 * A return visit has its own key, so it never takes over the slot of the pickup.
 */
export function reconcileStops(saved: StopKey[], eligible: PlanStop[]): { stops: PlanStop[]; changed: boolean } {
  const pending = new Map([...eligible].sort(compareStops).map((stop) => [stopKey(stop), stop]));
  const stops: PlanStop[] = [];
  for (const key of saved.map(stopKey)) {
    const stop = pending.get(key);
    if (!stop) continue;
    stops.push(stop);
    pending.delete(key);
  }
  stops.push(...pending.values());

  const changed = stops.length !== saved.length || stops.some((stop, i) => stopKey(stop) !== stopKey(saved[i]));
  return { stops, changed };
}

export function isPermutationOf(requested: StopKey[], eligible: StopKey[]): boolean {
  const remaining = new Set(eligible.map(stopKey));
  return requested.length === remaining.size && requested.every((stop) => remaining.delete(stopKey(stop)));
}

export function pointOf(stop: PlanStop): GeoPoint | null {
  const { latitude, longitude } = stop;
  return Number.isFinite(latitude) && Number.isFinite(longitude)
    ? { latitude: latitude as number, longitude: longitude as number }
    : null;
}

/** Keeps the given order, with stops that have no location moved to the end. */
export function unlocatedLast(stops: PlanStop[]): PlanStop[] {
  return [...stops.filter((stop) => pointOf(stop)), ...stops.filter((stop) => !pointOf(stop))];
}

export function toRoutePlanWire(plan: RoutePlanSnapshot): RoutePlanWire {
  return {
    routeDate: plan.routeDate,
    version: plan.version,
    source: plan.source,
    updatedAt: plan.updatedAt.toISOString(),
    origin: 'shop',
    stops: unlocatedLast(plan.stops).map((stop, position) => {
      const hasCoordinates = pointOf(stop) !== null;
      return {
        sequence: position + 1,
        recordId: stop.recordId,
        kind: stop.kind,
        pickupTime: stop.pickupTime,
        hasCoordinates,
        excludedFromTotal: !hasCoordinates,
      };
    }),
  };
}
