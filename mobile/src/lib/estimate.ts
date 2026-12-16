/**
 * Formatting helpers for the store-to-tutor round-trip estimate.
 *
 * Values come from the backend (OSRM/route service) and are already the
 * round-trip (ida e volta loja <-> tutor). The mobile never computes
 * estimates and never falls back to mocked values: when a value is absent
 * the UI must show an explicit unavailable label.
 */

export const ESTIMATE_UNAVAILABLE_LABEL = 'Estimativa indisponível';

export type EstimateInput = {
  estimatedRoundTripDistanceKm?: number | null;
  estimatedRoundTripDurationMin?: number | null;
};

function isFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0;
}

/** Formats kilometers with one decimal place using pt-BR separator: 12.3 -> "12,3 km". */
export function formatEstimateDistanceKm(
  value: number | null | undefined,
): string | null {
  if (!isFiniteNumber(value)) {
    return null;
  }
  const fixed = value.toFixed(1).replace('.', ',');
  return `${fixed} km`;
}

/** Formats minutes as "25 min" or "1 h 10 min" when >= 60. */
export function formatEstimateDurationMin(
  value: number | null | undefined,
): string | null {
  if (!isFiniteNumber(value)) {
    return null;
  }
  const totalMinutes = Math.round(value);
  if (totalMinutes < 60) {
    return `${totalMinutes} min`;
  }
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;
  if (minutes === 0) {
    return `${hours} h`;
  }
  return `${hours} h ${minutes} min`;
}

/**
 * Returns a single display string for the round-trip estimate.
 * Shows available parts; when none are available returns the explicit
 * unavailable label (never a mocked number).
 */
export function formatRoundTripEstimate(input: EstimateInput): string {
  const distance = formatEstimateDistanceKm(input.estimatedRoundTripDistanceKm);
  const duration = formatEstimateDurationMin(input.estimatedRoundTripDurationMin);

  if (distance && duration) {
    return `${distance} · ${duration}`;
  }
  if (distance) {
    return distance;
  }
  if (duration) {
    return duration;
  }
  return ESTIMATE_UNAVAILABLE_LABEL;
}

export function hasEstimate(input: EstimateInput): boolean {
  return (
    isFiniteNumber(input.estimatedRoundTripDistanceKm) ||
    isFiniteNumber(input.estimatedRoundTripDurationMin)
  );
}
