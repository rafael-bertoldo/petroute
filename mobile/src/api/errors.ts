/**
 * Error handling for the PetRoute API.
 *
 * Every API failure is normalized to a single `ApiError`. The server envelope
 * is `{ error: { code, message, fields } }` (CONTRATO.md, MOBILE.md §2.5);
 * the parser below mirrors `web/src/api.ts` so both clients surface the same
 * `code` and per-field messages. Never branch on the raw HTTP status alone —
 * keep the server `code` when present and fall back to `INTERNAL_ERROR`.
 */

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

const RECORD_FIELDS: readonly RecordField[] = [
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

export class ApiError extends Error {
  readonly code: string;
  readonly fields: RecordFieldErrors;
  /**
   * `true` only when the request never produced an HTTP response (fetch
   * rejection, timeout, abort). Server-side failures keep the server `code`
   * and are not network errors.
   */
  readonly isNetworkError: boolean;
  /** HTTP status, when a response was received. Used to detect 401 revokes. */
  readonly status?: number;

  constructor(
    code: string,
    message: string,
    fields: RecordFieldErrors = {},
    isNetworkError = false,
    status?: number,
  ) {
    super(message);
    this.name = 'ApiError';
    this.code = code;
    this.fields = fields;
    this.isNetworkError = isNetworkError;
    this.status = status;
  }
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * Keeps only the known field keys whose value is a non-empty string. Unknown
 * keys from the server are ignored, exactly like the web client.
 */
export function readFields(value: unknown): RecordFieldErrors {
  const fields: RecordFieldErrors = {};
  if (!isPlainObject(value)) {
    return fields;
  }

  for (const field of RECORD_FIELDS) {
    const message = value[field];
    if (typeof message === 'string' && message.length > 0) {
      fields[field] = message;
    }
  }
  return fields;
}

/**
 * Parses a non-OK HTTP response into an `ApiError`. Falls back to
 * `INTERNAL_ERROR` + `fallbackMessage` when the body is not JSON, is not an
 * object, or does not contain the `error` envelope.
 */
export async function readApiError(
  response: Response,
  fallbackMessage: string,
): Promise<ApiError> {
  let payload: unknown;
  try {
    payload = await response.json();
  } catch {
    return new ApiError('INTERNAL_ERROR', fallbackMessage);
  }

  if (!isPlainObject(payload)) {
    return new ApiError('INTERNAL_ERROR', fallbackMessage);
  }

  const error = payload.error;
  if (!isPlainObject(error)) {
    return new ApiError('INTERNAL_ERROR', fallbackMessage);
  }

  const code = typeof error.code === 'string' && error.code.length > 0
    ? error.code
    : 'INTERNAL_ERROR';
  const message = typeof error.message === 'string' && error.message.length > 0
    ? error.message
    : fallbackMessage;

  return new ApiError(code, message, readFields(error.fields), false, response.status);
}
