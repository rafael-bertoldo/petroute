/**
 * TomTom Routing API v1 `calculateRoute`. Sends coordinates only. Results are handed to the
 * caller and never stored, cached or logged; errors carry a reason code and nothing else,
 * because provider messages may contain the request URL.
 */

import type { GeoPoint } from './route-optimize.algorithm';
import { roundKm, type MeasuredRoute, type RouteSource, type SuggestedRoute } from './route-source';

export type TomTomFailureReason =
  | 'timeout'
  | 'http_429'
  | 'http_4xx'
  | 'http_5xx'
  | 'invalid_payload'
  | 'incomplete_permutation';

export class TomTomRouteError extends Error {
  constructor(readonly reason: TomTomFailureReason) {
    super(reason);
  }
}

export const TOMTOM_TIMEOUT_MS = 5000;

const BASE_URL = 'https://api.tomtom.com/routing/1/calculateRoute';

type Totals = { meters: number; seconds: number };

function fail(reason: TomTomFailureReason): never {
  throw new TomTomRouteError(reason);
}

function asObject(value: unknown): Record<string, unknown> {
  if (typeof value !== 'object' || value === null) fail('invalid_payload');
  return value as Record<string, unknown>;
}

function isMeasure(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0;
}

function totalsOf(part: unknown): Totals {
  const { lengthInMeters, travelTimeInSeconds } = asObject(asObject(part).summary);
  if (!isMeasure(lengthInMeters) || !isMeasure(travelTimeInSeconds)) fail('invalid_payload');
  return { meters: lengthInMeters, seconds: travelTimeInSeconds };
}

function firstRoute(body: unknown): Record<string, unknown> {
  const { routes } = asObject(body);
  if (!Array.isArray(routes) || !routes.length) fail('invalid_payload');
  return asObject(routes[0]);
}

function measured(totals: Totals, legs: Totals[]): MeasuredRoute {
  return {
    method: 'tomtom_shortest',
    distanceMetric: 'tomtom_road',
    totalDistanceKm: roundKm(totals.meters / 1000),
    totalDurationMin: Math.round(totals.seconds / 60),
    legs: legs.map((leg) => ({ distanceKm: roundKm(leg.meters / 1000), durationMin: Math.round(leg.seconds / 60) })),
  };
}

/**
 * `providedIndex` and `optimizedIndex` are 0-based positions in the waypoint list (origin and
 * destination excluded): the waypoint whose `optimizedIndex` is k is visited k-th.
 */
export function visitOrder(optimizedWaypoints: unknown, waypointCount: number): number[] {
  if (optimizedWaypoints === undefined && waypointCount === 1) return [0];
  if (!Array.isArray(optimizedWaypoints) || optimizedWaypoints.length !== waypointCount) {
    fail('incomplete_permutation');
  }

  const isIndex = (value: unknown): value is number =>
    typeof value === 'number' && Number.isInteger(value) && value >= 0 && value < waypointCount;
  const order = new Array<number>(waypointCount).fill(-1);
  const seen = new Set<number>();
  for (const item of optimizedWaypoints as unknown[]) {
    const { providedIndex, optimizedIndex } = (item ?? {}) as Record<string, unknown>;
    if (!isIndex(providedIndex) || !isIndex(optimizedIndex)) fail('incomplete_permutation');
    if (seen.has(providedIndex) || order[optimizedIndex] !== -1) fail('incomplete_permutation');
    seen.add(providedIndex);
    order[optimizedIndex] = providedIndex;
  }
  return order;
}

export class TomTomRouteSource implements RouteSource {
  constructor(
    private readonly apiKey: string,
    private readonly fetchImpl: typeof fetch,
    private readonly timeoutMs: number = TOMTOM_TIMEOUT_MS,
  ) {}

  async suggest(depot: GeoPoint, stops: GeoPoint[]): Promise<SuggestedRoute> {
    const body = await this.calculateRoute(depot, stops, true);
    const order = visitOrder(asObject(body).optimizedWaypoints, stops.length);
    return { ...measured(totalsOf(firstRoute(body)), []), order };
  }

  async measure(depot: GeoPoint, stops: GeoPoint[]): Promise<MeasuredRoute> {
    const route = firstRoute(await this.calculateRoute(depot, stops, false));
    const { legs } = route;
    if (!Array.isArray(legs) || legs.length !== stops.length + 1) fail('invalid_payload');
    return measured(totalsOf(route), legs.map(totalsOf));
  }

  private async calculateRoute(depot: GeoPoint, stops: GeoPoint[], computeBestOrder: boolean): Promise<unknown> {
    const locations = [depot, ...stops, depot].map((point) => `${point.latitude},${point.longitude}`).join(':');
    // Routing API v1 documents the key as the `key` query parameter. The URL is never logged.
    const query = new URLSearchParams({
      key: this.apiKey,
      computeBestOrder: String(computeBestOrder),
      routeType: 'shortest',
      traffic: 'true',
      travelMode: 'car',
      routeRepresentation: 'summaryOnly',
    });
    const signal = AbortSignal.timeout(this.timeoutMs);

    let response: Response;
    try {
      response = await this.fetchImpl(`${BASE_URL}/${locations}/json?${query}`, {
        redirect: 'error',
        signal,
      });
    } catch {
      // Network failures have no status; they share the bucket of an unreachable provider.
      fail(signal.aborted ? 'timeout' : 'http_5xx');
    }

    if (response.status === 429) fail('http_429');
    if (response.status >= 500) fail('http_5xx');
    if (!response.ok) fail('http_4xx');

    try {
      return await response.json();
    } catch {
      fail(signal.aborted ? 'timeout' : 'invalid_payload');
    }
  }
}
