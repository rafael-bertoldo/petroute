import { badRequest, ValidationException } from '../common/errors';
import { isObjectBody } from '../records/validation';

export type AddressPatch = {
  address: string;
};

export type DeliveryFeeTierInput = {
  minKm: number;
  maxKm: number;
  feeAmount: number;
};

export type DeliveryFeeTierUpdateInput = {
  minKm?: number;
  maxKm?: number;
  feeAmount?: number;
};

export type SettingsFieldErrors = Partial<
  Record<'address' | 'minKm' | 'maxKm' | 'feeAmount' | 'tiers' | 'shopId', string>
>;

const ADDRESS_MAX = 240;
const FEE_MAX = 999_999.99;
const KM_MAX = 10_000;

function isFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

function roundMoney(value: number): number {
  return Math.round(value * 100) / 100;
}

function roundKm(value: number): number {
  return Math.round(value * 1000) / 1000;
}

function rejectClientShopId(body: Record<string, unknown>): void {
  // Client-supplied shopId must never influence scoping; reject clearly if present.
  if (Object.prototype.hasOwnProperty.call(body, 'shopId') || Object.prototype.hasOwnProperty.call(body, 'storeId')) {
    const fields: SettingsFieldErrors = {
      shopId: 'A loja é definida pela sessão autenticada e não pode ser enviada no corpo.',
    };
    throw new ValidationException('Não foi possível validar a solicitação.', fields);
  }
}

export function validateAddressPatch(body: unknown): AddressPatch {
  if (!isObjectBody(body)) badRequest();
  rejectClientShopId(body);

  const fields: SettingsFieldErrors = {};
  const address = typeof body.address === 'string' ? body.address.trim() : '';
  if (!address) fields.address = 'Informe o endereço da loja.';
  else if (address.length > ADDRESS_MAX) fields.address = `Use até ${ADDRESS_MAX} caracteres.`;

  if (Object.keys(fields).length) {
    throw new ValidationException('Não foi possível atualizar o endereço.', fields);
  }
  return { address };
}

function parseTierFields(
  body: Record<string, unknown>,
  options: { requireAll: boolean },
): { input: DeliveryFeeTierInput | DeliveryFeeTierUpdateInput; fields: SettingsFieldErrors } {
  const fields: SettingsFieldErrors = {};
  const hasMin = body.minKm !== undefined;
  const hasMax = body.maxKm !== undefined;
  const hasFee = body.feeAmount !== undefined;

  if (options.requireAll && (!hasMin || !hasMax || !hasFee)) {
    if (!hasMin) fields.minKm = 'Informe a quilometragem mínima.';
    if (!hasMax) fields.maxKm = 'Informe a quilometragem máxima.';
    if (!hasFee) fields.feeAmount = 'Informe o valor da taxa.';
  }

  let minKm: number | undefined;
  let maxKm: number | undefined;
  let feeAmount: number | undefined;

  if (hasMin || options.requireAll) {
    if (!isFiniteNumber(body.minKm) || body.minKm < 0 || body.minKm > KM_MAX) {
      fields.minKm = 'Informe uma quilometragem mínima válida (0 ou mais).';
    } else {
      minKm = roundKm(body.minKm);
    }
  }

  if (hasMax || options.requireAll) {
    if (!isFiniteNumber(body.maxKm) || body.maxKm < 0 || body.maxKm > KM_MAX) {
      fields.maxKm = 'Informe uma quilometragem máxima válida (maior que a mínima).';
    } else {
      maxKm = roundKm(body.maxKm);
    }
  }

  if (hasFee || options.requireAll) {
    if (!isFiniteNumber(body.feeAmount) || body.feeAmount < 0 || body.feeAmount > FEE_MAX) {
      fields.feeAmount = 'Informe um valor de taxa válido (R$ 0,00 ou mais).';
    } else {
      feeAmount = roundMoney(body.feeAmount);
    }
  }

  if (minKm !== undefined && maxKm !== undefined && !(maxKm > minKm)) {
    fields.maxKm = 'A quilometragem máxima deve ser maior que a mínima.';
  }

  const input: DeliveryFeeTierInput | DeliveryFeeTierUpdateInput = {};
  if (minKm !== undefined) (input as DeliveryFeeTierInput).minKm = minKm;
  if (maxKm !== undefined) (input as DeliveryFeeTierInput).maxKm = maxKm;
  if (feeAmount !== undefined) (input as DeliveryFeeTierInput).feeAmount = feeAmount;
  return { input, fields };
}

export function validateDeliveryFeeTierCreate(body: unknown): DeliveryFeeTierInput {
  if (!isObjectBody(body)) badRequest();
  rejectClientShopId(body);
  const { input, fields } = parseTierFields(body, { requireAll: true });
  if (Object.keys(fields).length) {
    throw new ValidationException('Não foi possível cadastrar a faixa de taxa.', fields);
  }
  return input as DeliveryFeeTierInput;
}

export function validateDeliveryFeeTierUpdate(body: unknown): DeliveryFeeTierUpdateInput {
  if (!isObjectBody(body)) badRequest();
  rejectClientShopId(body);
  if (body.minKm === undefined && body.maxKm === undefined && body.feeAmount === undefined) {
    badRequest();
  }
  const { input, fields } = parseTierFields(body, { requireAll: false });
  if (Object.keys(fields).length) {
    throw new ValidationException('Não foi possível atualizar a faixa de taxa.', fields);
  }
  return input;
}

export function validateDeliveryFeeTiersReplace(body: unknown): DeliveryFeeTierInput[] {
  if (!isObjectBody(body)) badRequest();
  rejectClientShopId(body);
  if (!Array.isArray(body.tiers)) {
    throw new ValidationException('Não foi possível salvar as faixas de taxa.', {
      tiers: 'Envie a lista de faixas de taxa.',
    });
  }
  if (body.tiers.length > 50) {
    throw new ValidationException('Não foi possível salvar as faixas de taxa.', {
      tiers: 'Máximo de 50 faixas por loja.',
    });
  }

  const tiers: DeliveryFeeTierInput[] = [];
  for (let index = 0; index < body.tiers.length; index += 1) {
    const item = body.tiers[index];
    if (!isObjectBody(item)) {
      throw new ValidationException('Não foi possível salvar as faixas de taxa.', {
        tiers: `Faixa ${index + 1} inválida.`,
      });
    }
    const { input, fields } = parseTierFields(item, { requireAll: true });
    if (Object.keys(fields).length) {
      const first = Object.values(fields)[0] ?? 'Faixa inválida.';
      throw new ValidationException('Não foi possível salvar as faixas de taxa.', {
        tiers: `Faixa ${index + 1}: ${first}`,
        ...fields,
      });
    }
    tiers.push(input as DeliveryFeeTierInput);
  }

  const overlap = findOverlappingPair(tiers);
  if (overlap) {
    throw new ValidationException('Não foi possível salvar as faixas de taxa.', {
      tiers: `As faixas ${overlap.a + 1} e ${overlap.b + 1} se sobrepõem. Use intervalos semiabertos [mín, máx) sem sobreposição (ex.: 1–10 e 10–15).`,
    });
  }

  return tiers;
}

/**
 * Half-open intervals [minKm, maxKm) overlap when a.min < b.max && b.min < a.max.
 * Adjacent tiers that share a boundary (1–10 and 10–15) do NOT overlap.
 */
export function rangesOverlap(
  a: { minKm: number; maxKm: number },
  b: { minKm: number; maxKm: number },
): boolean {
  return a.minKm < b.maxKm && b.minKm < a.maxKm;
}

export function findOverlappingPair(
  tiers: Array<{ minKm: number; maxKm: number }>,
): { a: number; b: number } | null {
  for (let i = 0; i < tiers.length; i += 1) {
    for (let j = i + 1; j < tiers.length; j += 1) {
      if (rangesOverlap(tiers[i], tiers[j])) return { a: i, b: j };
    }
  }
  return null;
}

export type DeliveryFeeResolutionStatus =
  | 'matched'
  | 'below_minimum'
  | 'above_maximum'
  | 'no_tiers'
  | 'invalid_distance';

export type DeliveryFeeResolution = {
  status: DeliveryFeeResolutionStatus;
  feeAmount: number | null;
  /** True when distance is strictly above the highest maxKm (or in a gap) — UI should warn and allow a manual/custom fee. */
  outOfConfiguredRange: boolean;
  matchedTier: { minKm: number; maxKm: number; feeAmount: number } | null;
  lowestMinKm: number | null;
  highestMaxKm: number | null;
};

/**
 * Resolve delivery fee for a distance.
 *
 * Bracket membership:
 * - Non-highest tiers: half-open [minKm, maxKm) so a shared boundary like 10 km with
 *   tiers 1–10 and 10–15 falls in 10–15.
 * - Highest tier: closed on the upper bound [minKm, maxKm] so distanceKm === maxKm
 *   still uses that tier's fee.
 *
 * Product rules:
 * - distanceKm < lowestTier.minKm → charge the lowest tier's fee (below_minimum).
 * - distanceKm > highestTier.maxKm (strictly greater), or gaps between non-contiguous
 *   tiers → out of configured scope (above_maximum): feeAmount is null; receptionist
 *   should set a manual/custom fee.
 * - No tiers configured → no_tiers.
 *
 * This helper is intentionally unused by dashboard/delivery flows today; it exists so a
 * future pricing UI can reuse the same rules without inventing new ones.
 */
export function resolveDeliveryFee(
  distanceKm: number,
  tiers: Array<{ minKm: number; maxKm: number; feeAmount: number }>,
): DeliveryFeeResolution {
  if (!Number.isFinite(distanceKm) || distanceKm < 0) {
    return {
      status: 'invalid_distance',
      feeAmount: null,
      outOfConfiguredRange: false,
      matchedTier: null,
      lowestMinKm: null,
      highestMaxKm: null,
    };
  }

  if (!tiers.length) {
    return {
      status: 'no_tiers',
      feeAmount: null,
      outOfConfiguredRange: false,
      matchedTier: null,
      lowestMinKm: null,
      highestMaxKm: null,
    };
  }

  const sorted = [...tiers].sort((a, b) => a.minKm - b.minKm || a.maxKm - b.maxKm);
  const lowest = sorted[0];
  const highest = sorted[sorted.length - 1];

  if (distanceKm < lowest.minKm) {
    return {
      status: 'below_minimum',
      feeAmount: lowest.feeAmount,
      outOfConfiguredRange: false,
      matchedTier: lowest,
      lowestMinKm: lowest.minKm,
      highestMaxKm: highest.maxKm,
    };
  }

  const match = sorted.find((tier, index) => {
    const isHighest = index === sorted.length - 1;
    if (isHighest) return distanceKm >= tier.minKm && distanceKm <= tier.maxKm;
    return distanceKm >= tier.minKm && distanceKm < tier.maxKm;
  });
  if (match) {
    return {
      status: 'matched',
      feeAmount: match.feeAmount,
      outOfConfiguredRange: false,
      matchedTier: match,
      lowestMinKm: lowest.minKm,
      highestMaxKm: highest.maxKm,
    };
  }

  // distanceKm > highest.maxKm, or gaps between non-contiguous tiers.
  return {
    status: 'above_maximum',
    feeAmount: null,
    outOfConfiguredRange: true,
    matchedTier: null,
    lowestMinKm: lowest.minKm,
    highestMaxKm: highest.maxKm,
  };
}

/** Convenience: fee amount only (null when out of scope / invalid / no tiers). */
export function resolveDeliveryFeeAmount(
  distanceKm: number,
  tiers: Array<{ minKm: number; maxKm: number; feeAmount: number }>,
): number | null {
  return resolveDeliveryFee(distanceKm, tiers).feeAmount;
}
