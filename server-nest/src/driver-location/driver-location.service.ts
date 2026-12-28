import { Injectable, Logger } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { RealtimeService } from '../realtime/realtime.service';
import { ShopService } from '../shop/shop.service';
import { resolveShopIdOrDefault } from '../shop/resolve-shop-id';
import type { DriverLocationSnapshot, DriverLocationState, DriverLocationUpdateInput } from './driver-location.types';
import { validateDriverLocationUpdate } from './driver-location.validation';

const LOCATION_THROTTLE_MS = 5000;
const SINGLE_DRIVER_ID = 'single-driver';

@Injectable()
export class DriverLocationService {
  private readonly logger = new Logger(DriverLocationService.name);
  private readonly lastAcceptedAt = new Map<string, number>();
  private now: () => Date = () => new Date();

  constructor(
    private readonly prisma: PrismaService,
    private readonly realtime: RealtimeService,
    private readonly shop: ShopService,
  ) {}

  async resolveShopId(shopId?: string): Promise<string> {
    return resolveShopIdOrDefault(this.shop, shopId);
  }

  async isTrackingActive(shopId?: string): Promise<boolean> {
    const resolvedShopId = await this.resolveShopId(shopId);
    const [activeTrip, state] = await Promise.all([
      this.prisma.petRecord.findFirst({
        where: {
          shopId: resolvedShopId,
          OR: [{ pickupStatus: 'a_caminho' }, { returnStatus: 'a_caminho' }],
        },
        select: { id: true },
      }),
      this.prisma.appState.findUnique({
        where: { shopId: resolvedShopId },
        select: { returningToStore: true },
      }),
    ]);
    return Boolean(activeTrip) || Boolean(state?.returningToStore);
  }

  async getState(shopId?: string): Promise<DriverLocationState> {
    const resolvedShopId = await this.resolveShopId(shopId);
    const [tracking, state] = await Promise.all([
      this.isTrackingActive(resolvedShopId),
      this.prisma.appState.findUnique({ where: { shopId: resolvedShopId } }),
    ]);
    return {
      tracking,
      location: this.toSnapshot(state),
    };
  }

  consumeThrottle(socketId: string): boolean {
    const now = this.now().getTime();
    const previous = this.lastAcceptedAt.get(socketId) ?? 0;
    if (now - previous < LOCATION_THROTTLE_MS) return false;
    this.lastAcceptedAt.set(socketId, now);
    return true;
  }

  clearThrottle(socketId: string) {
    this.lastAcceptedAt.delete(socketId);
  }

  parseUpdate(payload: unknown): DriverLocationUpdateInput | null {
    return validateDriverLocationUpdate(payload);
  }

  async acceptUpdate(params: {
    shopId?: string;
    driverId?: string;
    socketId: string;
    payload: unknown;
  }): Promise<{ accepted: boolean; invalid: boolean; tracking: boolean; location: DriverLocationSnapshot | null }> {
    const parsed = this.parseUpdate(params.payload);
    if (!parsed) {
      return { accepted: false, invalid: true, tracking: false, location: null };
    }

    const resolvedShopId = await this.resolveShopId(params.shopId);
    const tracking = await this.isTrackingActive(resolvedShopId);
    if (!tracking) {
      return { accepted: false, invalid: false, tracking: false, location: null };
    }

    // Persist the client GPS time (not server clock) so out-of-order / cached
    // fixes cannot overwrite a newer position after reconnect or network delay.
    const gpsAt = new Date(parsed.timestamp);
    const existing = await this.prisma.appState.findUnique({
      where: { shopId: resolvedShopId },
      select: { lastLocationAt: true },
    });
    if (existing?.lastLocationAt && gpsAt.getTime() <= existing.lastLocationAt.getTime()) {
      this.logger.debug(
        `Ignoring stale driver location shop=${resolvedShopId} gps=${parsed.timestamp} last=${existing.lastLocationAt.toISOString()}`,
      );
      return { accepted: false, invalid: false, tracking: true, location: null };
    }

    if (!this.consumeThrottle(params.socketId)) {
      return { accepted: false, invalid: false, tracking: true, location: null };
    }

    const updatedAt = this.now();
    const driverId = params.driverId && params.driverId.length > 0 ? params.driverId : SINGLE_DRIVER_ID;
    await this.prisma.appState.upsert({
      where: { shopId: resolvedShopId },
      update: {
        lastLat: parsed.lat,
        lastLng: parsed.lng,
        lastAccuracyM: parsed.accuracyM,
        lastHeading: parsed.heading,
        lastSpeedMps: parsed.speedMps,
        lastLocationAt: gpsAt,
      },
      create: {
        shopId: resolvedShopId,
        returningToStore: false,
        lastLat: parsed.lat,
        lastLng: parsed.lng,
        lastAccuracyM: parsed.accuracyM,
        lastHeading: parsed.heading,
        lastSpeedMps: parsed.speedMps,
        lastLocationAt: gpsAt,
      },
    });

    const location: DriverLocationSnapshot = {
      driverId,
      lat: parsed.lat,
      lng: parsed.lng,
      accuracyM: parsed.accuracyM,
      heading: parsed.heading,
      speedMps: parsed.speedMps,
      timestamp: parsed.timestamp,
      updatedAt: updatedAt.toISOString(),
    };

    this.realtime.emitToRole('reception', 'driver.location.updated', location, resolvedShopId);
    this.logger.log(`Driver location updated shop=${resolvedShopId} driver=${driverId}`);
    return { accepted: true, invalid: false, tracking: true, location };
  }

  private toSnapshot(state: {
    lastLat: number | null;
    lastLng: number | null;
    lastAccuracyM: number | null;
    lastHeading: number | null;
    lastSpeedMps: number | null;
    lastLocationAt: Date | null;
  } | null): DriverLocationSnapshot | null {
    if (!state || state.lastLat == null || state.lastLng == null || !state.lastLocationAt) return null;
    return {
      driverId: SINGLE_DRIVER_ID,
      lat: state.lastLat,
      lng: state.lastLng,
      accuracyM: state.lastAccuracyM,
      heading: state.lastHeading,
      speedMps: state.lastSpeedMps,
      timestamp: state.lastLocationAt.toISOString(),
      updatedAt: state.lastLocationAt.toISOString(),
    };
  }
}
