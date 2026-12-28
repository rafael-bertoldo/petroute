import { Injectable } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { STORE_ADDRESS } from '../records/pickup-estimator.service';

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
