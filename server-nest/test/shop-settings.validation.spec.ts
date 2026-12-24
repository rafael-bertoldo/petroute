import {
  findOverlappingPair,
  rangesOverlap,
  resolveDeliveryFee,
  resolveDeliveryFeeAmount,
  validateAddressPatch,
  validateDeliveryFeeTierCreate,
  validateDeliveryFeeTiersReplace,
  validateDeliveryFeeTierUpdate,
} from '../src/shop-settings/shop-settings.validation';

describe('shop-settings validation', () => {
  describe('validateAddressPatch', () => {
    it('accepts a trimmed address', () => {
      expect(validateAddressPatch({ address: '  Rua A, 10  ' })).toEqual({ address: 'Rua A, 10' });
    });

    it('rejects empty address', () => {
      try {
        validateAddressPatch({ address: '   ' });
        fail('expected throw');
      } catch (error: any) {
        expect(error.getStatus()).toBe(422);
        expect(error.getResponse().error.fields.address).toBeTruthy();
      }
    });

    it('rejects client-supplied shopId/storeId', () => {
      try {
        validateAddressPatch({ address: 'Rua A', shopId: 'other-shop' });
        fail('expected throw');
      } catch (error: any) {
        expect(error.getStatus()).toBe(422);
        expect(error.getResponse().error.fields.shopId).toMatch(/sessão autenticada/i);
      }
      try {
        validateAddressPatch({ address: 'Rua A', storeId: 'other-shop' });
        fail('expected throw');
      } catch (error: any) {
        expect(error.getStatus()).toBe(422);
      }
    });
  });

  describe('delivery fee tiers', () => {
    it('accepts the user example brackets', () => {
      const tiers = validateDeliveryFeeTiersReplace({
        tiers: [
          { minKm: 1, maxKm: 10, feeAmount: 15 },
          { minKm: 10, maxKm: 15, feeAmount: 20 },
        ],
      });
      expect(tiers).toEqual([
        { minKm: 1, maxKm: 10, feeAmount: 15 },
        { minKm: 10, maxKm: 15, feeAmount: 20 },
      ]);
    });

    it('rejects overlapping closed ranges (1–10 and 9–15)', () => {
      try {
        validateDeliveryFeeTiersReplace({
          tiers: [
            { minKm: 1, maxKm: 10, feeAmount: 15 },
            { minKm: 9, maxKm: 15, feeAmount: 20 },
          ],
        });
        fail('expected throw');
      } catch (error: any) {
        expect(error.getStatus()).toBe(422);
        expect(error.getResponse().error.fields.tiers).toMatch(/sobrepõem/i);
      }
    });

    it('rejects maxKm <= minKm and negative values', () => {
      expect(() => validateDeliveryFeeTierCreate({ minKm: 10, maxKm: 10, feeAmount: 5 })).toThrow();
      expect(() => validateDeliveryFeeTierCreate({ minKm: -1, maxKm: 5, feeAmount: 5 })).toThrow();
      expect(() => validateDeliveryFeeTierCreate({ minKm: 1, maxKm: 5, feeAmount: -1 })).toThrow();
    });

    it('rejects client-supplied shopId on create/update/replace', () => {
      expect(() =>
        validateDeliveryFeeTierCreate({ minKm: 1, maxKm: 5, feeAmount: 10, shopId: 'x' }),
      ).toThrow();
      expect(() => validateDeliveryFeeTierUpdate({ feeAmount: 12, storeId: 'x' })).toThrow();
      expect(() => validateDeliveryFeeTiersReplace({ tiers: [], shopId: 'x' })).toThrow();
    });

    it('requires at least one field on update', () => {
      try {
        validateDeliveryFeeTierUpdate({});
        fail('expected throw');
      } catch (error: any) {
        expect(error.getStatus()).toBe(400);
      }
    });
  });

  describe('boundary rules', () => {
    it('treats adjacent half-open ranges as non-overlapping', () => {
      expect(rangesOverlap({ minKm: 1, maxKm: 10 }, { minKm: 10, maxKm: 15 })).toBe(false);
      expect(findOverlappingPair([
        { minKm: 1, maxKm: 10 },
        { minKm: 10, maxKm: 15 },
      ])).toBeNull();
    });

    it('assigns boundary distance to the higher tier (10 km → 10–15)', () => {
      const tiers = [
        { minKm: 1, maxKm: 10, feeAmount: 15 },
        { minKm: 10, maxKm: 15, feeAmount: 20 },
      ];
      expect(resolveDeliveryFeeAmount(1, tiers)).toBe(15);
      expect(resolveDeliveryFeeAmount(9.999, tiers)).toBe(15);
      expect(resolveDeliveryFeeAmount(10, tiers)).toBe(20);
      expect(resolveDeliveryFeeAmount(14.9, tiers)).toBe(20);
    });

    it('uses the lowest tier fee below the lowest minKm', () => {
      const tiers = [
        { minKm: 5, maxKm: 10, feeAmount: 15 },
        { minKm: 10, maxKm: 15, feeAmount: 20 },
      ];
      expect(resolveDeliveryFee(0, tiers)).toMatchObject({
        status: 'below_minimum',
        feeAmount: 15,
        outOfConfiguredRange: false,
      });
      expect(resolveDeliveryFee(4.9, tiers)).toMatchObject({
        status: 'below_minimum',
        feeAmount: 15,
      });
      expect(resolveDeliveryFeeAmount(3, tiers)).toBe(15);
    });

    it('includes distance equal to the highest maxKm in the highest tier', () => {
      const tiers = [
        { minKm: 5, maxKm: 10, feeAmount: 15 },
        { minKm: 10, maxKm: 15, feeAmount: 20 },
      ];
      expect(resolveDeliveryFee(15, tiers)).toMatchObject({
        status: 'matched',
        feeAmount: 20,
        outOfConfiguredRange: false,
        highestMaxKm: 15,
      });
      expect(resolveDeliveryFeeAmount(15, tiers)).toBe(20);
    });

    it('flags distance strictly above highest maxKm as out of configured range', () => {
      const tiers = [
        { minKm: 5, maxKm: 10, feeAmount: 15 },
        { minKm: 10, maxKm: 15, feeAmount: 20 },
      ];
      expect(resolveDeliveryFee(15.001, tiers)).toMatchObject({
        status: 'above_maximum',
        feeAmount: null,
        outOfConfiguredRange: true,
        highestMaxKm: 15,
      });
      expect(resolveDeliveryFee(40, tiers).outOfConfiguredRange).toBe(true);
      expect(resolveDeliveryFeeAmount(15.001, tiers)).toBeNull();
    });

    it('treats gaps between non-contiguous tiers as out of configured range', () => {
      const tiers = [
        { minKm: 1, maxKm: 5, feeAmount: 10 },
        { minKm: 10, maxKm: 15, feeAmount: 20 },
      ];
      expect(resolveDeliveryFee(7, tiers)).toMatchObject({
        status: 'above_maximum',
        feeAmount: null,
        outOfConfiguredRange: true,
      });
    });
  });
});
