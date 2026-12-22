/**
 * Driver push registration.
 *
 * AUTH-04: `POST/DELETE /api/push/register` require the driver device bearer
 * when `AUTH_ENFORCE=true`. The shared `request()` helper adds
 * `Authorization: Bearer <deviceToken>` when a device is bound and owns the
 * 401 path. The body never includes `shopId`.
 */

import { request } from './client';

export type PushPlatform = 'android' | 'ios';

export type RegisterPushInput = {
  token: string;
  platform: PushPlatform;
  deviceId: string;
};

const REGISTER_FALLBACK = 'Não foi possível registrar as notificações.';
const UNREGISTER_FALLBACK = 'Não foi possível cancelar as notificações.';

export async function registerPushToken(input: RegisterPushInput): Promise<void> {
  await request('/push/register', {
    method: 'POST',
    body: {
      token: input.token,
      platform: input.platform,
      deviceId: input.deviceId,
      client: 'driver',
    },
    fallbackMessage: REGISTER_FALLBACK,
  });
}

export async function unregisterPushToken(token: string): Promise<void> {
  await request('/push/register', {
    method: 'DELETE',
    body: { token },
    fallbackMessage: UNREGISTER_FALLBACK,
  });
}
