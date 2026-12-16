import {
  ESTIMATE_UNAVAILABLE_LABEL,
  formatEstimateDistanceKm,
  formatEstimateDurationMin,
  formatRoundTripEstimate,
  hasEstimate,
} from './estimate';

describe('formatEstimateDistanceKm', () => {
  it('formats with one decimal and pt-BR comma', () => {
    expect(formatEstimateDistanceKm(12.3)).toBe('12,3 km');
    expect(formatEstimateDistanceKm(0)).toBe('0,0 km');
    expect(formatEstimateDistanceKm(5)).toBe('5,0 km');
  });

  it('rounds to one decimal place', () => {
    expect(formatEstimateDistanceKm(12.34)).toBe('12,3 km');
    expect(formatEstimateDistanceKm(12.36)).toBe('12,4 km');
  });

  it('returns null for unavailable/invalid values', () => {
    expect(formatEstimateDistanceKm(null)).toBeNull();
    expect(formatEstimateDistanceKm(undefined)).toBeNull();
    expect(formatEstimateDistanceKm(-1)).toBeNull();
    expect(formatEstimateDistanceKm(Number.NaN)).toBeNull();
    expect(formatEstimateDistanceKm(Number.POSITIVE_INFINITY)).toBeNull();
  });
});

describe('formatEstimateDurationMin', () => {
  it('formats minutes under one hour', () => {
    expect(formatEstimateDurationMin(25)).toBe('25 min');
    expect(formatEstimateDurationMin(0)).toBe('0 min');
    expect(formatEstimateDurationMin(59)).toBe('59 min');
  });

  it('formats exact hours and hours with minutes', () => {
    expect(formatEstimateDurationMin(60)).toBe('1 h');
    expect(formatEstimateDurationMin(90)).toBe('1 h 30 min');
    expect(formatEstimateDurationMin(125)).toBe('2 h 5 min');
  });

  it('rounds minutes to nearest integer', () => {
    expect(formatEstimateDurationMin(25.4)).toBe('25 min');
    expect(formatEstimateDurationMin(25.6)).toBe('26 min');
  });

  it('returns null for unavailable/invalid values', () => {
    expect(formatEstimateDurationMin(null)).toBeNull();
    expect(formatEstimateDurationMin(undefined)).toBeNull();
    expect(formatEstimateDurationMin(-5)).toBeNull();
    expect(formatEstimateDurationMin(Number.NaN)).toBeNull();
  });
});

describe('formatRoundTripEstimate', () => {
  it('combines distance and duration when both are available', () => {
    expect(
      formatRoundTripEstimate({
        estimatedRoundTripDistanceKm: 12.3,
        estimatedRoundTripDurationMin: 25,
      }),
    ).toBe('12,3 km · 25 min');
  });

  it('shows only distance when duration is unavailable', () => {
    expect(
      formatRoundTripEstimate({
        estimatedRoundTripDistanceKm: 7,
        estimatedRoundTripDurationMin: null,
      }),
    ).toBe('7,0 km');
  });

  it('shows only duration when distance is unavailable', () => {
    expect(
      formatRoundTripEstimate({
        estimatedRoundTripDistanceKm: null,
        estimatedRoundTripDurationMin: 42,
      }),
    ).toBe('42 min');
  });

  it('returns explicit unavailable label when no estimate exists (no mock)', () => {
    expect(
      formatRoundTripEstimate({
        estimatedRoundTripDistanceKm: null,
        estimatedRoundTripDurationMin: null,
      }),
    ).toBe(ESTIMATE_UNAVAILABLE_LABEL);
    expect(formatRoundTripEstimate({})).toBe(ESTIMATE_UNAVAILABLE_LABEL);
  });

  it('treats invalid numbers as unavailable', () => {
    expect(
      formatRoundTripEstimate({
        estimatedRoundTripDistanceKm: Number.NaN,
        estimatedRoundTripDurationMin: -1,
      }),
    ).toBe(ESTIMATE_UNAVAILABLE_LABEL);
  });
});

describe('hasEstimate', () => {
  it('detects presence of at least one valid value', () => {
    expect(hasEstimate({ estimatedRoundTripDistanceKm: 1, estimatedRoundTripDurationMin: null })).toBe(true);
    expect(hasEstimate({ estimatedRoundTripDistanceKm: null, estimatedRoundTripDurationMin: 1 })).toBe(true);
    expect(hasEstimate({ estimatedRoundTripDistanceKm: null, estimatedRoundTripDurationMin: null })).toBe(false);
  });
});
