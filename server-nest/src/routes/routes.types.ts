import type { RoutePlanSource } from '@prisma/client';
import type { RouteStopKind } from './route-optimize.algorithm';
import type { RouteDistanceMetric, RouteMethod } from './route-source';

export type RequestedStop = { recordId: string; kind: RouteStopKind };

export type OptimizeRouteInput = { stops?: RequestedStop[] };

export type ReorderRouteInput = { stops: RequestedStop[]; source: RoutePlanSource; expectedVersion?: number };

export type OrderedStop = RequestedStop & {
  sequence: number;
  hasCoordinates: boolean;
  excludedFromTotal: boolean;
};

/** A suggestion: nothing is saved until the order is confirmed. */
export type OptimizeRouteResponse = {
  method: RouteMethod;
  orderChosenBy: 'distance';
  distanceMetric: RouteDistanceMetric;
  distanceIsApproximate: true;
  trafficAffects: 'time_only';
  totalDistanceKm: number;
  totalDurationMin: number | null;
  excludedFromTotalCount: number;
  attribution?: string;
  orderedStops: OrderedStop[];
};

export type RouteMetricsStop = RequestedStop & {
  sequence: number;
  distanceToNextKm: number | null;
  durationToNextMin: number | null;
  excludedFromTotal: boolean;
};

export type RouteMetricsResponse =
  | { method: null; stops: [] }
  | {
      method: RouteMethod;
      distanceMetric: RouteDistanceMetric;
      totalDistanceKm: number | null;
      totalDurationMin: number | null;
      excludedFromTotalCount: number;
      attribution?: string;
      stops: RouteMetricsStop[];
    };
