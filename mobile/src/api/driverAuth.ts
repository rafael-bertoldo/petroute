/**
 * Driver device binding API.
 *
 * Frozen contract (AUTH-03):
 * - `POST /auth/driver/claim` with invite code + stable device id returns the
 *   plaintext device token once. The token is saved by the caller in
 *   SecureStore and is never logged here.
 * - `GET /auth/driver/me` validates the stored token on bootstrap.
 */

import { Platform } from 'react-native';

import { request } from './client';
import { ApiError } from './errors';
import { REVOKED_MESSAGE } from '../auth/unauthorized';

export type DriverPlatform = 'android' | 'ios';

export type DriverDevice = {
  id: string;
  shopId: string;
  label: string | null;
  platform: DriverPlatform;
  deviceId: string | null;
  createdAt: string;
};

/**
 * `GET /auth/driver/me` does not return `createdAt` (CONTRATO). Claim does.
 * `createdAt` is null when the session payload omits it.
 */
export type DriverSessionDevice = Omit<DriverDevice, 'createdAt'> & {
  createdAt: string | null;
  lastSeenAt: string | null;
  revokedAt: string | null;
};

export type ClaimResponse = {
  token: string;
  device: DriverDevice;
};

export type ClaimDriverDeviceInput = {
  code: string;
  deviceId: string;
  deviceLabel?: string;
};

const INVALID_INVITE_MESSAGE = 'Convite inválido ou expirado.';
const GENERIC_CLAIM_MESSAGE = 'Não foi possível vincular o aparelho. Tente novamente.';
const GENERIC_SESSION_MESSAGE = 'Não foi possível validar o aparelho. Tente novamente.';

const INVITE_ERROR_MESSAGES: Record<string, string> = {
  DRIVER_INVITE_INVALID: INVALID_INVITE_MESSAGE,
  INVITE_INVALID: INVALID_INVITE_MESSAGE,
  BAD_REQUEST: INVALID_INVITE_MESSAGE,
  INVITE_EXPIRED: 'Convite expirado. Solicite um novo convite.',
  DRIVER_INVITE_EXPIRED: 'Convite expirado. Solicite um novo convite.',
  INVITE_ALREADY_USED: 'Este convite já foi usado. Solicite um novo convite.',
  DRIVER_INVITE_USED: 'Este convite já foi usado. Solicite um novo convite.',
  INVITE_REVOKED: REVOKED_MESSAGE,
  DRIVER_INVITE_REVOKED: REVOKED_MESSAGE,
};

export function getPlatform(): DriverPlatform {
  return Platform.OS === 'ios' ? 'ios' : 'android';
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function nonEmptyString(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0;
}

function isDriverPlatform(value: unknown): value is DriverPlatform {
  return value === 'android' || value === 'ios';
}

function readDriverDevice(value: unknown): DriverDevice | null {
  if (!isObject(value)) return null;
  const { id, shopId, label, platform, deviceId, createdAt } = value;
  if (
    !nonEmptyString(id) ||
    !nonEmptyString(shopId) ||
    !isDriverPlatform(platform) ||
    !nonEmptyString(createdAt) ||
    !(label === null || nonEmptyString(label)) ||
    !(deviceId === null || nonEmptyString(deviceId))
  ) {
    return null;
  }
  return { id, shopId, label, platform, deviceId, createdAt };
}

function readSessionDevice(value: unknown): DriverSessionDevice | null {
  if (!isObject(value)) return null;
  const { id, shopId, label, platform, deviceId, createdAt, lastSeenAt, revokedAt } = value;
  if (
    !nonEmptyString(id) ||
    !nonEmptyString(shopId) ||
    !isDriverPlatform(platform) ||
    !(label === null || nonEmptyString(label)) ||
    !(deviceId === null || nonEmptyString(deviceId)) ||
    !(createdAt === undefined || createdAt === null || nonEmptyString(createdAt)) ||
    !(lastSeenAt === null || nonEmptyString(lastSeenAt)) ||
    !(revokedAt === null || nonEmptyString(revokedAt))
  ) {
    return null;
  }
  return {
    id,
    shopId,
    label,
    platform,
    deviceId,
    createdAt: nonEmptyString(createdAt) ? createdAt : null,
    lastSeenAt,
    revokedAt,
  };
}

/**
 * True for a rejected `GET /auth/driver/me` (HTTP 401 or a revoked session).
 * Do not use this for claim: a 401 there is an invalid invite, not a revoke.
 */
export function isRevokedSessionError(error: unknown): boolean {
  return error instanceof ApiError && (error.status === 401 || error.code === 'DEVICE_UNAUTHORIZED');
}

/** Maps backend error codes to pt-BR states shown on the binding screen. */
export function getInviteErrorMessage(error: unknown): string {
  if (error instanceof ApiError) {
    const mapped = INVITE_ERROR_MESSAGES[error.code];
    if (mapped) return mapped;
    if (error.isNetworkError) return 'Sem conexão. Verifique sua internet e tente novamente.';
    return error.message || GENERIC_CLAIM_MESSAGE;
  }
  return GENERIC_CLAIM_MESSAGE;
}

export async function claimDriverDevice(
  input: ClaimDriverDeviceInput,
): Promise<ClaimResponse> {
  const payload = await request('/auth/driver/claim', {
    method: 'POST',
    body: {
      code: input.code,
      platform: getPlatform(),
      deviceId: input.deviceId,
      ...(input.deviceLabel ? { deviceLabel: input.deviceLabel } : {}),
    },
    fallbackMessage: INVALID_INVITE_MESSAGE,
    // A 401 here means "invalid invite", not "revoked device": keep the claim
    // error on screen instead of clearing a token/navigating away.
    handleUnauthorized: false,
  });

  if (!isObject(payload) || !nonEmptyString(payload.token)) {
    throw new ApiError('INTERNAL_ERROR', GENERIC_CLAIM_MESSAGE);
  }
  const device = readDriverDevice(payload.device);
  if (!device) {
    throw new ApiError('INTERNAL_ERROR', GENERIC_CLAIM_MESSAGE);
  }
  return { token: payload.token, device };
}

export async function getDriverSession(): Promise<DriverSessionDevice> {
  const payload = await request('/auth/driver/me', {
    fallbackMessage: GENERIC_SESSION_MESSAGE,
    // Bootstrap handles its own 401 message; avoid a duplicate UI transition.
    handleUnauthorized: false,
  });

  if (!isObject(payload)) {
    throw new ApiError('INTERNAL_ERROR', GENERIC_SESSION_MESSAGE);
  }
  const device = readSessionDevice(payload.device);
  if (!device) {
    throw new ApiError('INTERNAL_ERROR', GENERIC_SESSION_MESSAGE);
  }
  if (device.revokedAt) {
    throw new ApiError('DEVICE_UNAUTHORIZED', REVOKED_MESSAGE, {}, false, 401);
  }
  return device;
}
