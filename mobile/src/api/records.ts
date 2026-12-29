/**
 * Driver-facing record operations.
 *
 * Only the three endpoints the driver app needs are implemented:
 * - `GET /records`         → `getState`
 * - `PATCH /records/:id`   → `updateRecordStatus`
 * - `PATCH /state`         → `setReturningToStore`
 *
 * Create/details/delete are reception-only and intentionally absent. There is
 * also no mutation hook here: card A7 owns mutations, optimistic updates and
 * error UX. These functions are plain services so they stay testable without a
 * React tree.
 */

import { readRouteMetrics, readRoutePlan, type RouteMetrics } from '../lib/route';
import { request } from './client';
import { ApiError } from './errors';
import type {
  AppState,
  PetRecord,
  PaymentStatus,
  PickupStatus,
  ReturnStatus,
  RecordStatusPatch,
} from './types';

export const LIST_ERROR_MESSAGE = 'Não foi possível carregar os cadastros.';
export const STATUS_ERROR_MESSAGE = 'Não foi possível atualizar o status.';

const PICKUP_STATUSES: readonly PickupStatus[] = ['pendente', 'a_caminho', 'coletado'];
const RETURN_STATUSES: readonly ReturnStatus[] = ['pendente', 'a_caminho', 'entregue'];
const PAYMENT_STATUSES: readonly PaymentStatus[] = ['pago', 'pendente', 'indo_para_banho'];

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isNullableNumber(value: unknown): value is number | null {
  return value === null || typeof value === 'number';
}

function isOneOf<T extends string>(value: unknown, allowed: readonly T[]): value is T {
  return typeof value === 'string' && (allowed as readonly string[]).includes(value);
}

/**
 * Validates one serialized `PetRecord` from the API. Mirrors the fields of
 * `types.ts` (the actual wire shape), which is stricter than the web guard:
 * the driver app never accepts a half-shaped record.
 */
export function isPetRecord(value: unknown): value is PetRecord {
  if (!isPlainObject(value)) {
    return false;
  }

  return (
    typeof value.id === 'string' &&
    typeof value.tutor === 'string' &&
    typeof value.address === 'string' &&
    Array.isArray(value.pets) &&
    value.pets.every((pet) => typeof pet === 'string') &&
    typeof value.pickupDate === 'string' &&
    typeof value.pickupTime === 'string' &&
    (value.observations === null || typeof value.observations === 'string') &&
    isOneOf(value.paymentStatus, PAYMENT_STATUSES) &&
    typeof value.paid === 'boolean' &&
    isNullableNumber(value.outstandingAmount) &&
    isNullableNumber(value.estimatedRoundTripDistanceKm) &&
    isNullableNumber(value.estimatedRoundTripDurationMin) &&
    isOneOf(value.pickupStatus, PICKUP_STATUSES) &&
    isOneOf(value.returnStatus, RETURN_STATUSES) &&
    (value.latitude === undefined || isNullableNumber(value.latitude)) &&
    (value.longitude === undefined || isNullableNumber(value.longitude)) &&
    (value.serviceStatus === null || value.serviceStatus === 'em_servico') &&
    typeof value.createdAt === 'string' &&
    typeof value.completed === 'boolean'
  );
}

function readRecord(payload: unknown): PetRecord {
  if (isPlainObject(payload) && isPetRecord(payload.record)) {
    return payload.record;
  }
  throw new ApiError('INTERNAL_ERROR', STATUS_ERROR_MESSAGE);
}

/**
 * Optional additive field from `GET /records`. Older servers omit it; treat
 * blank strings as absent so the Waze offer never fires without a real address.
 */
function readShopAddress(payload: Record<string, unknown>): string | null | undefined {
  if (!('shopAddress' in payload)) {
    return undefined;
  }
  const value = payload.shopAddress;
  if (value === null) {
    return null;
  }
  if (typeof value !== 'string') {
    return null;
  }
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
}

/** `GET /api/records` — the only endpoint polled by the driver app. */
export async function getState(signal?: AbortSignal): Promise<AppState> {
  const payload = await request('/records', {
    signal,
    fallbackMessage: LIST_ERROR_MESSAGE,
  });

  if (isPlainObject(payload)) {
    const { items, returningToStore } = payload;
    if (
      Array.isArray(items) &&
      items.every(isPetRecord) &&
      typeof returningToStore === 'boolean'
    ) {
      const shopAddress = readShopAddress(payload);
      const routePlan = readRoutePlan(payload.routePlan);
      return {
        items,
        returningToStore,
        ...(shopAddress === undefined ? {} : { shopAddress }),
        routePlan,
      };
    }
  }

  throw new ApiError('INTERNAL_ERROR', LIST_ERROR_MESSAGE);
}

/**
 * `PATCH /api/records/:id` — sends only the provided status fields. The
 * backend is the authority on transition validity (`422` + `fields`).
 */
export async function updateRecordStatus(
  id: string,
  patch: RecordStatusPatch,
): Promise<PetRecord> {
  const body: RecordStatusPatch = {};
  if (patch.pickupStatus !== undefined) {
    body.pickupStatus = patch.pickupStatus;
  }
  if (patch.returnStatus !== undefined) {
    body.returnStatus = patch.returnStatus;
  }

  const payload = await request(`/records/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    body,
    fallbackMessage: STATUS_ERROR_MESSAGE,
  });

  return readRecord(payload);
}

/** `PATCH /api/state` — toggles the global `Retornando a loja` flag. */
export async function setReturningToStore(value: boolean): Promise<boolean> {
  const payload = await request('/state', {
    method: 'PATCH',
    body: { returningToStore: value },
    fallbackMessage: STATUS_ERROR_MESSAGE,
  });

  if (isPlainObject(payload) && typeof payload.returningToStore === 'boolean') {
    return payload.returningToStore;
  }

  throw new ApiError('INTERNAL_ERROR', STATUS_ERROR_MESSAGE);
}

const METRICS_ERROR_MESSAGE = 'Não foi possível carregar as distâncias da rota.';

/** `GET /api/routes/metrics` — saved order only. 404 means an older server. */
export async function getRouteMetrics(signal?: AbortSignal): Promise<RouteMetrics | null> {
  try {
    const payload = await request('/routes/metrics', {
      signal,
      fallbackMessage: METRICS_ERROR_MESSAGE,
    });
    return readRouteMetrics(payload);
  } catch (error) {
    if (error instanceof ApiError && error.status === 404) {
      return null;
    }
    throw error;
  }
}
