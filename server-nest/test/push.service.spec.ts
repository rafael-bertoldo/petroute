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
});
