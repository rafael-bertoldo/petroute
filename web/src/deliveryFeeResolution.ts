/**
 * Mirrors server-nest shop-settings delivery fee resolution rules.
 * Not wired into dashboard/delivery flows yet — Settings preview and future pricing reuse.
 */

export type DeliveryFeeTierLike = {
  minKm: number;
  maxKm: number;
  feeAmount: number;
};

export type DeliveryFeeResolutionStatus =
  | 'matched'
  | 'below_minimum'
  | 'above_maximum'
  | 'no_tiers'
  | 'invalid_distance';

export type DeliveryFeeResolution = {
  status: DeliveryFeeResolutionStatus;
  feeAmount: number | null;
  /** Distance strictly above highest maxKm (or in a gap) — warn and allow manual/custom fee. */
  outOfConfiguredRange: boolean;
  matchedTier: DeliveryFeeTierLike | null;
  lowestMinKm: number | null;
  highestMaxKm: number | null;
};

/**
 * Non-highest tiers: half-open [minKm, maxKm).
 * Highest tier: inclusive upper bound [minKm, maxKm].
 * Below lowest minKm → lowest tier fee.
 * Strictly above highest maxKm (or gaps) → outOfConfiguredRange, feeAmount null.
 */
export function resolveDeliveryFee(
  distanceKm: number,
  tiers: DeliveryFeeTierLike[],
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

  return {
    status: 'above_maximum',
    feeAmount: null,
    outOfConfiguredRange: true,
    matchedTier: null,
    lowestMinKm: lowest.minKm,
    highestMaxKm: highest.maxKm,
  };
}
