import { Injectable, Logger } from '@nestjs/common';
import type { GeoPoint } from './route-optimize.algorithm';
import { directedTourCost, optimizeAsymmetricTour, sameOrder } from './asymmetric-tsp';
import { STREET_MATRIX_MAX_STOPS, chunkWalk, eulerianCircuit } from './eulerian-walk';
import { HaversineRouteSource, roundKm, type MeasuredRoute, type SuggestedRoute } from './route-source';
import { MEASURE_TIMEOUT_MS, TomTomRouteError, TomTomRouteSource, type TomTomFailureReason } from './tomtom-route-source';
import { TomTomUsageService } from './tomtom-usage.service';

export type FallbackReason = TomTomFailureReason | 'no_key' | 'cap' | 'rate_limit';

/** One 25-stop optimize can reserve 7 TomTom calls; keep room for a second click and metrics. */
export const RATE_LIMIT_REQUESTS = 40;
export const RATE_LIMIT_WINDOW_MS = 60_000;
export const OPTIMIZE_DEADLINE_MS = 20_000;
export const CHUNK_CONCURRENCY = 2;

function stopOrder(nodes: number[]): number[] {
  return nodes.map((node) => node - 1);
}

function fromStops(order: number[]): number[] {
  return order.map((index) => index + 1);
}

function withMatrixKm(order: number[], dist: number[][]): SuggestedRoute {
  return {
    method: 'tomtom_shortest',
    distanceMetric: 'tomtom_road',
    totalDistanceKm: roundKm(directedTourCost(fromStops(order), dist) / 1000),
    totalDurationMin: null,
    legs: [],
    order,
  };
}

function pickShorter(a: MeasuredRoute, b: MeasuredRoute): MeasuredRoute {
  if (a.totalDistanceKm < b.totalDistanceKm) return a;
  if (b.totalDistanceKm < a.totalDistanceKm) return b;
  const aTime = a.totalDurationMin ?? Number.POSITIVE_INFINITY;
  const bTime = b.totalDurationMin ?? Number.POSITIVE_INFINITY;
  return aTime <= bTime ? a : b;
}

/** Street routing through TomTom when a key, the rate limit and the caps allow it, else Haversine. */
@Injectable()
export class StreetRoutingService {
  private readonly logger = new Logger(StreetRoutingService.name);
  private readonly straightLine = new HaversineRouteSource();
  /** Per requester and per process: another API instance keeps its own window. */
  private readonly recentCalls = new Map<string, number[]>();
  // Injectable fields (not constructor params) so Nest DI metadata is unaffected.
  private fetchImpl: typeof fetch = (input, init) => fetch(input, init);
  private now: () => number = () => Date.now();
  private yieldFn: () => Promise<void> = () => new Promise((resolve) => setImmediate(resolve));

  constructor(private readonly usage: TomTomUsageService) {}

  async suggest(requester: string, depot: GeoPoint, stops: GeoPoint[]): Promise<SuggestedRoute> {
    const straight = await this.straightLine.suggest(depot, stops);
    if (!stops.length) return straight;

    const fallback = (reason: FallbackReason) => {
      this.logger.warn(`Street routing fallback reason=${reason}`);
      return straight;
    };

    const apiKey = process.env.TOMTOM_API_KEY?.trim();
    if (!apiKey) return fallback('no_key');

    const deadline = this.now() + OPTIMIZE_DEADLINE_MS;
    const remaining = () => deadline - this.now();
    if (remaining() <= 0) return fallback('timeout');

    if (stops.length > STREET_MATRIX_MAX_STOPS) {
      return this.measureChosen(requester, apiKey, depot, stops, straight.order, remaining, fallback);
    }

    const points = [depot, ...stops];
    const chunks = chunkWalk(eulerianCircuit(points.length));
    if (!chunks.length) return fallback('invalid_payload');
    if (!this.takeRateSlots(requester, chunks.length)) return fallback('rate_limit');
    if (!(await this.usage.reserve(chunks.length))) return fallback('cap');

    let dist: number[][];
    try {
      dist = await this.collectMatrix(apiKey, points, chunks, remaining);
      if (remaining() <= 0) throw new TomTomRouteError('timeout');
    } catch (error) {
      return fallback(error instanceof TomTomRouteError ? error.reason : 'invalid_payload');
    }

    const streetNodes = await optimizeAsymmetricTour(dist, { now: () => this.now(), yieldFn: this.yieldFn });
    const streetOrder = stopOrder(streetNodes);
    const withoutTime = () => withMatrixKm(streetOrder, dist);

    const candidates = sameOrder(streetOrder, straight.order)
      ? [streetOrder]
      : [streetOrder, straight.order];

    if (remaining() <= 0) return withoutTime();
    if (!this.takeRateSlots(requester, candidates.length)) return withoutTime();
    if (!(await this.usage.reserve(candidates.length))) return withoutTime();

    try {
      const measured = await this.measureAll(apiKey, depot, stops, candidates, remaining);
      const winner = measured.reduce(pickShorter);
      const order = candidates[measured.indexOf(winner)];
      return { ...winner, order };
    } catch {
      return withoutTime();
    }
  }

  async measure(requester: string, depot: GeoPoint, stops: GeoPoint[]): Promise<MeasuredRoute> {
    if (!stops.length) return this.straightLine.measure(depot, stops);

    const fallback = async (reason: FallbackReason) => {
      this.logger.warn(`Street routing fallback reason=${reason}`);
      return this.straightLine.measure(depot, stops);
    };

    const apiKey = process.env.TOMTOM_API_KEY?.trim();
    if (!apiKey) return fallback('no_key');
    if (!this.takeRateSlots(requester, 1)) return fallback('rate_limit');
    if (!(await this.usage.reserve(1))) return fallback('cap');

    try {
      return await new TomTomRouteSource(apiKey, this.fetchImpl).measure(depot, stops, MEASURE_TIMEOUT_MS);
    } catch (error) {
      return fallback(error instanceof TomTomRouteError ? error.reason : 'invalid_payload');
    }
  }

  private async measureChosen(
    requester: string,
    apiKey: string,
    depot: GeoPoint,
    stops: GeoPoint[],
    order: number[],
    remaining: () => number,
    fallback: (reason: FallbackReason) => SuggestedRoute | Promise<SuggestedRoute>,
  ): Promise<SuggestedRoute> {
    if (!this.takeRateSlots(requester, 1)) return fallback('rate_limit');
    if (!(await this.usage.reserve(1))) return fallback('cap');
    if (remaining() <= 0) return fallback('timeout');
    try {
      const measured = await new TomTomRouteSource(apiKey, this.fetchImpl).measure(
        depot,
        order.map((index) => stops[index]),
        remaining(),
      );
      return { ...measured, order };
    } catch (error) {
      return fallback(error instanceof TomTomRouteError ? error.reason : 'invalid_payload');
    }
  }

  private async collectMatrix(
    apiKey: string,
    points: GeoPoint[],
    chunks: number[][],
    remaining: () => number,
  ): Promise<number[][]> {
    const n = points.length;
    const dist = Array.from({ length: n }, () => Array<number>(n).fill(Number.NaN));
    const source = new TomTomRouteSource(apiKey, this.fetchImpl);
    const meters = await mapPool(chunks, CHUNK_CONCURRENCY, async (chunk) => {
      if (remaining() <= 0) throw new TomTomRouteError('timeout');
      const locations = chunk.map((node) => points[node]);
      return { chunk, legs: await source.legMeters(locations, remaining()) };
    });

    for (const { chunk, legs } of meters) {
      if (legs.length !== chunk.length - 1) throw new TomTomRouteError('invalid_payload');
      for (let i = 0; i < legs.length; i += 1) {
        dist[chunk[i]][chunk[i + 1]] = legs[i];
      }
    }

    for (let from = 0; from < n; from += 1) {
      for (let to = 0; to < n; to += 1) {
        if (from !== to && !Number.isFinite(dist[from][to])) throw new TomTomRouteError('invalid_payload');
      }
    }
    return dist;
  }

  private measureAll(
    apiKey: string,
    depot: GeoPoint,
    stops: GeoPoint[],
    orders: number[][],
    remaining: () => number,
  ): Promise<MeasuredRoute[]> {
    const source = new TomTomRouteSource(apiKey, this.fetchImpl);
    return mapPool(orders, CHUNK_CONCURRENCY, async (order) => {
      if (remaining() <= 0) throw new TomTomRouteError('timeout');
      return source.measure(depot, order.map((index) => stops[index]), remaining());
    });
  }

  private takeRateSlots(requester: string, count: number): boolean {
    if (count <= 0) return true;
    const now = this.now();
    const recent = (this.recentCalls.get(requester) ?? []).filter((at) => now - at < RATE_LIMIT_WINDOW_MS);
    if (recent.length + count > RATE_LIMIT_REQUESTS) {
      this.recentCalls.set(requester, recent);
      return false;
    }
    for (let i = 0; i < count; i += 1) recent.push(now);
    this.recentCalls.set(requester, recent);
    return true;
  }
}

async function mapPool<T, R>(items: T[], limit: number, fn: (item: T, index: number) => Promise<R>): Promise<R[]> {
  const results = new Array<R>(items.length);
  let next = 0;
  const worker = async () => {
    while (next < items.length) {
      const index = next;
      next += 1;
      results[index] = await fn(items[index], index);
    }
  };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, () => worker()));
  return results;
}
