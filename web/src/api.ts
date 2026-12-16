import type {
  AppState,
  CreateRecordInput,
  PetRecord,
  PaymentStatus,
  PickupStatus,
  ReturnStatus,
} from './types';

function normalizeApiBase(value: string): string {
  const trimmed = value.replace(/\/+$/, '');
  return trimmed.endsWith('/api') ? trimmed : `${trimmed}/api`;
}

export const API_URL = normalizeApiBase(import.meta.env.VITE_API_URL ?? '/api');

export type RecordField =
  | 'tutor'
  | 'address'
  | 'pets'
  | 'pickupDate'
  | 'pickupTime'
  | 'observations'
  | 'paid'
  | 'paymentStatus'
  | 'outstandingAmount'
  | 'pickupStatus'
  | 'returnStatus'
  | 'returningToStore';
export type RecordFieldErrors = Partial<Record<RecordField, string>>;

export type RecordStatusPatch = {
  pickupStatus?: PickupStatus;
  returnStatus?: ReturnStatus;
};

export type RecordDetailsPatch = {
  address: string;
  observations?: string | null;
  paid: boolean;
  paymentStatus: PaymentStatus;
  outstandingAmount?: number | null;
  pets: string[];
  pickupDate: string;
  pickupTime: string;
};

const LIST_ERROR_MESSAGE = 'Não foi possível carregar os cadastros.';
const CREATE_ERROR_MESSAGE = 'Não foi possível salvar o cadastro.';
const STATUS_ERROR_MESSAGE = 'Não foi possível atualizar o status.';
const DETAILS_ERROR_MESSAGE = 'Não foi possível salvar os detalhes.';
const DELETE_ERROR_MESSAGE = 'Não foi possível excluir o cadastro.';

const RECORD_FIELDS: RecordField[] = [
  'tutor',
  'address',
  'pets',
  'pickupDate',
  'pickupTime',
  'observations',
  'paid',
  'paymentStatus',
  'outstandingAmount',
  'pickupStatus',
  'returnStatus',
  'returningToStore',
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
    (record.estimatedDistanceKm === undefined || record.estimatedDistanceKm === null || typeof record.estimatedDistanceKm === 'number') &&
    (record.estimatedDurationMin === undefined || record.estimatedDurationMin === null || typeof record.estimatedDurationMin === 'number') &&
    (record.estimatedRoundTripDistanceKm === undefined || record.estimatedRoundTripDistanceKm === null || typeof record.estimatedRoundTripDistanceKm === 'number') &&
    (record.estimatedRoundTripDurationMin === undefined || record.estimatedRoundTripDurationMin === null || typeof record.estimatedRoundTripDurationMin === 'number') &&
    (record.estimatedOriginAddress === undefined || record.estimatedOriginAddress === null || typeof record.estimatedOriginAddress === 'string')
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
    response = await fetch(`${API_URL}/records`, signal ? { signal } : undefined);
  } catch {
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

    return { items, returningToStore };
  } catch {
    throw new ApiError('INTERNAL_ERROR', LIST_ERROR_MESSAGE);
  }
}

export async function createRecord(input: CreateRecordInput): Promise<PetRecord> {
  let response: Response;
  try {
    response = await fetch(`${API_URL}/records`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(input),
    });
  } catch {
    throw new ApiError('INTERNAL_ERROR', CREATE_ERROR_MESSAGE);
  }

  if (!response.ok) {
    throw await readApiError(response, CREATE_ERROR_MESSAGE);
  }

  return readRecordResponse(response, CREATE_ERROR_MESSAGE);
}

export async function updateRecordStatus(
  id: string,
  patch: RecordStatusPatch,
): Promise<PetRecord> {
  let response: Response;
  try {
    response = await fetch(`${API_URL}/records/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(patch),
    });
  } catch {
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
    response = await fetch(`${API_URL}/records/${encodeURIComponent(id)}/details`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(patch),
    });
  } catch {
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
    response = await fetch(`${API_URL}/records/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    });
  } catch {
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
    response = await fetch(`${API_URL}/records/${encodeURIComponent(id)}/notify-return-ready`, {
      method: 'POST',
    });
  } catch {
    throw new ApiError('INTERNAL_ERROR', 'Não foi possível notificar o motorista.');
  }

  if (!response.ok) {
    throw await readApiError(response, 'Não foi possível notificar o motorista.');
  }
}

export async function setReturningToStore(value: boolean): Promise<boolean> {
  let response: Response;
  try {
    response = await fetch(`${API_URL}/state`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ returningToStore: value }),
    });
  } catch {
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
