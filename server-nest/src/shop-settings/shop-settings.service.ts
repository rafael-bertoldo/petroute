import { HttpException, HttpStatus, Injectable, Logger } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { ValidationException } from '../common/errors';
import { PrismaService } from '../prisma/prisma.service';
import { PickupEstimatorService } from '../records/pickup-estimator.service';
import {
  findOverlappingPair,
  type AddressPatch,
  type DeliveryFeeTierInput,
  type DeliveryFeeTierUpdateInput,
} from './shop-settings.validation';

function shopNotFound(): never {
  throw new HttpException(
    { error: { code: 'NOT_FOUND', message: 'Loja não encontrada.' } },
    HttpStatus.NOT_FOUND,
  );
}

function tierNotFound(): never {
  throw new HttpException(
    { error: { code: 'NOT_FOUND', message: 'Faixa de taxa não encontrada.' } },
    HttpStatus.NOT_FOUND,
  );
}

export type PublicDeliveryFeeTier = {
  id: string;
  minKm: number;
  maxKm: number;
  feeAmount: number;
  createdAt: string;
  updatedAt: string;
};

export type PublicShopSettings = {
  shop: {
    id: string;
    name: string;
    address: string | null;
    latitude: number | null;
    longitude: number | null;
    geocodedAt: string | null;
  };
  deliveryFeeTiers: PublicDeliveryFeeTier[];
  /** Documented boundary rule for clients. */
  deliveryFeeBoundaryRule: 'half_open_min_inclusive_max_exclusive';
  /**
   * Product policy for resolving a distance against configured tiers.
   * Not applied to dashboard/delivery flows in this release — documented for future reuse.
   */
  deliveryFeeResolutionPolicy: {
    belowLowestMinKm: 'use_lowest_tier_fee';
    /** Non-highest tiers use [min, max); the highest tier uses [min, max]. */
    insideBracket: 'half_open_except_highest_max_inclusive';
    aboveHighestMaxKm: 'out_of_configured_range_manual_fee';
  };
};

@Injectable()
export class ShopSettingsService {
  private readonly logger = new Logger(ShopSettingsService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly estimator: PickupEstimatorService,
  ) {}

  async getSettings(shopId: string): Promise<PublicShopSettings> {
    const shop = await this.prisma.shop.findUnique({
      where: { id: shopId },
      select: {
        id: true,
        name: true,
        address: true,
        latitude: true,
        longitude: true,
        geocodedAt: true,
      },
    });
    if (!shop) shopNotFound();

    const tiers = await this.prisma.deliveryFeeTier.findMany({
      where: { shopId },
      orderBy: [{ minKm: 'asc' }, { createdAt: 'asc' }],
    });

    return this.toPublicSettings(shop, tiers);
  }

  async updateAddress(shopId: string, patch: AddressPatch): Promise<PublicShopSettings> {
    const existing = await this.prisma.shop.findUnique({
      where: { id: shopId },
      select: { id: true, address: true },
    });
    if (!existing) shopNotFound();

    const geocode = await this.geocodeSafely(patch.address);
    const updated = await this.prisma.shop.update({
      where: { id: shopId },
      data: {
        address: patch.address,
        latitude: geocode.latitude,
        longitude: geocode.longitude,
        geocodedAt: geocode.geocodedAt,
      },
      select: {
        id: true,
        name: true,
        address: true,
        latitude: true,
        longitude: true,
        geocodedAt: true,
      },
    });

    const tiers = await this.prisma.deliveryFeeTier.findMany({
      where: { shopId },
      orderBy: [{ minKm: 'asc' }, { createdAt: 'asc' }],
    });

    return this.toPublicSettings(updated, tiers);
  }

  async createDeliveryFeeTier(shopId: string, input: DeliveryFeeTierInput): Promise<PublicDeliveryFeeTier> {
    await this.assertShopExists(shopId);
    await this.assertNoOverlap(shopId, input);
    const created = await this.prisma.deliveryFeeTier.create({
      data: {
        shopId,
        minKm: input.minKm,
        maxKm: input.maxKm,
        feeAmount: new Prisma.Decimal(input.feeAmount.toFixed(2)),
      },
    });
    return this.serializeTier(created);
  }

  async updateDeliveryFeeTier(
    shopId: string,
    tierId: string,
    patch: DeliveryFeeTierUpdateInput,
  ): Promise<PublicDeliveryFeeTier> {
    const existing = await this.prisma.deliveryFeeTier.findFirst({
      where: { id: tierId, shopId },
    });
    if (!existing) tierNotFound();

    const next = {
      minKm: patch.minKm ?? existing.minKm,
      maxKm: patch.maxKm ?? existing.maxKm,
      feeAmount:
        patch.feeAmount ??
        (typeof existing.feeAmount === 'number'
          ? existing.feeAmount
          : Number(existing.feeAmount.toString())),
    };
    if (!(next.maxKm > next.minKm)) {
      throw new ValidationException('Não foi possível atualizar a faixa de taxa.', {
        maxKm: 'A quilometragem máxima deve ser maior que a mínima.',
      });
    }

    await this.assertNoOverlap(shopId, next, tierId);

    const updated = await this.prisma.deliveryFeeTier.updateMany({
      where: { id: tierId, shopId },
      data: {
        minKm: next.minKm,
        maxKm: next.maxKm,
        feeAmount: new Prisma.Decimal(Number(next.feeAmount).toFixed(2)),
      },
    });
    if (updated.count !== 1) tierNotFound();

    const row = await this.prisma.deliveryFeeTier.findFirst({ where: { id: tierId, shopId } });
    if (!row) tierNotFound();
    return this.serializeTier(row);
  }

  async deleteDeliveryFeeTier(shopId: string, tierId: string): Promise<void> {
    const deleted = await this.prisma.deliveryFeeTier.deleteMany({
      where: { id: tierId, shopId },
    });
    if (deleted.count !== 1) tierNotFound();
  }

  async replaceDeliveryFeeTiers(shopId: string, tiers: DeliveryFeeTierInput[]): Promise<PublicDeliveryFeeTier[]> {
    await this.assertShopExists(shopId);
    const overlap = findOverlappingPair(tiers);
    if (overlap) {
      throw new ValidationException('Não foi possível salvar as faixas de taxa.', {
        tiers: `As faixas ${overlap.a + 1} e ${overlap.b + 1} se sobrepõem. Use intervalos semiabertos [mín, máx) sem sobreposição (ex.: 1–10 e 10–15).`,
      });
    }

    const created = await this.prisma.$transaction(async (tx) => {
      await tx.deliveryFeeTier.deleteMany({ where: { shopId } });
      if (tiers.length === 0) return [];
      await tx.deliveryFeeTier.createMany({
        data: tiers.map((tier) => ({
          shopId,
          minKm: tier.minKm,
          maxKm: tier.maxKm,
          feeAmount: new Prisma.Decimal(tier.feeAmount.toFixed(2)),
        })),
      });
      return tx.deliveryFeeTier.findMany({
        where: { shopId },
        orderBy: [{ minKm: 'asc' }, { createdAt: 'asc' }],
      });
    });

    return created.map((tier) => this.serializeTier(tier));
  }

  private async assertShopExists(shopId: string): Promise<void> {
    const shop = await this.prisma.shop.findUnique({ where: { id: shopId }, select: { id: true } });
    if (!shop) shopNotFound();
  }

  private async assertNoOverlap(
    shopId: string,
    candidate: { minKm: number; maxKm: number },
    excludeTierId?: string,
  ): Promise<void> {
    const existing = await this.prisma.deliveryFeeTier.findMany({
      where: { shopId },
      select: { id: true, minKm: true, maxKm: true },
    });
    const others = existing.filter((tier) => tier.id !== excludeTierId);
    for (const tier of others) {
      if (candidate.minKm < tier.maxKm && tier.minKm < candidate.maxKm) {
        throw new ValidationException('Não foi possível salvar a faixa de taxa.', {
          tiers: `A faixa se sobrepõe a outra faixa existente (${tier.minKm}–${tier.maxKm} km). Use intervalos semiabertos [mín, máx) (ex.: 1–10 e 10–15).`,
        });
      }
    }
  }

  private async geocodeSafely(address: string): Promise<{
    latitude: number | null;
    longitude: number | null;
    geocodedAt: Date | null;
  }> {
    try {
      const coords = await this.estimator.geocodeAddress(address);
      if (!coords) {
        this.logger.warn(`Shop address geocode returned no result for address length=${address.length}`);
        return { latitude: null, longitude: null, geocodedAt: null };
      }
      return { latitude: coords.latitude, longitude: coords.longitude, geocodedAt: new Date() };
    } catch (error) {
      this.logger.warn(`Shop address geocode failed: ${(error as Error)?.message ?? 'unknown error'}`);
      return { latitude: null, longitude: null, geocodedAt: null };
    }
  }

  private toPublicSettings(
    shop: {
      id: string;
      name: string;
      address: string | null;
      latitude: number | null;
      longitude: number | null;
      geocodedAt: Date | null;
    },
    tiers: Array<{
      id: string;
      minKm: number;
      maxKm: number;
      feeAmount: Prisma.Decimal | number;
      createdAt: Date;
      updatedAt: Date;
    }>,
  ): PublicShopSettings {
    return {
      shop: this.serializeShop(shop),
      deliveryFeeTiers: tiers.map((tier) => this.serializeTier(tier)),
      deliveryFeeBoundaryRule: 'half_open_min_inclusive_max_exclusive',
      deliveryFeeResolutionPolicy: {
        belowLowestMinKm: 'use_lowest_tier_fee',
        insideBracket: 'half_open_except_highest_max_inclusive',
        aboveHighestMaxKm: 'out_of_configured_range_manual_fee',
      },
    };
  }

  private serializeShop(shop: {
    id: string;
    name: string;
    address: string | null;
    latitude: number | null;
    longitude: number | null;
    geocodedAt: Date | null;
  }) {
    return {
      id: shop.id,
      name: shop.name,
      address: shop.address,
      latitude: shop.latitude == null ? null : Number(shop.latitude),
      longitude: shop.longitude == null ? null : Number(shop.longitude),
      geocodedAt: shop.geocodedAt instanceof Date ? shop.geocodedAt.toISOString() : shop.geocodedAt,
    };
  }

  private serializeTier(tier: {
    id: string;
    minKm: number;
    maxKm: number;
    feeAmount: Prisma.Decimal | number;
    createdAt: Date;
    updatedAt: Date;
  }): PublicDeliveryFeeTier {
    const feeAmount =
      typeof tier.feeAmount === 'number' ? tier.feeAmount : Number(tier.feeAmount.toString());
    return {
      id: tier.id,
      minKm: Number(tier.minKm),
      maxKm: Number(tier.maxKm),
      feeAmount,
      createdAt: tier.createdAt.toISOString(),
      updatedAt: tier.updatedAt.toISOString(),
    };
  }
}
