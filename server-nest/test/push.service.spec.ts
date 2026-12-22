import { PushService } from '../src/push/push.service';

describe('PushService', () => {
  afterEach(() => {
    jest.restoreAllMocks();
  });

  function makeShop() {
    return { getDefaultShopId: jest.fn().mockResolvedValue('shop-1') };
  }

  it('sends high-priority notifications on the matching Android channel', async () => {
    const prisma = {
      pushDevice: {
        findMany: jest.fn().mockResolvedValue([{ token: 'ExpoPushToken[test-token]' }]),
      },
    };
    const fetchMock = jest.spyOn(global, 'fetch').mockResolvedValue({
      ok: true,
    } as Response);
    const service = new PushService(prisma as never, makeShop() as never);

    await service.sendToDrivers({
      title: 'Novo pet na agenda',
      body: 'Tutor: Ana — Pets: Rex',
      channelId: 'pet-created',
      data: { event: 'pet.created', eventId: 'evt-1', recordId: 'rec-1' },
    });

    expect(prisma.pushDevice.findMany).toHaveBeenCalledWith({
      where: { client: 'driver', shopId: 'shop-1' },
      select: { token: true },
    });
    expect(fetchMock).toHaveBeenCalledWith(
      'https://exp.host/--/api/v2/push/send',
      expect.objectContaining({
        method: 'POST',
        body: JSON.stringify([{
          to: 'ExpoPushToken[test-token]',
          sound: 'default',
          priority: 'high',
          channelId: 'pet-created',
          title: 'Novo pet na agenda',
          body: 'Tutor: Ana — Pets: Rex',
          data: { event: 'pet.created', eventId: 'evt-1', recordId: 'rec-1' },
        }]),
      }),
    );
  });

  it('registers and unregisters inside the given shop', async () => {
    const upsert = jest.fn().mockResolvedValue({});
    const deleteMany = jest.fn().mockResolvedValue({ count: 1 });
    const shop = { getDefaultShopId: jest.fn() };
    const service = new PushService({ pushDevice: { upsert, deleteMany } } as never, shop as never);

    await service.register({
      token: 'ExponentPushToken[abc]',
      platform: 'android',
      deviceId: 'device-a',
      client: 'driver',
    }, 'shop-a');
    await service.unregister('ExponentPushToken[abc]', 'shop-a', 'device-a');

    expect(shop.getDefaultShopId).not.toHaveBeenCalled();
    expect(upsert).toHaveBeenCalledWith(expect.objectContaining({
      create: expect.objectContaining({ shopId: 'shop-a', deviceId: 'device-a' }),
      update: expect.objectContaining({ shopId: 'shop-a', deviceId: 'device-a' }),
    }));
    expect(deleteMany).toHaveBeenCalledWith({
      where: { token: 'ExponentPushToken[abc]', shopId: 'shop-a', deviceId: 'device-a' },
    });
  });

  it('keeps the default shop when register is called without an actor shop', async () => {
    const upsert = jest.fn().mockResolvedValue({});
    const shop = makeShop();
    const service = new PushService({ pushDevice: { upsert } } as never, shop as never);

    await service.register({
      token: 'ExponentPushToken[abc]',
      platform: 'ios',
      deviceId: 'device-a',
      client: 'driver',
    });

    expect(shop.getDefaultShopId).toHaveBeenCalled();
    expect(upsert).toHaveBeenCalledWith(expect.objectContaining({
      create: expect.objectContaining({ shopId: 'shop-1' }),
    }));
  });
});
