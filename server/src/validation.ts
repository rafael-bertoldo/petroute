import type { CreateRecordInput, PickupStatus, ReturnStatus } from './types';

export type FieldName =
  | 'tutor'
  | 'address'
  | 'pets'
  | 'pickupStatus'
  | 'returnStatus'
  | 'returningToStore';

export type FieldErrors = Partial<Record<FieldName, string>>;

export type ValidationResult =
  | { ok: true; value: CreateRecordInput }
  | { ok: false; fields: FieldErrors };

export type StatusPatch = {
  pickupStatus?: PickupStatus;
  returnStatus?: ReturnStatus;
};

export type StatusValidationResult =
  | { ok: true; value: StatusPatch }
  | { ok: false; fields: FieldErrors };

export type ReturningToStoreResult =
  | { ok: true; value: boolean }
  | { ok: false; fields: FieldErrors };

const PICKUP_STATUSES: readonly string[] = ['pendente', 'a_caminho', 'coletado'];
const RETURN_STATUSES: readonly string[] = ['pendente', 'a_caminho', 'entregue'];

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function hasOwn(source: Record<string, unknown>, key: string): boolean {
  return Object.prototype.hasOwnProperty.call(source, key);
}

function isPickupStatus(value: unknown): value is PickupStatus {
  return typeof value === 'string' && PICKUP_STATUSES.includes(value);
}

function isReturnStatus(value: unknown): value is ReturnStatus {
  return typeof value === 'string' && RETURN_STATUSES.includes(value);
}

export function validateCreateInput(body: unknown): ValidationResult {
  const source = isObject(body) ? body : {};
  const fields: FieldErrors = {};

  const tutor = typeof source.tutor === 'string' ? source.tutor.trim() : '';
  if (tutor.length === 0) {
    fields.tutor = 'Informe o nome do tutor.';
  } else if (tutor.length > 120) {
    fields.tutor = 'Use até 120 caracteres.';
  }

  const address = typeof source.address === 'string' ? source.address.trim() : '';
  if (address.length === 0) {
    fields.address = 'Informe o endereço.';
  } else if (address.length > 240) {
    fields.address = 'Use até 240 caracteres.';
  }

  const petsValue = source.pets;
  const pets = Array.isArray(petsValue)
    ? petsValue.map((pet) => (typeof pet === 'string' ? pet.trim() : ''))
    : [];

  if (pets.length === 0 || pets.every((pet) => pet.length === 0)) {
    fields.pets = 'Informe ao menos 1 pet.';
  } else if (pets.length > 20) {
    fields.pets = 'Máximo de 20 pets.';
  } else if (pets.some((pet) => pet.length === 0 || pet.length > 80)) {
    fields.pets = 'Cada pet deve ter de 1 a 80 caracteres.';
  }

  if (Object.keys(fields).length > 0) {
    return { ok: false, fields };
  }

  return { ok: true, value: { tutor, address, pets } };
}

export function validateStatusPatch(body: unknown): StatusValidationResult {
  // A non-object body is rejected as BAD_REQUEST by the app before this function runs.
  const source = isObject(body) ? body : {};
  const fields: FieldErrors = {};
  const value: StatusPatch = {};

  const hasPickupStatus = hasOwn(source, 'pickupStatus');
  const hasReturnStatus = hasOwn(source, 'returnStatus');

  if (hasPickupStatus) {
    if (isPickupStatus(source.pickupStatus)) {
      value.pickupStatus = source.pickupStatus;
    } else {
      fields.pickupStatus = 'Status de retirada inválido.';
    }
  }

  if (hasReturnStatus) {
    if (isReturnStatus(source.returnStatus)) {
      value.returnStatus = source.returnStatus;
    } else {
      fields.returnStatus = 'Status de devolução inválido.';
    }
  }

  if (!hasPickupStatus && !hasReturnStatus) {
    fields.pickupStatus = 'Informe ao menos um status.';
    fields.returnStatus = 'Informe ao menos um status.';
  }

  if (Object.keys(fields).length > 0) {
    return { ok: false, fields };
  }

  return { ok: true, value };
}

export function validateReturningToStore(body: unknown): ReturningToStoreResult {
  const source = isObject(body) ? body : {};

  if (typeof source.returningToStore === 'boolean') {
    return { ok: true, value: source.returningToStore };
  }

  return { ok: false, fields: { returningToStore: 'Informe verdadeiro ou falso.' } };
}
