/**
 * TomTom Routing API v1 `calculateRoute`. Coordinates only. Results are handed
 * to the caller and never stored, cached or logged. Errors carry a reason code
 * because provider messages may contain the request URL.
 */

import type { GeoPoint } from './route-optimize.algorithm';
import { MAX_LEGS_PER_REQUEST, MAX_WAYPOINTS } from './eulerian-walk';
import { roundKm, type MeasuredRoute, type RouteSource, type SuggestedRoute } from './route-source';

export type TomTomFailureReason =
  | 'timeout'
  | 'http_429'
  | 'http_4xx'
  | 'http_5xx'
  | 'invalid_payload';

export class TomTomRouteError extends Error {
  constructor(readonly reason: TomTomFailureReason) {
    super(reason);
  }
}

export const MEASURE_TIMEOUT_MS = 5000;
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

export function locationPath(points: GeoPoint[]): string {
  return points.map((point) => `${point.latitude},${point.longitude}`).join(':');
}

export class TomTomRouteSource implements RouteSource {
  constructor(
    private readonly apiKey: string,
    private readonly fetchImpl: typeof fetch,
  ) {}

  /** Not used for street ordering; Haversine covers the RouteSource slot. */
  async suggest(_depot: GeoPoint, _stops: GeoPoint[]): Promise<SuggestedRoute> {
    fail('invalid_payload');
  }

  async measure(depot: GeoPoint, stops: GeoPoint[], timeoutMs: number = MEASURE_TIMEOUT_MS): Promise<MeasuredRoute> {
    const locations = [depot, ...stops, depot];
    const route = firstRoute(await this.calculateRoute(locations, timeoutMs));
    const { legs } = route;
    if (!Array.isArray(legs) || legs.length !== locations.length - 1) fail('invalid_payload');
    return measured(totalsOf(route), legs.map(totalsOf));
  }

  /** Directed leg lengths only. Times are discarded: later legs are hours ahead. */
  async legMeters(locations: GeoPoint[], timeoutMs: number): Promise<number[]> {
    if (locations.length > MAX_WAYPOINTS + 2) fail('invalid_payload');
    const route = firstRoute(await this.calculateRoute(locations, timeoutMs));
    const { legs } = route;
    if (!Array.isArray(legs) || legs.length !== locations.length - 1) fail('invalid_payload');
    return legs.map((leg) => totalsOf(leg).meters);
  }

  private async calculateRoute(locations: GeoPoint[], timeoutMs: number): Promise<unknown> {
    if (locations.length < 2) fail('invalid_payload');
    if (locations.length - 2 > MAX_WAYPOINTS) fail('invalid_payload');
    if (locations.length - 1 > MAX_LEGS_PER_REQUEST) fail('invalid_payload');

    // Routing API v1 documents the key as the `key` query parameter. The URL is never logged.
    const query = new URLSearchParams({
      key: this.apiKey,
      routeType: 'fastest',
      traffic: 'true',
      travelMode: 'car',
      routeRepresentation: 'summaryOnly',
    });
    const signal = AbortSignal.timeout(Math.max(1, timeoutMs));

    let response: Response;
    try {
      response = await this.fetchImpl(`${BASE_URL}/${locationPath(locations)}/json?${query}`, {
        redirect: 'error',
        signal,
      });
    } catch {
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
