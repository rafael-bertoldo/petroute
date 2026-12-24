import { DashboardController } from '../src/dashboard/dashboard.controller';

describe('DashboardController', () => {
  function authReq(shopId: string) {
    return { authUser: { id: 'user-1', email: 'a@test.com', role: 'reception', shopId } } as any;
  }

  it('getMetrics uses authUser.shopId only and ignores query shopId', async () => {
    const dashboard = {
      getMetrics: jest.fn().mockResolvedValue({ todayTotals: { petsCount: 1 } }),
    };
    const controller = new DashboardController(dashboard as any);
    const req = {
      ...authReq('shop-a'),
      query: { shopId: 'shop-b', storeId: 'shop-evil' },
    };

    await controller.getMetrics(req as any);

    expect(dashboard.getMetrics).toHaveBeenCalledWith('shop-a');
    expect(dashboard.getMetrics).not.toHaveBeenCalledWith('shop-b');
  });

  it('rejects unauthenticated requests without a shopId on the session', async () => {
    const dashboard = { getMetrics: jest.fn() };
    const controller = new DashboardController(dashboard as any);

    await expect(controller.getMetrics({} as any)).rejects.toMatchObject({
      response: { error: { code: 'UNAUTHORIZED' } },
    });
    expect(dashboard.getMetrics).not.toHaveBeenCalled();
  });
});
