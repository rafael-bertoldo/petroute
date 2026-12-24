import { Injectable } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { STORE_ADDRESS } from '../records/pickup-estimator.service';

/**
 * Transitional helper for AUTH-01 (single-shop runtime, no request identity yet).
 * Resolves and caches the default shop id so existing endpoints keep working after
 * shopId becomes required. AUTH-02+ will replace this with request-scoped shop context.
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

  /** Address used as routing origin for pickup estimates; falls back to legacy default. */
  async getShopOriginAddress(shopId: string): Promise<string> {
    const shop = await this.prisma.shop.findUnique({
      where: { id: shopId },
      select: { address: true },
    });
    const address = shop?.address?.trim();
    return address && address.length > 0 ? address : STORE_ADDRESS;
  }

  clearCache(): void {
    this.cachedShopId = null;
  }
}
