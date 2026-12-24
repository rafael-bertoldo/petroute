import { Prisma } from '@prisma/client';
import { ShopSettingsService } from '../src/shop-settings/shop-settings.service';

describe('ShopSettingsService', () => {
  const shopA = {
    id: 'shop-a',
    name: 'Loja A',
    address: 'Rua A, 1',
    latitude: -30.0,
    longitude: -51.2,
    geocodedAt: new Date('2026-12-24T10:00:00.000Z'),
  };
  const shopB = {
    id: 'shop-b',
    name: 'Loja B',
    address: 'Rua B, 2',
    latitude: -30.1,
    longitude: -51.3,
    geocodedAt: new Date('2026-12-24T10:00:00.000Z'),
  };

  const tierA = {
    id: 'tier-a',
    shopId: 'shop-a',
    minKm: 1,
    maxKm: 10,
    feeAmount: new Prisma.Decimal('15.00'),
    createdAt: new Date('2026-12-24T10:00:00.000Z'),
    updatedAt: new Date('2026-12-24T10:00:00.000Z'),
  };
  const tierB = {
    id: 'tier-b',
    shopId: 'shop-b',
    minKm: 1,
    maxKm: 8,
    feeAmount: new Prisma.Decimal('12.00'),
    createdAt: new Date('2026-12-24T10:00:00.000Z'),
    updatedAt: new Date('2026-12-24T10:00:00.000Z'),
  };

  function makeEstimator(geocodeResult: { latitude: number; longitude: number } | null = {
    latitude: -30.02,
    longitude: -51.21,
  }) {
    return {
      geocodeAddress: jest.fn().mockResolvedValue(geocodeResult),
    };
  }

  function makeService(prisma: any, estimator = makeEstimator()) {
    return new ShopSettingsService(prisma, estimator as any);
  }

  it('getSettings returns only the authenticated shop data', async () => {
    const prisma = {
      shop: {
        findUnique: jest.fn().mockResolvedValue(shopA),
      },
      deliveryFeeTier: {
        findMany: jest.fn().mockResolvedValue([tierA]),
      },
    };
    const service = makeService(prisma);

    const result = await service.getSettings('shop-a');

    expect(prisma.shop.findUnique).toHaveBeenCalledWith({
      where: { id: 'shop-a' },
      select: expect.any(Object),
    });
    expect(prisma.deliveryFeeTier.findMany).toHaveBeenCalledWith({
      where: { shopId: 'shop-a' },
      orderBy: [{ minKm: 'asc' }, { createdAt: 'asc' }],
    });
    expect(result.shop.id).toBe('shop-a');
    expect(result.deliveryFeeTiers).toHaveLength(1);
    expect(result.deliveryFeeTiers[0].feeAmount).toBe(15);
    expect(result.deliveryFeeBoundaryRule).toBe('half_open_min_inclusive_max_exclusive');
    expect(result.deliveryFeeResolutionPolicy).toEqual({
      belowLowestMinKm: 'use_lowest_tier_fee',
      insideBracket: 'half_open_min_inclusive_max_exclusive',
      atOrAboveHighestMaxKm: 'out_of_configured_range_manual_fee',
    });
  });

  it('updateAddress geocodes and persists coords for the auth shop only', async () => {
    const estimator = makeEstimator({ latitude: -30.05, longitude: -51.25 });
    const prisma = {
      shop: {
        findUnique: jest.fn().mockResolvedValue({ id: 'shop-a', address: shopA.address }),
        update: jest.fn().mockResolvedValue({
          ...shopA,
          address: 'Av. Nova, 100',
          latitude: -30.05,
          longitude: -51.25,
          geocodedAt: new Date('2026-12-24T12:00:00.000Z'),
        }),
      },
      deliveryFeeTier: {
        findMany: jest.fn().mockResolvedValue([]),
      },
    };
    const service = makeService(prisma, estimator);

    const result = await service.updateAddress('shop-a', { address: 'Av. Nova, 100' });

    expect(estimator.geocodeAddress).toHaveBeenCalledWith('Av. Nova, 100');
    expect(prisma.shop.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: 'shop-a' },
        data: expect.objectContaining({
          address: 'Av. Nova, 100',
          latitude: -30.05,
          longitude: -51.25,
        }),
      }),
    );
    expect(result.shop.address).toBe('Av. Nova, 100');
  });

  it('updateAddress keeps address when geocoding fails (null coords)', async () => {
    const estimator = makeEstimator(null);
    const prisma = {
      shop: {
        findUnique: jest.fn().mockResolvedValue({ id: 'shop-a', address: shopA.address }),
        update: jest.fn().mockResolvedValue({
          ...shopA,
          address: 'Endereço offline',
          latitude: null,
          longitude: null,
          geocodedAt: null,
        }),
      },
      deliveryFeeTier: {
        findMany: jest.fn().mockResolvedValue([]),
      },
    };
    const service = makeService(prisma, estimator);

    const result = await service.updateAddress('shop-a', { address: 'Endereço offline' });
    expect(result.shop.address).toBe('Endereço offline');
    expect(result.shop.latitude).toBeNull();
  });

  describe('cross-store isolation', () => {
    it('Store A cannot update Store B address (shopId comes only from caller)', async () => {
      const prisma = {
        shop: {
          findUnique: jest.fn().mockResolvedValue({ id: 'shop-a', address: shopA.address }),
          update: jest.fn().mockResolvedValue({ ...shopA, address: 'Novo' }),
        },
        deliveryFeeTier: { findMany: jest.fn().mockResolvedValue([]) },
      };
      const service = makeService(prisma);

      await service.updateAddress('shop-a', { address: 'Novo' });

      expect(prisma.shop.findUnique).toHaveBeenCalledWith({
        where: { id: 'shop-a' },
        select: { id: true, address: true },
      });
      expect(prisma.shop.update).toHaveBeenCalledWith(
        expect.objectContaining({ where: { id: 'shop-a' } }),
      );
      expect(prisma.shop.update.mock.calls[0][0].where.id).not.toBe('shop-b');
    });

    it('Store A cannot read Store B tiers via getSettings', async () => {
      const prisma = {
        shop: { findUnique: jest.fn().mockResolvedValue(shopA) },
        deliveryFeeTier: { findMany: jest.fn().mockResolvedValue([tierA]) },
      };
      const service = makeService(prisma);
      await service.getSettings('shop-a');
      expect(prisma.deliveryFeeTier.findMany).toHaveBeenCalledWith(
        expect.objectContaining({ where: { shopId: 'shop-a' } }),
      );
    });

    it('Store A cannot update Store B tier by id (scoped findFirst + updateMany)', async () => {
      const prisma = {
        deliveryFeeTier: {
          findFirst: jest
            .fn()
            .mockResolvedValueOnce(null) // shop-a looking up tier-b
            .mockResolvedValueOnce(tierB),
          updateMany: jest.fn(),
          findMany: jest.fn().mockResolvedValue([]),
        },
        shop: { findUnique: jest.fn() },
      };
      const service = makeService(prisma);

      await expect(
        service.updateDeliveryFeeTier('shop-a', 'tier-b', { feeAmount: 99 }),
      ).rejects.toMatchObject({ status: 404 });
      expect(prisma.deliveryFeeTier.findFirst).toHaveBeenCalledWith({
        where: { id: 'tier-b', shopId: 'shop-a' },
      });
      expect(prisma.deliveryFeeTier.updateMany).not.toHaveBeenCalled();
    });

    it('Store A cannot delete Store B tier by id', async () => {
      const prisma = {
        deliveryFeeTier: {
          deleteMany: jest.fn().mockResolvedValue({ count: 0 }),
        },
      };
      const service = makeService(prisma);

      await expect(service.deleteDeliveryFeeTier('shop-a', 'tier-b')).rejects.toMatchObject({
        status: 404,
      });
      expect(prisma.deliveryFeeTier.deleteMany).toHaveBeenCalledWith({
        where: { id: 'tier-b', shopId: 'shop-a' },
      });
    });

    it('replaceDeliveryFeeTiers only deletes/creates rows for the auth shop', async () => {
      const createdRows = [
        {
          id: 'new-1',
          shopId: 'shop-a',
          minKm: 1,
          maxKm: 10,
          feeAmount: new Prisma.Decimal('15.00'),
          createdAt: new Date(),
          updatedAt: new Date(),
        },
      ];
      const tx = {
        deliveryFeeTier: {
          deleteMany: jest.fn().mockResolvedValue({ count: 1 }),
          createMany: jest.fn().mockResolvedValue({ count: 1 }),
          findMany: jest.fn().mockResolvedValue(createdRows),
        },
      };
      const prisma = {
        shop: { findUnique: jest.fn().mockResolvedValue({ id: 'shop-a' }) },
        $transaction: jest.fn(async (fn: any) => fn(tx)),
      };
      const service = makeService(prisma);

      await service.replaceDeliveryFeeTiers('shop-a', [{ minKm: 1, maxKm: 10, feeAmount: 15 }]);

      expect(tx.deliveryFeeTier.deleteMany).toHaveBeenCalledWith({ where: { shopId: 'shop-a' } });
      expect(tx.deliveryFeeTier.createMany).toHaveBeenCalledWith({
        data: [
          expect.objectContaining({
            shopId: 'shop-a',
            minKm: 1,
            maxKm: 10,
          }),
        ],
      });
      expect(tx.deliveryFeeTier.deleteMany.mock.calls[0][0].where.shopId).not.toBe('shop-b');
    });

    it('createDeliveryFeeTier always persists shopId from auth, never from input', async () => {
      const prisma = {
        shop: { findUnique: jest.fn().mockResolvedValue({ id: 'shop-a' }) },
        deliveryFeeTier: {
          findMany: jest.fn().mockResolvedValue([]),
          create: jest.fn().mockResolvedValue({
            ...tierA,
            id: 'tier-new',
            minKm: 10,
            maxKm: 15,
            feeAmount: new Prisma.Decimal('20.00'),
          }),
        },
      };
      const service = makeService(prisma);

      await service.createDeliveryFeeTier('shop-a', { minKm: 10, maxKm: 15, feeAmount: 20 });

      expect(prisma.deliveryFeeTier.create).toHaveBeenCalledWith({
        data: expect.objectContaining({ shopId: 'shop-a', minKm: 10, maxKm: 15 }),
      });
    });
  });

  it('rejects overlapping create against existing shop tiers', async () => {
    const prisma = {
      shop: { findUnique: jest.fn().mockResolvedValue({ id: 'shop-a' }) },
      deliveryFeeTier: {
        findMany: jest.fn().mockResolvedValue([tierA]),
        create: jest.fn(),
      },
    };
    const service = makeService(prisma);

    await expect(
      service.createDeliveryFeeTier('shop-a', { minKm: 5, maxKm: 12, feeAmount: 18 }),
    ).rejects.toMatchObject({ status: 422 });
    expect(prisma.deliveryFeeTier.create).not.toHaveBeenCalled();
  });

  it('allows adjacent create (10–15 after 1–10)', async () => {
    const prisma = {
      shop: { findUnique: jest.fn().mockResolvedValue({ id: 'shop-a' }) },
      deliveryFeeTier: {
        findMany: jest.fn().mockResolvedValue([tierA]),
        create: jest.fn().mockResolvedValue({
          id: 'tier-2',
          shopId: 'shop-a',
          minKm: 10,
          maxKm: 15,
          feeAmount: new Prisma.Decimal('20.00'),
          createdAt: new Date(),
          updatedAt: new Date(),
        }),
      },
    };
    const service = makeService(prisma);

    const tier = await service.createDeliveryFeeTier('shop-a', {
      minKm: 10,
      maxKm: 15,
      feeAmount: 20,
    });
    expect(tier.minKm).toBe(10);
    expect(tier.feeAmount).toBe(20);
  });
});
