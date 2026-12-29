import { badRequest, FieldErrors, ValidationException } from '../common/errors';

export type PaymentStatus = 'pago' | 'pendente' | 'indo_para_banho';

/** Max tele fee (same ceiling as delivery_fee_tiers.feeAmount). */
const DELIVERY_FEE_MAX = 999_999.99;

const CEP_MESSAGE = 'Informe um CEP válido com 8 dígitos.';

function parseCepField(
  value: unknown,
  fields: FieldErrors,
  mode: 'create' | 'details',
): string | null | undefined {
  if (value === undefined) {
    return mode === 'details' ? undefined : null;
  }
  if (value === null) return null;
  if (typeof value !== 'string' || !/^\d{8}$/.test(value)) {
    fields.cep = CEP_MESSAGE;
    return undefined;
  }
  return value;
}

function roundMoney(value: number): number {
  return Math.round(value * 100) / 100;
}

/**
 * Parse optional/required delivery fee (tele) amounts.
 * Allows 0.00 and any non-negative BRL value up to DELIVERY_FEE_MAX.
 * `null` is allowed (unresolved / not charged yet).
 */
function parseDeliveryFeeAmount(
  value: unknown,
  fields: FieldErrors,
  options: { required: boolean },
): number | null | undefined {
  if (value === undefined) {
    if (options.required) fields.deliveryFeeAmount = 'Informe o valor da tele (R$ 0,00 ou mais), ou deixe em branco como nulo.';
    return undefined;
  }
  if (value === null) return null;
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0 || value > DELIVERY_FEE_MAX) {
    fields.deliveryFeeAmount = 'Informe um valor de tele válido (R$ 0,00 ou mais).';
    return undefined;
  }
  return roundMoney(value);
}

export type CreateInput = {
  tutor: string;
  address: string;
  cep: string | null;
  pets: string[];
  pickupDate: Date;
  pickupTime: string;
  observations: string | null;
  paymentStatus: PaymentStatus;
  outstandingAmount: number | null;
  /**
   * Tele fee charged for this card.
   * - `undefined`: omitted by client — server snapshots the tier-table suggestion at create time.
   * - `null`: explicitly no fee (unresolved).
   * - `number`: custom/override value saved on the card (ignores the tier table).
   */
  deliveryFeeAmount: number | null | undefined;
};
export type StatusPatch = { pickupStatus?: 'pendente' | 'a_caminho' | 'coletado'; returnStatus?: 'pendente' | 'a_caminho' | 'entregue' };
export type DetailsPatch = {
  address: string;
  /** Omitted on PATCH → leave existing cep unchanged */
  cep?: string | null;
  pets: string[];
  observations: string | null;
  paymentStatus: PaymentStatus;
  outstandingAmount: number | null;
  /** Saved tele fee on the card (null = unresolved). Edits ignore the tier table. */
  deliveryFeeAmount: number | null;
  pickupDate: Date;
  pickupTime: string;
};

export type DeliveryFeeSuggestionInput = {
  address: string;
};

export function isObjectBody(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function validateCreate(body: unknown): CreateInput {
  if (!isObjectBody(body)) badRequest();
  const fields: FieldErrors = {};
  const tutor = typeof body.tutor === 'string' ? body.tutor.trim() : '';
  const address = typeof body.address === 'string' ? body.address.trim() : '';
  const petsValue = body.pets;
  const pets = Array.isArray(petsValue) ? petsValue.map((pet) => typeof pet === 'string' ? pet.trim() : '') : [];
  const pickupDateValue = body.pickupDate;
  const pickupTimeValue = body.pickupTime;
  const observationsValue = body.observations;
  const paymentStatusValue = body.paymentStatus;
  const paymentStatus: PaymentStatus | null = typeof paymentStatusValue === 'string' && ['pago', 'pendente', 'indo_para_banho'].includes(paymentStatusValue)
    ? paymentStatusValue as PaymentStatus
    : typeof paymentStatusValue === 'undefined' && typeof body.paid === 'boolean'
      ? (body.paid ? 'pago' : 'pendente')
      : null;
  const outstandingAmountValue = body.outstandingAmount;

  if (!tutor) fields.tutor = 'Informe o nome do tutor.';
  else if (tutor.length > 120) fields.tutor = 'Use até 120 caracteres.';
  if (!address) fields.address = 'Informe o endereço.';
  else if (address.length > 240) fields.address = 'Use até 240 caracteres.';
  if (pets.length === 0 || pets.every((pet) => pet.length === 0)) fields.pets = 'Informe ao menos 1 pet.';
  else if (pets.length > 20) fields.pets = 'Máximo de 20 pets.';
  else if (pets.some((pet) => pet.length === 0 || pet.length > 80)) fields.pets = 'Cada pet deve ter de 1 a 80 caracteres.';

  let pickupDate: Date | null = null;
  if (typeof pickupDateValue !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(pickupDateValue)) {
    fields.pickupDate = 'Informe uma data válida no formato AAAA-MM-DD.';
  } else {
    pickupDate = new Date(`${pickupDateValue}T00:00:00.000Z`);
    if (Number.isNaN(pickupDate.getTime()) || pickupDate.toISOString().slice(0, 10) !== pickupDateValue) {
      fields.pickupDate = 'Informe uma data válida no formato AAAA-MM-DD.';
      pickupDate = null;
    }
  }

  if (typeof pickupTimeValue !== 'string' || !/^([01]\d|2[0-3]):[0-5]\d$/.test(pickupTimeValue)) {
    fields.pickupTime = 'Informe um horário válido no formato HH:mm.';
  }

  let observations: string | null = null;
  if (observationsValue !== undefined && observationsValue !== null) {
    if (typeof observationsValue !== 'string') fields.observations = 'Observações devem ser um texto.';
    else {
      observations = observationsValue.trim();
      if (observations.length > 1000) fields.observations = 'Use até 1000 caracteres.';
      if (!observations) observations = null;
    }
  }

  if (!paymentStatus) fields.paymentStatus = 'Informe um status de pagamento válido.';
  let outstandingAmount: number | null = null;
  if (paymentStatus === 'pendente') {
    if (typeof outstandingAmountValue !== 'number' || !Number.isFinite(outstandingAmountValue) || outstandingAmountValue <= 0) {
      fields.outstandingAmount = 'Informe um valor pendente positivo.';
    } else {
      outstandingAmount = Math.round(outstandingAmountValue * 100) / 100;
      if (outstandingAmount <= 0) fields.outstandingAmount = 'Informe um valor pendente positivo.';
    }
  } else if (paymentStatus && outstandingAmountValue !== undefined && outstandingAmountValue !== null) {
    fields.outstandingAmount = 'Valor pendente não deve ser informado quando pago ou indo para banho.';
  }

  const own = (key: string) => Object.prototype.hasOwnProperty.call(body, key);
  const deliveryFeeAmount = own('deliveryFeeAmount')
    ? parseDeliveryFeeAmount(body.deliveryFeeAmount, fields, { required: false })
    : undefined;

  const cepValue = own('cep') ? body.cep : undefined;
  const cep = parseCepField(cepValue, fields, 'create');

  if (Object.keys(fields).length) throw new ValidationException('Não foi possível salvar o cadastro.', fields);
  return {
    tutor,
    address,
    cep: cep ?? null,
    pets,
    pickupDate: pickupDate!,
    pickupTime: pickupTimeValue as string,
    observations,
    paymentStatus: paymentStatus as PaymentStatus,
    outstandingAmount,
    deliveryFeeAmount,
  };
}

export function validateDetails(body: unknown): DetailsPatch {
  if (!isObjectBody(body)) badRequest();
  const fields: FieldErrors = {};
  const own = (key: string) => Object.prototype.hasOwnProperty.call(body, key);

  if (!own('address') || typeof body.address !== 'string') {
    fields.address = 'Informe o endereço.';
  }
  const address = typeof body.address === 'string' ? body.address.trim() : '';
  if (own('address') && typeof body.address === 'string') {
    if (!address) fields.address = 'Informe o endereço.';
    else if (address.length > 240) fields.address = 'Use até 240 caracteres.';
  }

  const ownPets = own('pets');
  const petsValue = body.pets;
  const pets = ownPets && Array.isArray(petsValue)
    ? petsValue.map((pet) => typeof pet === 'string' ? pet.trim() : '')
    : [];
  if (!ownPets || !Array.isArray(petsValue)) {
    fields.pets = 'Informe ao menos 1 pet.';
  } else if (pets.length === 0) {
    fields.pets = 'Informe ao menos 1 pet.';
  } else if (pets.length > 20) {
    fields.pets = 'Máximo de 20 pets.';
  } else if (pets.some((pet) => pet.length === 0 || pet.length > 80)) {
    fields.pets = 'Cada pet deve ter de 1 a 80 caracteres.';
  }

  let pickupDate: Date | null = null;
  const pickupDateValue = body.pickupDate;
  if (!own('pickupDate') || typeof pickupDateValue !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(pickupDateValue)) {
    fields.pickupDate = 'Informe uma data válida no formato AAAA-MM-DD.';
  } else {
    pickupDate = new Date(`${pickupDateValue}T00:00:00.000Z`);
    if (Number.isNaN(pickupDate.getTime()) || pickupDate.toISOString().slice(0, 10) !== pickupDateValue) {
      fields.pickupDate = 'Informe uma data válida no formato AAAA-MM-DD.';
      pickupDate = null;
    }
  }

  const pickupTimeValue = body.pickupTime;
  if (!own('pickupTime') || typeof pickupTimeValue !== 'string' || !/^([01]\d|2[0-3]):[0-5]\d$/.test(pickupTimeValue)) {
    fields.pickupTime = 'Informe um horário válido no formato HH:mm.';
  }

  let observations: string | null = null;
  if (own('observations') && body.observations !== undefined && body.observations !== null) {
    if (typeof body.observations !== 'string') fields.observations = 'Observações devem ser um texto.';
    else {
      observations = body.observations.trim();
      if (observations.length > 1000) fields.observations = 'Use até 1000 caracteres.';
      if (!observations) observations = null;
    }
  }

  let paymentStatus: PaymentStatus | null = null;
  if (own('paymentStatus') && typeof body.paymentStatus === 'string' && ['pago', 'pendente', 'indo_para_banho'].includes(body.paymentStatus)) {
    paymentStatus = body.paymentStatus as PaymentStatus;
  } else if (!own('paymentStatus') && typeof body.paid === 'boolean') {
    paymentStatus = body.paid ? 'pago' : 'pendente';
  } else {
    fields.paymentStatus = 'Informe um status de pagamento válido.';
  }

  let outstandingAmount: number | null = null;
  if (paymentStatus === 'pendente') {
    if (typeof body.outstandingAmount !== 'number' || !Number.isFinite(body.outstandingAmount) || body.outstandingAmount <= 0) {
      fields.outstandingAmount = 'Informe um valor pendente positivo.';
    } else {
      outstandingAmount = Math.round(body.outstandingAmount * 100) / 100;
      if (outstandingAmount <= 0) fields.outstandingAmount = 'Informe um valor pendente positivo.';
    }
  } else if (paymentStatus && body.outstandingAmount !== undefined && body.outstandingAmount !== null) {
    fields.outstandingAmount = 'Valor pendente não deve ser informado quando pago ou indo para banho.';
  }

  let deliveryFeeAmount: number | null = null;
  if (!own('deliveryFeeAmount')) {
    fields.deliveryFeeAmount = 'Informe o valor da tele (R$ 0,00 ou mais), ou nulo.';
  } else {
    const parsed = parseDeliveryFeeAmount(body.deliveryFeeAmount, fields, { required: true });
    if (parsed !== undefined) deliveryFeeAmount = parsed;
  }

  const cep = own('cep') ? parseCepField(body.cep, fields, 'details') : undefined;

  if (Object.keys(fields).length) throw new ValidationException('Não foi possível atualizar os detalhes.', fields);
  const patch: DetailsPatch = {
    address,
    pets,
    observations,
    paymentStatus: paymentStatus as PaymentStatus,
    outstandingAmount,
    deliveryFeeAmount,
    pickupDate: pickupDate!,
    pickupTime: pickupTimeValue as string,
  };
  if (cep !== undefined) patch.cep = cep;
  return patch;
}

export function validateDeliveryFeeSuggestion(body: unknown): DeliveryFeeSuggestionInput {
  if (!isObjectBody(body)) badRequest();
  const fields: FieldErrors = {};
  if (
    Object.prototype.hasOwnProperty.call(body, 'shopId') ||
    Object.prototype.hasOwnProperty.call(body, 'storeId')
  ) {
    fields.shopId = 'A loja é definida pela sessão autenticada e não pode ser enviada no corpo.';
  }
  const address = typeof body.address === 'string' ? body.address.trim() : '';
  if (!address) fields.address = 'Informe o endereço.';
  else if (address.length > 240) fields.address = 'Use até 240 caracteres.';
  if (Object.keys(fields).length) {
    throw new ValidationException('Não foi possível sugerir o valor da tele.', fields);
  }
  return { address };
}

export function validateStatus(body: unknown): StatusPatch {
  if (!isObjectBody(body)) badRequest();
  const fields: FieldErrors = {};
  const value: StatusPatch = {};
  const own = (key: string) => Object.prototype.hasOwnProperty.call(body, key);

  if (own('pickupStatus')) {
    if (typeof body.pickupStatus === 'string' && ['pendente', 'a_caminho', 'coletado'].includes(body.pickupStatus)) {
      value.pickupStatus = body.pickupStatus as StatusPatch['pickupStatus'];
    } else fields.pickupStatus = 'Status de retirada inválido.';
  }
  if (own('returnStatus')) {
    if (typeof body.returnStatus === 'string' && ['pendente', 'a_caminho', 'entregue'].includes(body.returnStatus)) {
      value.returnStatus = body.returnStatus as StatusPatch['returnStatus'];
    } else fields.returnStatus = 'Status de devolução inválido.';
  }
  if (!own('pickupStatus') && !own('returnStatus')) {
    fields.pickupStatus = 'Informe ao menos um status.';
    fields.returnStatus = 'Informe ao menos um status.';
  }
  if (Object.keys(fields).length) throw new ValidationException('Não foi possível atualizar o status.', fields);
  return value;
}

export function validateState(body: unknown): boolean {
  if (!isObjectBody(body) || typeof body.returningToStore !== 'boolean') {
    throw new ValidationException('Não foi possível atualizar o status.', { returningToStore: 'Informe verdadeiro ou falso.' });
  }
  return body.returningToStore;
}
