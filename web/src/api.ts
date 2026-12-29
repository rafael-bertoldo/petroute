import type {
  AppState,
  CancelDriverInviteResponse,
  CreateDriverInviteResponse,
  CreateRecordInput,
  DashboardDayMetrics,
  DashboardMetrics,
  DashboardPeriodTotals,
  DeliveryFeeSuggestion,
  DeliveryFeeTier,
  DeliveryFeeTierInput,
  DriverDevice,
  DriverInvite,
  DriverInviteStatus,
  PetRecord,
  PaymentStatus,
  PickupStatus,
  ReturnStatus,
  RevokeDriverDeviceResponse,
  DriverLocationSnapshot,
  DriverLocationState,
  ShopSettings,
} from './types';
import { getAccessToken, refreshAccessTokenOnce, clearAccessToken, getApiUrl, notifyUnauthorized } from './authSession';
import { toPublicDriverDevice, toPublicDriverInvite } from './driverInvites';
import {
  readOptimizeResponse,
  readRouteMetrics,
  readRoutePlan,
  type OptimizeRouteResponse,
  type RouteMetrics,
  type RoutePlan,
  type RoutePlanSource,
  type RouteStopKind,
} from './route';

export const API_URL = getApiUrl();

export type RecordField =
  | 'tutor'
  | 'address'
  | 'cep'
  | 'pets'
  | 'pickupDate'
  | 'pickupTime'
  | 'observations'
  | 'paid'
  | 'paymentStatus'
  | 'outstandingAmount'
  | 'deliveryFeeAmount'
  | 'pickupStatus'
  | 'returnStatus'
  | 'returningToStore'
  | 'minKm'
  | 'maxKm'
  | 'feeAmount'
  | 'tiers'
  | 'shopId'
  | 'shopAddress'
  | 'stops';
export type RecordFieldErrors = Partial<Record<RecordField, string>>;

export type RecordStatusPatch = {
  pickupStatus?: PickupStatus;
  returnStatus?: ReturnStatus;
};

export type RecordDetailsPatch = {
  address: string;
  cep?: string | null;
  observations?: string | null;
  paid: boolean;
  paymentStatus: PaymentStatus;
  outstandingAmount?: number | null;
  /** Valor da tele salvo no card (null = sem valor / não resolvido). */
  deliveryFeeAmount?: number | null;
  pets: string[];
  pickupDate: string;
  pickupTime: string;
};

const LIST_ERROR_MESSAGE = 'Não foi possível carregar os cadastros.';
const CREATE_ERROR_MESSAGE = 'Não foi possível salvar o cadastro.';
const STATUS_ERROR_MESSAGE = 'Não foi possível atualizar o status.';
const DETAILS_ERROR_MESSAGE = 'Não foi possível salvar os detalhes.';
const DELETE_ERROR_MESSAGE = 'Não foi possível excluir o cadastro.';
const INVITE_LIST_ERROR_MESSAGE = 'Não foi possível carregar os convites.';
const INVITE_CREATE_ERROR_MESSAGE = 'Não foi possível gerar o convite.';
const INVITE_CANCEL_ERROR_MESSAGE = 'Não foi possível cancelar o convite.';
const DEVICE_LIST_ERROR_MESSAGE = 'Não foi possível carregar os aparelhos.';
const DEVICE_REVOKE_ERROR_MESSAGE = 'Não foi possível revogar o aparelho.';
const SETTINGS_LOAD_ERROR_MESSAGE = 'Não foi possível carregar as configurações.';
const SETTINGS_ADDRESS_ERROR_MESSAGE = 'Não foi possível salvar o endereço da loja.';
const SETTINGS_TIERS_ERROR_MESSAGE = 'Não foi possível salvar as faixas de taxa.';
const SETTINGS_TIER_DELETE_ERROR_MESSAGE = 'Não foi possível remover a faixa de taxa.';
const DASHBOARD_LOAD_ERROR_MESSAGE = 'Não foi possível carregar o dashboard.';
const OPTIMIZE_ERROR_MESSAGE = 'Não foi possível otimizar a rota.';
const ORDER_ERROR_MESSAGE = 'Não foi possível salvar a ordem da rota.';
const METRICS_ERROR_MESSAGE = 'Não foi possível carregar as distâncias da rota.';

const DRIVER_INVITE_STATUSES: DriverInviteStatus[] = ['pending', 'used', 'expired', 'canceled'];

export const UNAUTHORIZED_ERROR_CODE = 'UNAUTHORIZED';

type RequestOptions = {
  method?: string;
  headers?: HeadersInit;
  body?: BodyInit;
  signal?: AbortSignal;
  auth?: boolean;
  retryOnUnauthorized?: boolean;
};

function withAuthHeaders(headers?: HeadersInit): Headers {
  const merged = new Headers(headers ?? undefined);
  const token = getAccessToken();
  if (token) {
    merged.set('Authorization', `Bearer ${token}`);
  }
  return merged;
}

async function request(path: string, options: RequestOptions = {}): Promise<Response> {
  const { auth = true, retryOnUnauthorized = auth, ...init } = options;
  const doFetch = () =>
    fetch(`${API_URL}${path}`, {
      ...init,
      credentials: 'include',
      headers: auth ? withAuthHeaders(init.headers) : init.headers,
    });

  let response: Response;
  try {
    response = await doFetch();
  } catch {
    throw new ApiError('INTERNAL_ERROR', 'Falha de conexão.');
  }

  if (response.status === 401 && retryOnUnauthorized) {
    const newToken = await refreshAccessTokenOnce();
    if (newToken) {
      try {
        response = await fetch(`${API_URL}${path}`, {
          ...init,
          credentials: 'include',
          headers: withAuthHeaders(init.headers),
        });
      } catch {
        throw new ApiError('INTERNAL_ERROR', 'Falha de conexão.');
      }
      if (response.status === 401) {
        clearAccessToken();
        notifyUnauthorized();
      }
    } else {
      clearAccessToken();
      notifyUnauthorized();
    }
  } else if (response.status === 401 && auth) {
    // Non-retried 401 (e.g. refresh endpoint semantics) still signals session loss.
    clearAccessToken();
    notifyUnauthorized();
  }

  return response;
}

const RECORD_FIELDS: RecordField[] = [
  'tutor',
  'address',
  'cep',
  'pets',
  'pickupDate',
  'pickupTime',
  'observations',
  'paid',
  'paymentStatus',
  'outstandingAmount',
  'deliveryFeeAmount',
  'pickupStatus',
  'returnStatus',
  'returningToStore',
  'minKm',
  'maxKm',
  'feeAmount',
  'tiers',
  'shopId',
  'shopAddress',
  'stops',
];

const PICKUP_STATUSES: PickupStatus[] = ['pendente', 'a_caminho', 'coletado'];
const RETURN_STATUSES: ReturnStatus[] = ['pendente', 'a_caminho', 'entregue'];

export class ApiError extends Error {
  readonly code: string;
  readonly fields: RecordFieldErrors;

  constructor(code: string, message: string, fields: RecordFieldErrors = {}) {
    super(message);
    this.name = 'ApiError';
    this.code = code;
    this.fields = fields;
  }
}

function readFields(value: unknown): RecordFieldErrors {
  const fields: RecordFieldErrors = {};
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return fields;
  }

  const source = value as Record<string, unknown>;
  for (const field of RECORD_FIELDS) {
    const message = source[field];
    if (typeof message === 'string' && message.length > 0) {
      fields[field] = message;
    }
  }
  return fields;
}

async function readApiError(response: Response, fallbackMessage: string): Promise<ApiError> {
  let payload: unknown;
  try {
    payload = await response.json();
  } catch {
    return new ApiError('INTERNAL_ERROR', fallbackMessage);
  }

  if (typeof payload !== 'object' || payload === null || Array.isArray(payload)) {
    return new ApiError('INTERNAL_ERROR', fallbackMessage);
  }

  const error = (payload as { error?: unknown }).error;
  if (typeof error !== 'object' || error === null || Array.isArray(error)) {
    return new ApiError('INTERNAL_ERROR', fallbackMessage);
  }

  const details = error as { code?: unknown; message?: unknown; fields?: unknown };
  const code = typeof details.code === 'string' && details.code.length > 0
    ? details.code
    : 'INTERNAL_ERROR';
  const message = typeof details.message === 'string' && details.message.length > 0
    ? details.message
    : fallbackMessage;

  return new ApiError(code, message, readFields(details.fields));
}

function isPickupStatus(value: unknown): value is PickupStatus {
  return typeof value === 'string' && (PICKUP_STATUSES as string[]).includes(value);
}

function isReturnStatus(value: unknown): value is ReturnStatus {
  return typeof value === 'string' && (RETURN_STATUSES as string[]).includes(value);
}

function normalizePaymentStatus(record: Record<string, unknown>): PaymentStatus | undefined {
  if (record.paymentStatus === 'pago' || record.paymentStatus === 'pendente' || record.paymentStatus === 'indo_para_banho') {
    return record.paymentStatus;
  }
  if (typeof record.paid === 'boolean') {
    return record.paid ? 'pago' : 'pendente';
  }
  return undefined;
}

function isPetRecord(value: unknown): value is PetRecord {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return false;
  }

  const record = value as Record<string, unknown>;
  return (
    typeof record.id === 'string' &&
    typeof record.tutor === 'string' &&
    typeof record.address === 'string' &&
    (record.cep === null || (typeof record.cep === 'string' && /^\d{8}$/.test(record.cep))) &&
    Array.isArray(record.pets) &&
    record.pets.every((pet) => typeof pet === 'string') &&
    typeof record.createdAt === 'string' &&
    typeof record.pickupDate === 'string' &&
    typeof record.pickupTime === 'string' &&
    typeof record.paid === 'boolean' &&
    normalizePaymentStatus(record) !== undefined &&
    isPickupStatus(record.pickupStatus) &&
    isReturnStatus(record.returnStatus) &&
    (record.completed === undefined || typeof record.completed === 'boolean') &&
    (record.outstandingAmount === undefined || record.outstandingAmount === null || typeof record.outstandingAmount === 'number') &&
    (record.deliveryFeeAmount === undefined || record.deliveryFeeAmount === null || typeof record.deliveryFeeAmount === 'number') &&
    (record.estimatedDistanceKm === undefined || record.estimatedDistanceKm === null || typeof record.estimatedDistanceKm === 'number') &&
    (record.estimatedDurationMin === undefined || record.estimatedDurationMin === null || typeof record.estimatedDurationMin === 'number') &&
    (record.estimatedRoundTripDistanceKm === undefined || record.estimatedRoundTripDistanceKm === null || typeof record.estimatedRoundTripDistanceKm === 'number') &&
    (record.estimatedRoundTripDurationMin === undefined || record.estimatedRoundTripDurationMin === null || typeof record.estimatedRoundTripDurationMin === 'number') &&
    (record.estimatedOriginAddress === undefined || record.estimatedOriginAddress === null || typeof record.estimatedOriginAddress === 'string') &&
    (record.latitude === undefined || record.latitude === null || typeof record.latitude === 'number') &&
    (record.longitude === undefined || record.longitude === null || typeof record.longitude === 'number')
  );
}

function isDriverLocationSnapshot(value: unknown): value is DriverLocationSnapshot {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return false;
  const location = value as Record<string, unknown>;
  return (
    typeof location.driverId === 'string' &&
    typeof location.lat === 'number' &&
    typeof location.lng === 'number' &&
    (location.accuracyM === null || typeof location.accuracyM === 'number') &&
    (location.heading === null || typeof location.heading === 'number') &&
    (location.speedMps === null || typeof location.speedMps === 'number') &&
    typeof location.timestamp === 'string' &&
    typeof location.updatedAt === 'string'
  );
}

async function readRecordResponse(response: Response, fallbackMessage: string): Promise<PetRecord> {
  try {
    const payload: unknown = await response.json();
    if (typeof payload !== 'object' || payload === null || Array.isArray(payload)) {
      throw new Error('Invalid response payload');
    }

    const record = (payload as { record?: unknown }).record;
    if (!isPetRecord(record)) {
      throw new Error('Invalid response payload');
    }

    return record;
  } catch {
    throw new ApiError('INTERNAL_ERROR', fallbackMessage);
  }
}

export async function getState(signal?: AbortSignal): Promise<AppState> {
  let response: Response;
  try {
    response = await request('/records', { signal });
  } catch (error) {
    if (error instanceof ApiError) {
      throw new ApiError(error.code, LIST_ERROR_MESSAGE, error.fields);
    }
    throw new ApiError('INTERNAL_ERROR', LIST_ERROR_MESSAGE);
  }

  if (!response.ok) {
    throw await readApiError(response, LIST_ERROR_MESSAGE);
  }

  try {
    const payload: unknown = await response.json();
    if (typeof payload !== 'object' || payload === null || Array.isArray(payload)) {
      throw new Error('Invalid response payload');
    }

    const { items, returningToStore } = payload as {
      items?: unknown;
      returningToStore?: unknown;
    };
    if (!Array.isArray(items) || !items.every(isPetRecord) || typeof returningToStore !== 'boolean') {
      throw new Error('Invalid response payload');
    }

    return {
      items,
      returningToStore,
      routePlan: readRoutePlan((payload as { routePlan?: unknown }).routePlan),
    };
  } catch {
    throw new ApiError('INTERNAL_ERROR', LIST_ERROR_MESSAGE);
  }
}

export async function getDriverLocation(signal?: AbortSignal): Promise<DriverLocationState> {
  const fallbackMessage = 'Não foi possível carregar a localização do motorista.';
  let response: Response;
  try {
    response = await request('/driver/location', { signal });
  } catch (error) {
    if (error instanceof ApiError) {
      throw new ApiError(error.code, fallbackMessage, error.fields);
    }
    throw new ApiError('INTERNAL_ERROR', fallbackMessage);
  }

  if (!response.ok) {
    throw await readApiError(response, fallbackMessage);
  }

  try {
    const payload: unknown = await response.json();
    if (typeof payload !== 'object' || payload === null || Array.isArray(payload)) {
      throw new Error('Invalid response payload');
    }
    const { tracking, location } = payload as { tracking?: unknown; location?: unknown };
    if (typeof tracking !== 'boolean') throw new Error('Invalid response payload');
    if (location !== null && !isDriverLocationSnapshot(location)) {
      throw new Error('Invalid response payload');
    }
    return { tracking, location: location as DriverLocationSnapshot | null };
  } catch {
    throw new ApiError('INTERNAL_ERROR', fallbackMessage);
  }
}

export async function createRecord(input: CreateRecordInput): Promise<PetRecord> {
  let response: Response;
  try {
    response = await request('/records', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(input),
    });
  } catch (error) {
    if (error instanceof ApiError) {
      throw new ApiError(error.code, CREATE_ERROR_MESSAGE, error.fields);
    }
    throw new ApiError('INTERNAL_ERROR', CREATE_ERROR_MESSAGE);
  }

  if (!response.ok) {
    throw await readApiError(response, CREATE_ERROR_MESSAGE);
  }

  return readRecordResponse(response, CREATE_ERROR_MESSAGE);
}

const DELIVERY_FEE_SUGGESTION_ERROR_MESSAGE = 'Não foi possível sugerir o valor da tele.';

function isDeliveryFeeSuggestion(value: unknown): value is DeliveryFeeSuggestion {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return false;
  const row = value as Record<string, unknown>;
  const statusOk =
    row.status === 'matched' ||
    row.status === 'below_minimum' ||
    row.status === 'above_maximum' ||
    row.status === 'no_tiers' ||
    row.status === 'invalid_distance' ||
    row.status === 'missing_shop_address';
  return (
    typeof row.address === 'string' &&
    (row.estimatedDistanceKm === null || typeof row.estimatedDistanceKm === 'number') &&
    (row.estimatedRoundTripDistanceKm === null || typeof row.estimatedRoundTripDistanceKm === 'number') &&
    typeof row.hasDeliveryFeeTiers === 'boolean' &&
    (row.feeAmount === null || typeof row.feeAmount === 'number') &&
    statusOk &&
    typeof row.outOfConfiguredRange === 'boolean' &&
    (row.lowestMinKm === null || typeof row.lowestMinKm === 'number') &&
    (row.highestMaxKm === null || typeof row.highestMaxKm === 'number') &&
    row.createOmitsFeeUsesSuggestion === true
  );
}

/** Preview tier-table tele fee for an address (does not persist). */
export async function suggestDeliveryFee(address: string): Promise<DeliveryFeeSuggestion> {
  let response: Response;
  try {
    response = await request('/records/delivery-fee-suggestion', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ address }),
    });
  } catch (error) {
    if (error instanceof ApiError) {
      throw new ApiError(error.code, DELIVERY_FEE_SUGGESTION_ERROR_MESSAGE, error.fields);
    }
    throw new ApiError('INTERNAL_ERROR', DELIVERY_FEE_SUGGESTION_ERROR_MESSAGE);
  }

  if (!response.ok) {
    throw await readApiError(response, DELIVERY_FEE_SUGGESTION_ERROR_MESSAGE);
  }

  try {
    const payload: unknown = await response.json();
    if (!isDeliveryFeeSuggestion(payload)) {
      throw new Error('Invalid response payload');
    }
    return payload;
  } catch (error) {
    if (error instanceof ApiError) throw error;
    throw new ApiError('INTERNAL_ERROR', DELIVERY_FEE_SUGGESTION_ERROR_MESSAGE);
  }
}

export async function updateRecordStatus(
  id: string,
  patch: RecordStatusPatch,
): Promise<PetRecord> {
  let response: Response;
  try {
    response = await request(`/records/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(patch),
    });
  } catch (error) {
    if (error instanceof ApiError) {
      throw new ApiError(error.code, STATUS_ERROR_MESSAGE, error.fields);
    }
    throw new ApiError('INTERNAL_ERROR', STATUS_ERROR_MESSAGE);
  }

  if (!response.ok) {
    throw await readApiError(response, STATUS_ERROR_MESSAGE);
  }

  return readRecordResponse(response, STATUS_ERROR_MESSAGE);
}

export async function updateRecordDetails(
  id: string,
  patch: RecordDetailsPatch,
): Promise<PetRecord> {
  let response: Response;
  try {
    response = await request(`/records/${encodeURIComponent(id)}/details`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(patch),
    });
  } catch (error) {
    if (error instanceof ApiError) {
      throw new ApiError(error.code, DETAILS_ERROR_MESSAGE, error.fields);
    }
    throw new ApiError('INTERNAL_ERROR', DETAILS_ERROR_MESSAGE);
  }

  if (!response.ok) {
    throw await readApiError(response, DETAILS_ERROR_MESSAGE);
  }

  return readRecordResponse(response, DETAILS_ERROR_MESSAGE);
}

export async function deleteRecord(id: string): Promise<void> {
  let response: Response;
  try {
    response = await request(`/records/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    });
  } catch (error) {
    if (error instanceof ApiError) {
      throw new ApiError(error.code, DELETE_ERROR_MESSAGE, error.fields);
    }
    throw new ApiError('INTERNAL_ERROR', DELETE_ERROR_MESSAGE);
  }

  if (response.status === 204) return;

  if (response.status === 404) {
    throw new ApiError('NOT_FOUND', 'Cadastro não encontrado.');
  }

  if (!response.ok) {
    throw await readApiError(response, DELETE_ERROR_MESSAGE);
  }
}

export async function notifyReturnReady(id: string): Promise<void> {
  let response: Response;
  try {
    response = await request(`/records/${encodeURIComponent(id)}/notify-return-ready`, {
      method: 'POST',
    });
  } catch (error) {
    if (error instanceof ApiError) {
      throw new ApiError(error.code, 'Não foi possível notificar o motorista.', error.fields);
    }
    throw new ApiError('INTERNAL_ERROR', 'Não foi possível notificar o motorista.');
  }

  if (!response.ok) {
    throw await readApiError(response, 'Não foi possível notificar o motorista.');
  }
}

export async function setReturningToStore(value: boolean): Promise<boolean> {
  let response: Response;
  try {
    response = await request('/state', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ returningToStore: value }),
    });
  } catch (error) {
    if (error instanceof ApiError) {
      throw new ApiError(error.code, STATUS_ERROR_MESSAGE, error.fields);
    }
    throw new ApiError('INTERNAL_ERROR', STATUS_ERROR_MESSAGE);
  }

  if (!response.ok) {
    throw await readApiError(response, STATUS_ERROR_MESSAGE);
  }

  try {
    const payload: unknown = await response.json();
    if (typeof payload !== 'object' || payload === null || Array.isArray(payload)) {
      throw new Error('Invalid response payload');
    }

    const returningToStore = (payload as { returningToStore?: unknown }).returningToStore;
    if (typeof returningToStore !== 'boolean') {
      throw new Error('Invalid response payload');
    }

    return returningToStore;
  } catch {
    throw new ApiError('INTERNAL_ERROR', STATUS_ERROR_MESSAGE);
  }
}

function isNullableString(value: unknown): value is string | null {
  return value === null || typeof value === 'string';
}

function isInviteStatus(value: unknown): value is DriverInviteStatus {
  return typeof value === 'string' && (DRIVER_INVITE_STATUSES as string[]).includes(value);
}

function isDriverInvite(value: unknown): value is DriverInvite {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return false;
  const invite = value as Record<string, unknown>;
  return (
    typeof invite.id === 'string' &&
    isNullableString(invite.label) &&
    isInviteStatus(invite.status) &&
    typeof invite.expiresAt === 'string' &&
    isNullableString(invite.usedAt) &&
    isNullableString(invite.canceledAt) &&
    typeof invite.createdAt === 'string'
  );
}

function isCreatedDriverInvite(value: unknown): value is CreateDriverInviteResponse['invite'] {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return false;
  const invite = value as Record<string, unknown>;
  return (
    typeof invite.id === 'string' &&
    isNullableString(invite.label) &&
    invite.status === 'pending' &&
    typeof invite.expiresAt === 'string' &&
    typeof invite.createdAt === 'string'
  );
}

function isDriverDevice(value: unknown): value is DriverDevice {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return false;
  const device = value as Record<string, unknown>;
  return (
    typeof device.id === 'string' &&
    isNullableString(device.label) &&
    typeof device.platform === 'string' &&
    isNullableString(device.deviceId) &&
    isNullableString(device.lastSeenAt) &&
    isNullableString(device.revokedAt) &&
    typeof device.createdAt === 'string'
  );
}

function toDriverApiError(error: unknown, fallback: string): ApiError {
  if (error instanceof ApiError) {
    return new ApiError(error.code, fallback, error.fields);
  }
  return new ApiError('INTERNAL_ERROR', fallback);
}

async function readDriverApiError(response: Response, fallback: string): Promise<ApiError> {
  const error = await readApiError(response, fallback);
  if (response.status === 401) {
    return new ApiError('UNAUTHORIZED', error.message, error.fields);
  }
  if (response.status === 403) {
    return new ApiError('FORBIDDEN', error.message, error.fields);
  }
  if (response.status === 404) {
    return new ApiError('NOT_FOUND', error.message, error.fields);
  }
  return error;
}

async function readJsonObject(response: Response, fallback: string): Promise<Record<string, unknown>> {
  try {
    const payload: unknown = await response.json();
    if (typeof payload !== 'object' || payload === null || Array.isArray(payload)) {
      throw new Error('Invalid response payload');
    }
    return payload as Record<string, unknown>;
  } catch {
    throw new ApiError('INTERNAL_ERROR', fallback);
  }
}

export async function createDriverInvite(label?: string): Promise<CreateDriverInviteResponse> {
  const trimmed = label?.trim();
  const body: { label?: string } = trimmed ? { label: trimmed } : {};
  let response: Response;
  try {
    response = await request('/driver-invites', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
  } catch (error) {
    throw toDriverApiError(error, INVITE_CREATE_ERROR_MESSAGE);
  }

  if (!response.ok) {
    throw await readDriverApiError(response, INVITE_CREATE_ERROR_MESSAGE);
  }

  const payload = await readJsonObject(response, INVITE_CREATE_ERROR_MESSAGE);
  if (
    !isCreatedDriverInvite(payload.invite) ||
    typeof payload.code !== 'string' ||
    payload.code.length === 0 ||
    typeof payload.deepLink !== 'string' ||
    payload.deepLink.length === 0 ||
    typeof payload.webLink !== 'string' ||
    payload.webLink.length === 0
  ) {
    throw new ApiError('INTERNAL_ERROR', INVITE_CREATE_ERROR_MESSAGE);
  }

  const invite = payload.invite;
  return {
    invite: {
      id: invite.id,
      label: invite.label,
      status: invite.status,
      expiresAt: invite.expiresAt,
      createdAt: invite.createdAt,
    },
    code: payload.code,
    deepLink: payload.deepLink,
    webLink: payload.webLink,
  };
}

export async function getDriverInvites(): Promise<DriverInvite[]> {
  let response: Response;
  try {
    response = await request('/driver-invites');
  } catch (error) {
    throw toDriverApiError(error, INVITE_LIST_ERROR_MESSAGE);
  }

  if (!response.ok) {
    throw await readDriverApiError(response, INVITE_LIST_ERROR_MESSAGE);
  }

  const payload = await readJsonObject(response, INVITE_LIST_ERROR_MESSAGE);
  if (!Array.isArray(payload.invites) || !payload.invites.every(isDriverInvite)) {
    throw new ApiError('INTERNAL_ERROR', INVITE_LIST_ERROR_MESSAGE);
  }

  return payload.invites.map((invite) => toPublicDriverInvite(invite));
}

export async function cancelDriverInvite(id: string): Promise<CancelDriverInviteResponse> {
  let response: Response;
  try {
    response = await request(`/driver-invites/${encodeURIComponent(id)}/cancel`, {
      method: 'POST',
    });
  } catch (error) {
    throw toDriverApiError(error, INVITE_CANCEL_ERROR_MESSAGE);
  }

  if (!response.ok) {
    throw await readDriverApiError(response, INVITE_CANCEL_ERROR_MESSAGE);
  }

  const payload = await readJsonObject(response, INVITE_CANCEL_ERROR_MESSAGE);
  const invite = payload.invite;
  if (
    typeof invite !== 'object' ||
    invite === null ||
    Array.isArray(invite) ||
    typeof (invite as Record<string, unknown>).id !== 'string' ||
    !isInviteStatus((invite as Record<string, unknown>).status) ||
    !isNullableString((invite as Record<string, unknown>).canceledAt)
  ) {
    throw new ApiError('INTERNAL_ERROR', INVITE_CANCEL_ERROR_MESSAGE);
  }

  const raw = invite as Record<string, unknown>;
  return {
    invite: {
      id: raw.id as string,
      status: raw.status as DriverInviteStatus,
      canceledAt: raw.canceledAt as string | null,
    },
  };
}

export async function getDriverDevices(): Promise<DriverDevice[]> {
  let response: Response;
  try {
    response = await request('/driver-devices');
  } catch (error) {
    throw toDriverApiError(error, DEVICE_LIST_ERROR_MESSAGE);
  }

  if (!response.ok) {
    throw await readDriverApiError(response, DEVICE_LIST_ERROR_MESSAGE);
  }

  const payload = await readJsonObject(response, DEVICE_LIST_ERROR_MESSAGE);
  if (!Array.isArray(payload.devices) || !payload.devices.every(isDriverDevice)) {
    throw new ApiError('INTERNAL_ERROR', DEVICE_LIST_ERROR_MESSAGE);
  }

  return payload.devices.map((device) => toPublicDriverDevice(device));
}

export async function revokeDriverDevice(id: string): Promise<RevokeDriverDeviceResponse> {
  let response: Response;
  try {
    response = await request(`/driver-devices/${encodeURIComponent(id)}/revoke`, {
      method: 'POST',
    });
  } catch (error) {
    throw toDriverApiError(error, DEVICE_REVOKE_ERROR_MESSAGE);
  }

  if (!response.ok) {
    throw await readDriverApiError(response, DEVICE_REVOKE_ERROR_MESSAGE);
  }

  const payload = await readJsonObject(response, DEVICE_REVOKE_ERROR_MESSAGE);
  if (!isDriverDevice(payload.device)) {
    throw new ApiError('INTERNAL_ERROR', DEVICE_REVOKE_ERROR_MESSAGE);
  }

  return { device: toPublicDriverDevice(payload.device) };
}

function isNullableNumber(value: unknown): value is number | null {
  return value === null || (typeof value === 'number' && Number.isFinite(value));
}

function isDeliveryFeeTier(value: unknown): value is DeliveryFeeTier {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return false;
  const tier = value as Record<string, unknown>;
  return (
    typeof tier.id === 'string' &&
    typeof tier.minKm === 'number' &&
    Number.isFinite(tier.minKm) &&
    typeof tier.maxKm === 'number' &&
    Number.isFinite(tier.maxKm) &&
    typeof tier.feeAmount === 'number' &&
    Number.isFinite(tier.feeAmount) &&
    typeof tier.createdAt === 'string' &&
    typeof tier.updatedAt === 'string'
  );
}

function isShopSettings(value: unknown): value is ShopSettings {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return false;
  const payload = value as Record<string, unknown>;
  const shop = payload.shop;
  if (typeof shop !== 'object' || shop === null || Array.isArray(shop)) return false;
  const shopRecord = shop as Record<string, unknown>;
  return (
    typeof shopRecord.id === 'string' &&
    typeof shopRecord.name === 'string' &&
    isNullableString(shopRecord.address) &&
    isNullableNumber(shopRecord.latitude) &&
    isNullableNumber(shopRecord.longitude) &&
    isNullableString(shopRecord.geocodedAt) &&
    Array.isArray(payload.deliveryFeeTiers) &&
    payload.deliveryFeeTiers.every(isDeliveryFeeTier) &&
    payload.deliveryFeeBoundaryRule === 'half_open_min_inclusive_max_exclusive' &&
    typeof payload.deliveryFeeResolutionPolicy === 'object' &&
    payload.deliveryFeeResolutionPolicy !== null &&
    !Array.isArray(payload.deliveryFeeResolutionPolicy) &&
    (payload.deliveryFeeResolutionPolicy as Record<string, unknown>).belowLowestMinKm ===
      'use_lowest_tier_fee' &&
    (payload.deliveryFeeResolutionPolicy as Record<string, unknown>).insideBracket ===
      'half_open_except_highest_max_inclusive' &&
    (payload.deliveryFeeResolutionPolicy as Record<string, unknown>).aboveHighestMaxKm ===
      'out_of_configured_range_manual_fee'
  );
}

export async function getShopSettings(): Promise<ShopSettings> {
  let response: Response;
  try {
    response = await request('/shop/settings');
  } catch (error) {
    throw toDriverApiError(error, SETTINGS_LOAD_ERROR_MESSAGE);
  }

  if (!response.ok) {
    throw await readDriverApiError(response, SETTINGS_LOAD_ERROR_MESSAGE);
  }

  const payload = await readJsonObject(response, SETTINGS_LOAD_ERROR_MESSAGE);
  if (!isShopSettings(payload)) {
    throw new ApiError('INTERNAL_ERROR', SETTINGS_LOAD_ERROR_MESSAGE);
  }
  return payload;
}

export async function updateShopAddress(address: string): Promise<ShopSettings> {
  let response: Response;
  try {
    response = await request('/shop/settings/address', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ address }),
    });
  } catch (error) {
    throw toDriverApiError(error, SETTINGS_ADDRESS_ERROR_MESSAGE);
  }

  if (!response.ok) {
    throw await readDriverApiError(response, SETTINGS_ADDRESS_ERROR_MESSAGE);
  }

  const payload = await readJsonObject(response, SETTINGS_ADDRESS_ERROR_MESSAGE);
  if (!isShopSettings(payload)) {
    throw new ApiError('INTERNAL_ERROR', SETTINGS_ADDRESS_ERROR_MESSAGE);
  }
  return payload;
}

export async function replaceDeliveryFeeTiers(tiers: DeliveryFeeTierInput[]): Promise<DeliveryFeeTier[]> {
  let response: Response;
  try {
    response = await request('/shop/settings/delivery-fee-tiers', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ tiers }),
    });
  } catch (error) {
    throw toDriverApiError(error, SETTINGS_TIERS_ERROR_MESSAGE);
  }

  if (!response.ok) {
    throw await readDriverApiError(response, SETTINGS_TIERS_ERROR_MESSAGE);
  }

  const payload = await readJsonObject(response, SETTINGS_TIERS_ERROR_MESSAGE);
  if (!Array.isArray(payload.deliveryFeeTiers) || !payload.deliveryFeeTiers.every(isDeliveryFeeTier)) {
    throw new ApiError('INTERNAL_ERROR', SETTINGS_TIERS_ERROR_MESSAGE);
  }
  return payload.deliveryFeeTiers;
}

export async function createDeliveryFeeTier(input: DeliveryFeeTierInput): Promise<DeliveryFeeTier> {
  let response: Response;
  try {
    response = await request('/shop/settings/delivery-fee-tiers', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(input),
    });
  } catch (error) {
    throw toDriverApiError(error, SETTINGS_TIERS_ERROR_MESSAGE);
  }

  if (!response.ok) {
    throw await readDriverApiError(response, SETTINGS_TIERS_ERROR_MESSAGE);
  }

  const payload = await readJsonObject(response, SETTINGS_TIERS_ERROR_MESSAGE);
  if (!isDeliveryFeeTier(payload.tier)) {
    throw new ApiError('INTERNAL_ERROR', SETTINGS_TIERS_ERROR_MESSAGE);
  }
  return payload.tier;
}

export async function updateDeliveryFeeTier(
  id: string,
  patch: Partial<DeliveryFeeTierInput>,
): Promise<DeliveryFeeTier> {
  let response: Response;
  try {
    response = await request(`/shop/settings/delivery-fee-tiers/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(patch),
    });
  } catch (error) {
    throw toDriverApiError(error, SETTINGS_TIERS_ERROR_MESSAGE);
  }

  if (!response.ok) {
    throw await readDriverApiError(response, SETTINGS_TIERS_ERROR_MESSAGE);
  }

  const payload = await readJsonObject(response, SETTINGS_TIERS_ERROR_MESSAGE);
  if (!isDeliveryFeeTier(payload.tier)) {
    throw new ApiError('INTERNAL_ERROR', SETTINGS_TIERS_ERROR_MESSAGE);
  }
  return payload.tier;
}

export async function deleteDeliveryFeeTier(id: string): Promise<void> {
  let response: Response;
  try {
    response = await request(`/shop/settings/delivery-fee-tiers/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    });
  } catch (error) {
    throw toDriverApiError(error, SETTINGS_TIER_DELETE_ERROR_MESSAGE);
  }

  if (response.status === 204) return;

  if (!response.ok) {
    throw await readDriverApiError(response, SETTINGS_TIER_DELETE_ERROR_MESSAGE);
  }
}

function isDashboardPeriodTotals(value: unknown): value is DashboardPeriodTotals {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return false;
  const row = value as Record<string, unknown>;
  return (
    typeof row.petsCount === 'number' &&
    Number.isFinite(row.petsCount) &&
    typeof row.kmDriven === 'number' &&
    Number.isFinite(row.kmDriven) &&
    typeof row.deliveryFeesTotal === 'number' &&
    Number.isFinite(row.deliveryFeesTotal) &&
    typeof row.petsMissingDistance === 'number' &&
    Number.isFinite(row.petsMissingDistance) &&
    typeof row.petsOutOfFeeRange === 'number' &&
    Number.isFinite(row.petsOutOfFeeRange) &&
    typeof row.petsUnresolvedFee === 'number' &&
    Number.isFinite(row.petsUnresolvedFee)
  );
}

function isDashboardDayMetrics(value: unknown): value is DashboardDayMetrics {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return false;
  const row = value as Record<string, unknown>;
  return (
    typeof row.date === 'string' &&
    typeof row.weekdayLabel === 'string' &&
    typeof row.isToday === 'boolean' &&
    typeof row.petsCount === 'number' &&
    Number.isFinite(row.petsCount) &&
    typeof row.kmDriven === 'number' &&
    Number.isFinite(row.kmDriven) &&
    typeof row.deliveryFeesTotal === 'number' &&
    Number.isFinite(row.deliveryFeesTotal) &&
    typeof row.petsMissingDistance === 'number' &&
    Number.isFinite(row.petsMissingDistance) &&
    typeof row.petsOutOfFeeRange === 'number' &&
    Number.isFinite(row.petsOutOfFeeRange) &&
    typeof row.petsUnresolvedFee === 'number' &&
    Number.isFinite(row.petsUnresolvedFee)
  );
}

function isDashboardMetrics(value: unknown): value is DashboardMetrics {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return false;
  const payload = value as Record<string, unknown>;
  return (
    typeof payload.timeZone === 'string' &&
    payload.weekDefinition === 'monday_sunday' &&
    typeof payload.today === 'string' &&
    typeof payload.weekStart === 'string' &&
    typeof payload.weekEnd === 'string' &&
    typeof payload.hasDeliveryFeeTiers === 'boolean' &&
    payload.kmBasis === 'estimated_round_trip' &&
    payload.feeDistanceBasis === 'estimated_one_way' &&
    isDashboardPeriodTotals(payload.todayTotals) &&
    isDashboardPeriodTotals(payload.weekTotals) &&
    Array.isArray(payload.daily) &&
    payload.daily.length === 7 &&
    payload.daily.every(isDashboardDayMetrics)
  );
}

export async function getDashboardMetrics(): Promise<DashboardMetrics> {
  let response: Response;
  try {
    response = await request('/dashboard');
  } catch (error) {
    throw toDriverApiError(error, DASHBOARD_LOAD_ERROR_MESSAGE);
  }

  if (!response.ok) {
    throw await readDriverApiError(response, DASHBOARD_LOAD_ERROR_MESSAGE);
  }

  const payload = await readJsonObject(response, DASHBOARD_LOAD_ERROR_MESSAGE);
  if (!isDashboardMetrics(payload)) {
    throw new ApiError('INTERNAL_ERROR', DASHBOARD_LOAD_ERROR_MESSAGE);
  }
  return payload;
}

export async function optimizeRoute(): Promise<OptimizeRouteResponse> {
  let response: Response;
  try {
    response = await request('/routes/optimize', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({}),
    });
  } catch (error) {
    if (error instanceof ApiError) throw new ApiError(error.code, OPTIMIZE_ERROR_MESSAGE, error.fields);
    throw new ApiError('INTERNAL_ERROR', OPTIMIZE_ERROR_MESSAGE);
  }
  if (!response.ok) throw await readApiError(response, OPTIMIZE_ERROR_MESSAGE);
  const payload: unknown = await response.json().catch(() => null);
  const parsed = readOptimizeResponse(payload);
  if (!parsed) throw new ApiError('INTERNAL_ERROR', OPTIMIZE_ERROR_MESSAGE);
  return parsed;
}

export async function saveRouteOrder(input: {
  expectedVersion?: number;
  source: RoutePlanSource;
  stops: Array<{ recordId: string; kind: RouteStopKind }>;
}): Promise<RoutePlan> {
  let response: Response;
  try {
    response = await request('/routes/order', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(input),
    });
  } catch (error) {
    if (error instanceof ApiError) throw new ApiError(error.code, ORDER_ERROR_MESSAGE, error.fields);
    throw new ApiError('INTERNAL_ERROR', ORDER_ERROR_MESSAGE);
  }
  if (!response.ok) throw await readApiError(response, ORDER_ERROR_MESSAGE);
  const payload: unknown = await response.json().catch(() => null);
  const plan = isObjectPayload(payload) ? readRoutePlan(payload.routePlan) : null;
  if (!plan) throw new ApiError('INTERNAL_ERROR', ORDER_ERROR_MESSAGE);
  return plan;
}

export async function getRouteMetrics(signal?: AbortSignal): Promise<RouteMetrics> {
  let response: Response;
  try {
    response = await request('/routes/metrics', { signal });
  } catch (error) {
    if (error instanceof ApiError) throw new ApiError(error.code, METRICS_ERROR_MESSAGE, error.fields);
    throw new ApiError('INTERNAL_ERROR', METRICS_ERROR_MESSAGE);
  }
  if (response.status === 404) {
    throw new ApiError('NOT_FOUND', METRICS_ERROR_MESSAGE);
  }
  if (!response.ok) throw await readApiError(response, METRICS_ERROR_MESSAGE);
  const payload: unknown = await response.json().catch(() => null);
  const parsed = readRouteMetrics(payload);
  if (!parsed) throw new ApiError('INTERNAL_ERROR', METRICS_ERROR_MESSAGE);
  return parsed;
}

function isObjectPayload(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
