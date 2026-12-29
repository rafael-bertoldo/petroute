import { Injectable } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import type { GeocodeCoords } from '../records/pickup-estimator.service';

/**
 * Fallback shop resolver used only when AUTH_ENFORCE=false (no request actor).
 * Returns the earliest shop by createdAt so legacy unauthenticated clients keep working.
 * With AUTH_ENFORCE=true, business routes must use the actor/JWT shopId — never this helper —
 * so self-service shops stay isolated from the default/seed shop.
 */
@Injectable()
export class ShopService {
  private cachedShopId: string | null = null;

  constructor(private readonly prisma: PrismaService) {}

  async getDefaultShopId(): Promise<string> {
    if (this.cachedShopId) return this.cachedShopId;
    const shop = await this.prisma.shop.findFirst({
      orderBy: { createdAt: 'asc' },
      select: { id: true },
    });
    if (!shop) {
      throw new Error(
        'Nenhuma loja encontrada. Execute o seed (npm run prisma:seed -w server-nest) antes de iniciar a API.',
      );
    }
    this.cachedShopId = shop.id;
    return shop.id;
  }

  /** Shop address used as routing origin for pickup estimates; null when unset. */
  async getShopOriginAddress(shopId: string): Promise<string | null> {
    const shop = await this.prisma.shop.findUnique({
      where: { id: shopId },
      select: { address: true },
    });
    const address = shop?.address?.trim();
    return address && address.length > 0 ? address : null;
  }

  /** Saved shop coordinates when present and valid (reuse instead of re-geocoding origin). */
  async getShopOriginCoords(shopId: string): Promise<GeocodeCoords | null> {
    const shop = await this.prisma.shop.findUnique({
      where: { id: shopId },
      select: { address: true, latitude: true, longitude: true },
    });
    if (!shop?.address?.trim()) return null;
    if (shop.latitude == null || shop.longitude == null) return null;
    const latitude = Number(shop.latitude);
    const longitude = Number(shop.longitude);
    if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) return null;
    if (latitude < -90 || latitude > 90 || longitude < -180 || longitude > 180) return null;
    return { latitude, longitude };
  }

  clearCache(): void {
    this.cachedShopId = null;
  }
}
