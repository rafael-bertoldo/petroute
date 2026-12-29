import { describe, expect, it } from 'vitest';
import {
  ADDRESS_UNLOCATED_MESSAGE,
  isAddressUnlocated,
  isEstimateUnavailableWithCoords,
} from './addressUnlocated';

describe('addressUnlocated helpers', () => {
  it('treats null lat/lng as unlocated', () => {
    expect(isAddressUnlocated({ latitude: null, longitude: null })).toBe(true);
    expect(isAddressUnlocated({ latitude: undefined, longitude: undefined })).toBe(true);
  });

  it('never marks records with coordinates as unlocated', () => {
    expect(isAddressUnlocated({ latitude: -30.1, longitude: -51.2 })).toBe(false);
    expect(
      isAddressUnlocated({
        latitude: -30.1,
        longitude: -51.2,
        estimatedRoundTripDistanceKm: null,
      } as never),
    ).toBe(false);
  });

  it('flags estimate-only failure separately from unlocated', () => {
    expect(
      isEstimateUnavailableWithCoords({
        latitude: -30.1,
        longitude: -51.2,
        estimatedRoundTripDistanceKm: null,
      }),
    ).toBe(true);
    expect(
      isEstimateUnavailableWithCoords({
        latitude: null,
        longitude: null,
        estimatedRoundTripDistanceKm: null,
      }),
    ).toBe(false);
    expect(ADDRESS_UNLOCATED_MESSAGE).toMatch(/Confira o endereço/i);
  });
});
