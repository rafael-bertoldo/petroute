export type RouteStopKind = 'pickup' | 'return';
export type RoutePlanSource = 'optimized' | 'manual';
export type RouteMethod = 'tomtom_shortest' | 'haversine_straight_line';

export type RoutePlanStop = {
  sequence: number;
  recordId: string;
  kind: RouteStopKind;
  pickupTime: string;
  hasCoordinates: boolean;
  excludedFromTotal: boolean;
};

export type RoutePlan = {
  routeDate: string;
  version: number;
  source: RoutePlanSource;
  updatedAt: string;
  origin: 'shop';
  stops: RoutePlanStop[];
};

export type OrderedStop = {
  recordId: string;
  kind: RouteStopKind;
  sequence: number;
  hasCoordinates: boolean;
  excludedFromTotal: boolean;
};

export type OptimizeRouteResponse = {
  method: RouteMethod;
  orderChosenBy: 'distance';
  distanceMetric: string;
  distanceIsApproximate: true;
  trafficAffects: 'time_only';
  totalDistanceKm: number;
  totalDurationMin: number | null;
  excludedFromTotalCount: number;
  attribution?: string;
  orderedStops: OrderedStop[];
};

export type RouteMetricsStop = {
  recordId: string;
  kind: RouteStopKind;
  sequence: number;
  distanceToNextKm: number | null;
  durationToNextMin: number | null;
  excludedFromTotal: boolean;
};

export type RouteMetrics =
  | { method: null; stops: [] }
  | {
      method: RouteMethod;
      distanceMetric: string;
      totalDistanceKm: number | null;
      totalDurationMin: number | null;
      excludedFromTotalCount: number;
      attribution?: string;
      stops: RouteMetricsStop[];
    };

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isKind(value: unknown): value is RouteStopKind {
  return value === 'pickup' || value === 'return';
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

function readPlanStop(value: unknown): RoutePlanStop | null {
  if (!isObject(value) || !isKind(value.kind)) return null;
  if (typeof value.recordId !== 'string' || !value.recordId) return null;
  if (typeof value.pickupTime !== 'string') return null;
  if (!isFiniteNumber(value.sequence) || !Number.isInteger(value.sequence) || value.sequence < 1) return null;
  return {
    sequence: value.sequence,
    recordId: value.recordId,
    kind: value.kind,
    pickupTime: value.pickupTime,
    hasCoordinates: value.hasCoordinates === true,
    excludedFromTotal: value.excludedFromTotal === true,
  };
}

/** Missing or malformed plans become null so an old or partial payload never breaks the list. */
export function readRoutePlan(value: unknown): RoutePlan | null {
  if (value == null) return null;
  if (!isObject(value)) return null;
  if (typeof value.routeDate !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value.routeDate)) return null;
  if (!isFiniteNumber(value.version) || !Number.isInteger(value.version) || value.version < 1) return null;
  if (value.source !== 'optimized' && value.source !== 'manual') return null;
  if (typeof value.updatedAt !== 'string') return null;
  if (!Array.isArray(value.stops)) return null;
  const stops = value.stops.map(readPlanStop);
  if (stops.some((stop) => stop === null)) return null;
  return {
    routeDate: value.routeDate,
    version: value.version,
    source: value.source,
    updatedAt: value.updatedAt,
    origin: 'shop',
    stops: stops as RoutePlanStop[],
  };
}

export function readOptimizeResponse(value: unknown): OptimizeRouteResponse | null {
  if (!isObject(value)) return null;
  if (value.method !== 'tomtom_shortest' && value.method !== 'haversine_straight_line') return null;
  if (value.orderChosenBy !== 'distance') return null;
  if (typeof value.distanceMetric !== 'string') return null;
  if (!isFiniteNumber(value.totalDistanceKm)) return null;
  if (value.totalDurationMin !== null && !isFiniteNumber(value.totalDurationMin)) return null;
  if (!isFiniteNumber(value.excludedFromTotalCount)) return null;
  if (!Array.isArray(value.orderedStops)) return null;
  const orderedStops: OrderedStop[] = [];
  for (const item of value.orderedStops) {
    if (!isObject(item) || typeof item.recordId !== 'string' || !isKind(item.kind)) return null;
    if (!isFiniteNumber(item.sequence)) return null;
    orderedStops.push({
      recordId: item.recordId,
      kind: item.kind,
      sequence: item.sequence,
      hasCoordinates: item.hasCoordinates === true,
      excludedFromTotal: item.excludedFromTotal === true,
    });
  }
  return {
    method: value.method,
    orderChosenBy: 'distance',
    distanceMetric: value.distanceMetric,
    distanceIsApproximate: true,
    trafficAffects: 'time_only',
    totalDistanceKm: value.totalDistanceKm,
    totalDurationMin: value.totalDurationMin,
    excludedFromTotalCount: value.excludedFromTotalCount,
    ...(typeof value.attribution === 'string' ? { attribution: value.attribution } : {}),
    orderedStops,
  };
}

export function readRouteMetrics(value: unknown): RouteMetrics | null {
  if (!isObject(value)) return null;
  if (value.method === null) return { method: null, stops: [] };
  if (value.method !== 'tomtom_shortest' && value.method !== 'haversine_straight_line') return null;
  if (!Array.isArray(value.stops)) return null;
  const stops: RouteMetricsStop[] = [];
  for (const item of value.stops) {
    if (!isObject(item) || typeof item.recordId !== 'string' || !isKind(item.kind)) return null;
    if (!isFiniteNumber(item.sequence)) return null;
    stops.push({
      recordId: item.recordId,
      kind: item.kind,
      sequence: item.sequence,
      distanceToNextKm: item.distanceToNextKm === null || item.distanceToNextKm === undefined ? null : isFiniteNumber(item.distanceToNextKm) ? item.distanceToNextKm : null,
      durationToNextMin: item.durationToNextMin === null || item.durationToNextMin === undefined ? null : isFiniteNumber(item.durationToNextMin) ? item.durationToNextMin : null,
      excludedFromTotal: item.excludedFromTotal === true,
    });
  }
  return {
    method: value.method,
    distanceMetric: typeof value.distanceMetric === 'string' ? value.distanceMetric : value.method,
    totalDistanceKm: value.totalDistanceKm === null || value.totalDistanceKm === undefined ? null : isFiniteNumber(value.totalDistanceKm) ? value.totalDistanceKm : null,
    totalDurationMin: value.totalDurationMin === null || value.totalDurationMin === undefined ? null : isFiniteNumber(value.totalDurationMin) ? value.totalDurationMin : null,
    excludedFromTotalCount: isFiniteNumber(value.excludedFromTotalCount) ? value.excludedFromTotalCount : 0,
    ...(typeof value.attribution === 'string' ? { attribution: value.attribution } : {}),
    stops,
  };
}

export function formatKm(value: number): string {
  return value.toLocaleString('pt-BR', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
}

/** Street and straight-line numbers are never mixed in one sentence. */
export function formatRouteTotals(
  method: RouteMethod | null | undefined,
  totalDistanceKm: number | null | undefined,
  totalDurationMin: number | null | undefined,
): string {
  if (method === 'tomtom_shortest' && typeof totalDistanceKm === 'number') {
    const km = `${formatKm(totalDistanceKm)} km pelas ruas`;
    if (typeof totalDurationMin === 'number') {
      return `${km}, cerca de ${Math.round(totalDurationMin)} min com o trânsito de agora`;
    }
    return km;
  }
  if (method === 'haversine_straight_line' && typeof totalDistanceKm === 'number') {
    return `${formatKm(totalDistanceKm)} km em linha reta`;
  }
  return '';
}

export function stopKey(stop: { recordId: string; kind: RouteStopKind }): string {
  return `${stop.kind}:${stop.recordId}`;
}

export function moveStop<T>(stops: T[], from: number, to: number): T[] {
  if (from === to || from < 0 || to < 0 || from >= stops.length || to >= stops.length) return stops;
  const next = [...stops];
  const [item] = next.splice(from, 1);
  next.splice(to, 0, item);
  return next;
}
