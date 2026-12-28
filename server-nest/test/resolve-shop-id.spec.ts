import { resolveShopIdOrDefault } from '../src/shop/resolve-shop-id';

describe('resolveShopIdOrDefault', () => {
  const originalEnv = process.env;

  afterEach(() => {
    process.env = originalEnv;
  });

  it('returns the provided shopId', async () => {
    process.env = { ...originalEnv, AUTH_ENFORCE: 'true' };
    const shop = { getDefaultShopId: jest.fn() };
    await expect(resolveShopIdOrDefault(shop as never, 'shop-a')).resolves.toBe('shop-a');
    expect(shop.getDefaultShopId).not.toHaveBeenCalled();
  });

  it('fails closed when AUTH_ENFORCE is on and shopId is missing', async () => {
    process.env = { ...originalEnv, AUTH_ENFORCE: 'true' };
    const shop = { getDefaultShopId: jest.fn() };
    await expect(resolveShopIdOrDefault(shop as never, undefined)).rejects.toMatchObject({
      code: 'SHOP_SCOPE_REQUIRED',
      message: 'shopId ausente com AUTH_ENFORCE ativo.',
    });
    expect(shop.getDefaultShopId).not.toHaveBeenCalled();
  });

  it('falls back to the default shop when AUTH_ENFORCE is off', async () => {
    process.env = { ...originalEnv, AUTH_ENFORCE: 'false' };
    const shop = { getDefaultShopId: jest.fn().mockResolvedValue('shop-default') };
    await expect(resolveShopIdOrDefault(shop as never, undefined)).resolves.toBe('shop-default');
  });
});
