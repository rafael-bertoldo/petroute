import { isAuthEnforced } from '../auth/auth.config';
import type { ShopService } from './shop.service';

/**
 * Resolves the shop for a business operation.
 * With AUTH_ENFORCE=true, shopId from the authenticated actor is required — never
 * fall back to the seed/default shop (that would mix tenants).
 * With the flag off, keep the transitional default-shop fallback for legacy clients.
 */
export async function resolveShopIdOrDefault(
  shop: ShopService,
  shopId: string | undefined,
): Promise<string> {
  if (typeof shopId === 'string' && shopId.length > 0) return shopId;
  if (isAuthEnforced()) {
    throw Object.assign(new Error('shopId ausente com AUTH_ENFORCE ativo.'), {
      code: 'SHOP_SCOPE_REQUIRED',
    });
  }
  return shop.getDefaultShopId();
}
