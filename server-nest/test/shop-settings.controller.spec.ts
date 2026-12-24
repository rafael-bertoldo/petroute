import { ShopSettingsController } from '../src/shop-settings/shop-settings.controller';

describe('ShopSettingsController scoping', () => {
  function makeController(settings: Record<string, jest.Mock>) {
    return new ShopSettingsController(settings as any);
  }

  function authReq(shopId: string) {
    return { authUser: { id: 'user-1', email: 'a@test.com', role: 'reception', shopId } } as any;
  }

  it('getSettings uses authUser.shopId only', async () => {
    const settings = { getSettings: jest.fn().mockResolvedValue({ shop: { id: 'shop-a' } }) };
    const controller = makeController(settings);

    await controller.getSettings(authReq('shop-a'));

    expect(settings.getSettings).toHaveBeenCalledWith('shop-a');
    expect(settings.getSettings).not.toHaveBeenCalledWith('shop-b');
  });

  it('updateAddress ignores body.shopId and uses session shop', async () => {
    const settings = {
      updateAddress: jest.fn().mockResolvedValue({ shop: { id: 'shop-a', address: 'Rua X' } }),
    };
    const controller = makeController(settings);

    await expect(
      controller.updateAddress(
        { address: 'Rua X', shopId: 'shop-b' } as any,
        authReq('shop-a'),
      ),
    ).rejects.toMatchObject({ status: 422 });
    expect(settings.updateAddress).not.toHaveBeenCalled();
  });

  it('deleteTier scopes tier id to session shop', async () => {
    const settings = { deleteDeliveryFeeTier: jest.fn().mockResolvedValue(undefined) };
    const controller = makeController(settings);

    await controller.deleteTier('tier-b', authReq('shop-a'));

    expect(settings.deleteDeliveryFeeTier).toHaveBeenCalledWith('shop-a', 'tier-b');
  });

  it('createTier uses session shop even if client tries other ids', async () => {
    const settings = {
      createDeliveryFeeTier: jest.fn().mockResolvedValue({
        id: 't1',
        minKm: 1,
        maxKm: 10,
        feeAmount: 15,
      }),
    };
    const controller = makeController(settings);

    await controller.createTier({ minKm: 1, maxKm: 10, feeAmount: 15 }, authReq('shop-a'));

    expect(settings.createDeliveryFeeTier).toHaveBeenCalledWith('shop-a', {
      minKm: 1,
      maxKm: 10,
      feeAmount: 15,
    });
  });

  it('rejects unauthenticated requests', async () => {
    const settings = { getSettings: jest.fn() };
    const controller = makeController(settings);
    await expect(controller.getSettings({} as any)).rejects.toMatchObject({ status: 401 });
  });
});
