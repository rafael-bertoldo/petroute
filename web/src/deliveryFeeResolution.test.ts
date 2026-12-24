import { describe, expect, it } from 'vitest';
import { resolveDeliveryFee } from './deliveryFeeResolution';

describe('resolveDeliveryFee', () => {
  const tiers = [
    { minKm: 5, maxKm: 10, feeAmount: 15 },
    { minKm: 10, maxKm: 15, feeAmount: 20 },
  ];

  it('charges the lowest tier fee for distances below the lowest minKm', () => {
    expect(resolveDeliveryFee(0, tiers)).toMatchObject({
      status: 'below_minimum',
      feeAmount: 15,
      outOfConfiguredRange: false,
    });
    expect(resolveDeliveryFee(4.9, tiers)).toMatchObject({
      status: 'below_minimum',
      feeAmount: 15,
    });
  });

  it('uses half-open brackets so 10 km falls in 10–15', () => {
    expect(resolveDeliveryFee(5, tiers)).toMatchObject({ status: 'matched', feeAmount: 15 });
    expect(resolveDeliveryFee(9.999, tiers)).toMatchObject({ status: 'matched', feeAmount: 15 });
    expect(resolveDeliveryFee(10, tiers)).toMatchObject({ status: 'matched', feeAmount: 20 });
    expect(resolveDeliveryFee(14.9, tiers)).toMatchObject({ status: 'matched', feeAmount: 20 });
  });

  it('flags above the highest maxKm as out of configured range for manual fee', () => {
    expect(resolveDeliveryFee(15, tiers)).toMatchObject({
      status: 'above_maximum',
      feeAmount: null,
      outOfConfiguredRange: true,
      highestMaxKm: 15,
    });
    expect(resolveDeliveryFee(40, tiers)).toMatchObject({
      status: 'above_maximum',
      outOfConfiguredRange: true,
    });
  });

  it('handles empty tiers and invalid distance', () => {
    expect(resolveDeliveryFee(3, [])).toMatchObject({ status: 'no_tiers', feeAmount: null });
    expect(resolveDeliveryFee(-1, tiers)).toMatchObject({ status: 'invalid_distance' });
  });
});
