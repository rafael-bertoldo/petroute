import { describe, expect, it } from 'vitest';
import { getDeliveryFeeSuggestionHint } from './deliveryFeeSuggestionUi';
import type { DeliveryFeeSuggestion } from './types';

function baseSuggestion(
  overrides: Partial<DeliveryFeeSuggestion> = {},
): DeliveryFeeSuggestion {
  return {
    address: 'Rua A, 1 - Centro, Porto Alegre',
    estimatedDistanceKm: null,
    estimatedRoundTripDistanceKm: null,
    hasDeliveryFeeTiers: true,
    feeAmount: null,
    status: 'matched',
    outOfConfiguredRange: false,
    lowestMinKm: 0,
    highestMaxKm: 10,
    createOmitsFeeUsesSuggestion: true,
    ...overrides,
  };
}

describe('getDeliveryFeeSuggestionHint', () => {
  it('returns shop settings warning for missing_shop_address', () => {
    const hint = getDeliveryFeeSuggestionHint(
      baseSuggestion({ status: 'missing_shop_address' }),
    );
    expect(hint).toMatchObject({
      id: 'missing_shop_address',
      tone: 'warning',
    });
    expect(hint?.message).toContain('Configurações');
    expect(hint?.message).not.toMatch(/localizar este endereço/i);
  });

  it('returns distance estimate hint for invalid_distance', () => {
    const hint = getDeliveryFeeSuggestionHint(baseSuggestion({ status: 'invalid_distance' }));
    expect(hint).toMatchObject({
      id: 'invalid_distance',
      tone: 'hint',
    });
    expect(hint?.message).toMatch(/Não foi possível estimar a distância/i);
    expect(hint?.message).not.toContain('Configurações');
    expect(hint?.message).not.toMatch(/localizar este endereço/i);
  });

  it('returns null for matched suggestions', () => {
    expect(
      getDeliveryFeeSuggestionHint(
        baseSuggestion({ status: 'matched', feeAmount: 15, estimatedDistanceKm: 4 }),
      ),
    ).toBeNull();
  });
});