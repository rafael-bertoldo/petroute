/**
 * Temporary geocode failure: Nominatim/OSRM could not be consulted reliably
 * (HTTP 5xx/429, timeout, network, bad config, deadline mid-flight).
 * Must NOT set geocodeFailedAt — row stays backfill-eligible.
 */
export class GeocodeUnavailableError extends Error {
  readonly reason: string;

  constructor(reason: string) {
    super(`Geocode unavailable: ${reason}`);
    this.name = 'GeocodeUnavailableError';
    this.reason = reason;
  }
}

export function isGeocodeUnavailableError(error: unknown): error is GeocodeUnavailableError {
  return error instanceof GeocodeUnavailableError
    || (typeof error === 'object'
      && error !== null
      && (error as { name?: string }).name === 'GeocodeUnavailableError');
}
