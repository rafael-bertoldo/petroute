import { Injectable, Logger } from '@nestjs/common';
import type { PickupStatus, ReturnStatus } from '@prisma/client';
import { ValidationException } from '../common/errors';
import { PrismaService } from '../prisma/prisma.service';
import { PickupEstimatorService, type GeocodeCoords } from '../records/pickup-estimator.service';
import { RealtimeService } from '../realtime/realtime.service';
import { ShopService } from '../shop/shop.service';
import { haversineKm, type GeoPoint } from './route-optimize.algorithm';
import { isPermutationOf, pointOf, stopKey, toRoutePlanWire, unlocatedLast, type PlanStop, type RoutePlanWire } from './route-plan';
import { RoutePlanService } from './route-plan.service';
import { roundKm, type MeasuredRoute } from './route-source';
import type {
  OptimizeRouteInput,
  OptimizeRouteResponse,
  ReorderRouteInput,
  RequestedStop,
  RouteMetricsResponse,
} from './routes.types';
import { StreetRoutingService } from './street-routing.service';
import { invalidOrder, invalidStops, MAX_STOPS, ROUTE_CHANGED_MESSAGE } from './routes.validation';

type StopRecord = {
  id: string;
  pickupStatus: PickupStatus;
  returnStatus: ReturnStatus;
  latitude: number | null;
  longitude: number | null;
};

function shopLocationRequired(): never {
  throw new ValidationException('Não foi possível otimizar a rota.', {
    shopAddress: 'Informe e salve o endereço da loja com localização no mapa antes de otimizar.',
  });
}

function isEligible(kind: RequestedStop['kind'], record: StopRecord): boolean {
  if (kind === 'pickup') {
    return record.pickupStatus === 'pendente' || record.pickupStatus === 'a_caminho';
  }
  return (
    record.pickupStatus === 'coletado' &&
    (record.returnStatus === 'pendente' || record.returnStatus === 'a_caminho')
  );
}

function assertStopCount(eligible: PlanStop[]): void {
  if (!eligible.length) invalidStops('Não há paradas para otimizar.');
  if (eligible.length > MAX_STOPS) invalidStops(`Máximo de ${MAX_STOPS} paradas por rota.`);
}

/** Request order wins ties; stops the client did not list follow in the server's stable order. */
function byRequestOrder(eligible: PlanStop[], requested: RequestedStop[] = []): PlanStop[] {
  const requestIndex = new Map(requested.map((stop, index) => [stopKey(stop), index]));
  const rank = (stop: PlanStop) => requestIndex.get(stopKey(stop)) ?? requested.length;
  return [...eligible].sort((a, b) => rank(a) - rank(b));
}

const TOMTOM_ATTRIBUTION = '© TomTom';

function attributionOf(route: Pick<MeasuredRoute, 'method'>): { attribution?: string } {
  return route.method === 'tomtom_shortest' ? { attribution: TOMTOM_ATTRIBUTION } : {};
}

/**
 * Without a shop location only the legs between stops exist: the total and the legs that
 * touch the shop are null, and nothing is sent to the provider.
 */
function measureWithoutShop(stops: GeoPoint[]) {
  const between = stops.slice(1).map((to, i) => ({ distanceKm: roundKm(haversineKm(stops[i], to)), durationMin: null }));
  return {
    method: 'haversine_straight_line' as const,
    distanceMetric: 'haversine_straight_line' as const,
    totalDistanceKm: null,
    totalDurationMin: null,
    legs: [null, ...between, null],
  };
}

type ShopGeocodeNegativeCache = {
  address: string;
  untilMs: number;
};

/** Route suggestion, saved order and on-demand metrics. Record status is never written here. */
@Injectable()
export class RoutesService {
  private readonly logger = new Logger(RoutesService.name);
  /** Avoid hammering Nominatim when a shop address repeatedly fails to geocode. */
  private readonly shopGeocodeNegative = new Map<string, ShopGeocodeNegativeCache>();
  private readonly shopGeocodeInFlight = new Map<string, Promise<GeocodeCoords | null>>();

  constructor(
    private readonly prisma: PrismaService,
    private readonly shop: ShopService,
    private readonly estimator: PickupEstimatorService,
    private readonly plans: RoutePlanService,
    private readonly routing: StreetRoutingService,
    private readonly realtime: RealtimeService,
  ) {}

  /** Suggests an order. Writes no plan and emits nothing, so drivers keep the saved list. */
  async optimize(shopId: string, userId: string, input: OptimizeRouteInput): Promise<OptimizeRouteResponse> {
    if (input.stops) this.assertEligible(input.stops, await this.loadRecords(shopId, input.stops));

    const eligible = await this.plans.eligible(shopId, this.plans.routeDate());
    // Checked before the depot so an empty day does not trigger a shop geocode.
    assertStopCount(eligible);
    const depot = await this.resolveShopLocation(shopId);

    const candidates = unlocatedLast(byRequestOrder(eligible, input.stops));
    const points = candidates.flatMap((stop) => pointOf(stop) ?? []);
    const route = await this.routing.suggest(`${shopId}:${userId}`, depot, points);
    const ordered = [...route.order.map((index) => candidates[index]), ...candidates.slice(points.length)];

    return {
      method: route.method,
      orderChosenBy: 'distance',
      distanceMetric: route.distanceMetric,
      distanceIsApproximate: true,
      trafficAffects: 'time_only',
      totalDistanceKm: route.totalDistanceKm,
      totalDurationMin: route.totalDurationMin,
      excludedFromTotalCount: candidates.length - points.length,
      ...attributionOf(route),
      orderedStops: ordered.map((stop, position) => {
        const hasCoordinates = pointOf(stop) !== null;
        return {
          recordId: stop.recordId,
          kind: stop.kind,
          sequence: position + 1,
          hasCoordinates,
          excludedFromTotal: !hasCoordinates,
        };
      }),
    };
  }

  /** Confirms a suggestion or saves a manual order. Never calls the map provider. */
  async reorder(shopId: string, input: ReorderRouteInput): Promise<{ routePlan: RoutePlanWire }> {
    const plan = await this.plans.write(shopId, this.plans.routeDate(), {
      expectedVersion: input.expectedVersion,
      source: input.source,
      arrange: (eligible) => {
        if (!isPermutationOf(input.stops, eligible)) invalidOrder(ROUTE_CHANGED_MESSAGE);
        return input.stops;
      },
    });
    this.publishRouteChanged(shopId);
    return { routePlan: toRoutePlanWire(plan) };
  }

  /** Distances of the saved order, computed on each call and never stored. */
  async metrics(shopId: string, actorId: string): Promise<RouteMetricsResponse> {
    const plan = await this.plans.read(shopId);
    if (!plan?.stops.length) return { method: null, stops: [] };

    const stops = unlocatedLast(plan.stops);
    const points = stops.flatMap((stop) => pointOf(stop) ?? []);
    const depot = await this.shop.getShopOriginCoords(shopId);
    const route = depot
      ? await this.routing.measure(`${shopId}:${actorId}`, depot, points)
      : measureWithoutShop(points);

    return {
      method: route.method,
      distanceMetric: route.distanceMetric,
      totalDistanceKm: route.totalDistanceKm,
      totalDurationMin: route.totalDurationMin,
      excludedFromTotalCount: stops.length - points.length,
      ...attributionOf(route),
      // Unlocated stops come last, so a located stop's position is also its leg index.
      stops: stops.map((stop, position) => {
        const hasCoordinates = position < points.length;
        const next = hasCoordinates ? route.legs[position + 1] : null;
        return {
          recordId: stop.recordId,
          kind: stop.kind,
          sequence: position + 1,
          distanceToNextKm: next?.distanceKm ?? null,
          durationToNextMin: next?.durationMin ?? null,
          excludedFromTotal: !hasCoordinates,
        };
      }),
    };
  }

  /** Call only after the plan transaction committed, so refetching clients see the new order. */
  private publishRouteChanged(shopId: string): void {
    this.realtime.emitToRoles(['driver', 'reception'], 'records.changed', { reason: 'route' }, shopId);
  }

  private async loadRecords(shopId: string, stops: RequestedStop[]): Promise<Map<string, StopRecord>> {
    const ids = [...new Set(stops.map((stop) => stop.recordId))];
    const rows: StopRecord[] = await this.prisma.petRecord.findMany({
      where: { shopId, id: { in: ids } },
      select: { id: true, pickupStatus: true, returnStatus: true, latitude: true, longitude: true },
    });
    const records = new Map(rows.map((row) => [row.id, row]));
    const unknown = ids.filter((id) => !records.has(id));
    if (unknown.length) invalidStops(`Cadastro não encontrado na loja. (${unknown.join(', ')})`);
    return records;
  }

  private assertEligible(stops: RequestedStop[], records: Map<string, StopRecord>): void {
    const rejected = stops
      .filter((stop) => !isEligible(stop.kind, records.get(stop.recordId)!))
      .map((stop) => `${stop.kind === 'pickup' ? 'coleta' : 'devolução'} ${stop.recordId}`);
    if (rejected.length) {
      invalidStops(`Status do cadastro não permite esta parada. (${rejected.join(', ')})`);
    }
  }

  /** Saved coordinates when present; otherwise one geocode of the saved address, persisted. */
  private async resolveShopLocation(shopId: string): Promise<GeocodeCoords> {
    const saved = await this.shop.getShopOriginCoords(shopId);
    if (saved) {
      this.shopGeocodeNegative.delete(shopId);
      return saved;
    }

    const shop = await this.prisma.shop.findUnique({ where: { id: shopId }, select: { address: true } });
    const address = shop?.address?.trim();
    if (!shop || !address) shopLocationRequired();

    const cachedMiss = this.shopGeocodeNegative.get(shopId);
    if (cachedMiss && cachedMiss.address === address && cachedMiss.untilMs > Date.now()) {
      shopLocationRequired();
    }

    const coords = await this.geocodeShopAddressOnce(shopId, address);
    if (!coords) {
      this.shopGeocodeNegative.set(shopId, {
        address,
        // Temporary/unavailable failures: short TTL; permanent-looking misses also short (no separate signal here).
        untilMs: Date.now() + 60_000,
      });
      shopLocationRequired();
    }

    this.shopGeocodeNegative.delete(shopId);
    // Matching on the address keeps a concurrent address change from receiving stale coordinates.
    await this.prisma.shop.updateMany({
      where: { id: shopId, address: shop.address },
      data: { latitude: coords.latitude, longitude: coords.longitude, geocodedAt: new Date() },
    });
    return coords;
  }

  private geocodeShopAddressOnce(shopId: string, address: string): Promise<GeocodeCoords | null> {
    const existing = this.shopGeocodeInFlight.get(shopId);
    if (existing) return existing;

    const pending = this.geocodeSafely(address).finally(() => {
      this.shopGeocodeInFlight.delete(shopId);
    });
    this.shopGeocodeInFlight.set(shopId, pending);
    return pending;
  }

  private async geocodeSafely(address: string): Promise<GeocodeCoords | null> {
    try {
      return await this.estimator.geocodeAddress(address);
    } catch (error) {
      this.logger.warn(`Shop address geocode failed: ${(error as Error)?.message ?? 'unknown error'}`);
      return null;
    }
  }
}
