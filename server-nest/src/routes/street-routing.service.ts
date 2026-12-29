import { Injectable, Logger } from '@nestjs/common';
import type { GeoPoint } from './route-optimize.algorithm';
import { HaversineRouteSource, type MeasuredRoute, type RouteSource, type SuggestedRoute } from './route-source';
import { TomTomRouteError, TomTomRouteSource, type TomTomFailureReason } from './tomtom-route-source';
import { TomTomUsageService } from './tomtom-usage.service';

export type FallbackReason = TomTomFailureReason | 'no_key' | 'cap' | 'rate_limit';

export const RATE_LIMIT_REQUESTS = 10;
export const RATE_LIMIT_WINDOW_MS = 60_000;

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

  constructor(private readonly usage: TomTomUsageService) {}

  suggest(requester: string, depot: GeoPoint, stops: GeoPoint[]): Promise<SuggestedRoute> {
    return this.route(requester, stops.length, (source) => source.suggest(depot, stops));
  }

  measure(requester: string, depot: GeoPoint, stops: GeoPoint[]): Promise<MeasuredRoute> {
    return this.route(requester, stops.length, (source) => source.measure(depot, stops));
  }

  private async route<T>(requester: string, stopCount: number, run: (source: RouteSource) => Promise<T>): Promise<T> {
    if (!stopCount) return run(this.straightLine);

    const fallback = (reason: FallbackReason) => {
      this.logger.warn(`Street routing fallback reason=${reason}`);
      return run(this.straightLine);
    };

    const apiKey = process.env.TOMTOM_API_KEY?.trim();
    if (!apiKey) return fallback('no_key');
    if (!this.takeRateSlot(requester)) return fallback('rate_limit');
    // Reserved last, so the counter only moves when an HTTP call is about to be made.
    if (!(await this.usage.reserve())) return fallback('cap');

    try {
      return await run(new TomTomRouteSource(apiKey, this.fetchImpl));
    } catch (error) {
      return fallback(error instanceof TomTomRouteError ? error.reason : 'invalid_payload');
    }
  }

  private takeRateSlot(requester: string): boolean {
    const now = this.now();
    const recent = (this.recentCalls.get(requester) ?? []).filter((at) => now - at < RATE_LIMIT_WINDOW_MS);
    const allowed = recent.length < RATE_LIMIT_REQUESTS;
    if (allowed) recent.push(now);
    this.recentCalls.set(requester, recent);
    return allowed;
  }
}
