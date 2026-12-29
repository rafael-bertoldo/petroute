import { Injectable, Logger } from '@nestjs/common';
import type { PickupStatus, ReturnStatus } from '@prisma/client';
import { ValidationException } from '../common/errors';
import { PrismaService } from '../prisma/prisma.service';
import { PickupEstimatorService, type GeocodeCoords } from '../records/pickup-estimator.service';
import { ShopService } from '../shop/shop.service';
import { optimizeStops } from './route-optimize.algorithm';
import type { OptimizeRouteInput, OptimizeRouteResponse, RequestedStop } from './routes.types';
import { invalidStops } from './routes.validation';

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

type ShopGeocodeNegativeCache = {
  address: string;
  untilMs: number;
};

/** Suggestion only: never writes order/status and never emits realtime events. */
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
  ) {}

  async optimize(shopId: string, input: OptimizeRouteInput): Promise<OptimizeRouteResponse> {
    const records = await this.loadRecords(shopId, input.stops);
    this.assertEligible(input.stops, records);
    const depot = await this.resolveShopLocation(shopId);

    const result = optimizeStops({
      depot,
      stops: input.stops.map((stop, index) => {
        const record = records.get(stop.recordId)!;
        return {
          id: stop.recordId,
          kind: stop.kind,
          index,
          latitude: record.latitude,
          longitude: record.longitude,
        };
      }),
    });

    return {
      distanceMetric: 'haversine_straight_line',
      distanceIsApproximate: true,
      totalDistanceKm: result.totalDistanceKm,
      excludedFromTotalCount: result.excludedFromTotalCount,
      shop: { latitude: depot.latitude, longitude: depot.longitude },
      orderedStops: result.orderedStops.map((stop, position) => {
        const located = stop.latitude != null && stop.longitude != null;
        return {
          recordId: stop.id,
          kind: stop.kind,
          sequence: position + 1,
          hasCoordinates: located,
          latitude: located ? stop.latitude : null,
          longitude: located ? stop.longitude : null,
          excludedFromTotal: !located,
        };
      }),
    };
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
