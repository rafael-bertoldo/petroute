import { Injectable, Logger } from '@nestjs/common';

// Provider-resolvable variant (Nominatim/OSM) for the PetRoute store origin.
export const STORE_ADDRESS = 'Av. Dona Adda Mascarenhas de Moraes, 787, Porto Alegre - RS, 91220-140';

export type PickupEstimate = {
  estimatedDistanceKm: number | null;
  estimatedDurationMin: number | null;
  estimatedRoundTripDistanceKm: number | null;
  estimatedRoundTripDurationMin: number | null;
  estimatedOriginAddress: string;
  estimatedProvider: 'osrm-nominatim' | 'unavailable';
};

@Injectable()
export class PickupEstimatorService {
  private readonly logger = new Logger(PickupEstimatorService.name);
  private readonly cache = new Map<string, PickupEstimate>();

  async estimate(destinationAddress: string, originAddress: string = STORE_ADDRESS): Promise<PickupEstimate> {
    const originNormalized = (originAddress ?? '').trim() || STORE_ADDRESS;
    const key = `${this.normalizeAddress(originNormalized)}|${this.normalizeAddress(destinationAddress)}`;
    if (!this.normalizeAddress(destinationAddress)) return this.unavailable(originNormalized);

    const cached = this.cache.get(key);
    if (cached) return cached;

    try {
      const origin = await this.geocode(originNormalized);
      const destination = await this.geocode(destinationAddress);
      if (origin && destination) {
        const coords = `${origin.lon},${origin.lat};${destination.lon},${destination.lat}`;
        const response = await fetch(`https://router.project-osrm.org/route/v1/driving/${coords}?overview=false&steps=false`, {
          headers: { 'User-Agent': 'PetRoute/1.0 (public no-key pickup routing)' },
          signal: AbortSignal.timeout(5000),
        });
        if (response.ok) {
          const data = await response.json() as { code?: string; routes?: Array<{ distance: number; duration: number }> };
          const route = data.routes?.[0];
          if (data.code === 'Ok' && route && Number.isFinite(route.distance) && Number.isFinite(route.duration)) {
            const estimatedDistanceKm = Math.round(route.distance / 100) / 10;
            const estimatedDurationMin = Math.max(1, Math.round(route.duration / 60));
            const estimate: PickupEstimate = {
              estimatedDistanceKm,
              estimatedDurationMin,
              estimatedRoundTripDistanceKm: Math.round(estimatedDistanceKm * 2 * 10) / 10,
              estimatedRoundTripDurationMin: estimatedDurationMin * 2,
              estimatedOriginAddress: originNormalized,
              estimatedProvider: 'osrm-nominatim',
            };
            this.cache.set(key, estimate);
            return estimate;
          }
        }
      }
    } catch (error) {
      // Public/free providers are best-effort. Never block record create/update on estimation failure.
      this.logger.warn(`Pickup estimate unavailable: ${(error as Error)?.message ?? 'unknown error'}`);
    }

    // Do not cache unavailable results: transient provider/rate-limit failures should be retried on next change.
    return this.unavailable(originNormalized);
  }

  private normalizeAddress(address: string): string {
    return (address ?? '').trim().replace(/\s+/g, ' ').toLowerCase();
  }

  /**
   * Strip common Brazilian address complements before geocoding/estimate only.
   * Persisted addresses keep complements for display and Waze.
   */
  stripComplementsForGeocode(address: string): string {
    const normalized = (address ?? '').trim().replace(/\s+/g, ' ');
    if (!normalized) return normalized;
    const complementStart =
      /^(?:apto|apartamento|apt\.?|bloco|bl\.?|sala|sl\.?|casa|fundos|conjunto|cj\.?|lote|lt\.?|andar)\b/i;
    const complementToken =
      /^(?:apto|apartamento|apt\.?|bloco|bl\.?|sala|sl\.?|casa|fundos|conjunto|cj\.?|lote|lt\.?|andar)\s+[^\s,/-]+/i;
    const parts = normalized.split(',').map((part) => part.trim()).filter(Boolean);
    const kept: string[] = [];
    for (const part of parts) {
      if (!complementStart.test(part)) {
        kept.push(part);
        continue;
      }
      const afterComplement = part.replace(complementToken, '').trim().replace(/^-\s*/, '').trim();
      if (afterComplement) kept.push(afterComplement);
    }
    return kept.join(', ').replace(/\s+/g, ' ').trim();
  }

  private unavailable(originAddress: string = STORE_ADDRESS): PickupEstimate {
    return {
      estimatedDistanceKm: null,
      estimatedDurationMin: null,
      estimatedRoundTripDistanceKm: null,
      estimatedRoundTripDurationMin: null,
      estimatedOriginAddress: originAddress || STORE_ADDRESS,
      estimatedProvider: 'unavailable',
    };
  }

  async geocodeAddress(address: string): Promise<{ latitude: number; longitude: number } | null> {
    const result = await this.geocode(address);
    if (!result) return null;
    const latitude = Number(result.lat);
    const longitude = Number(result.lon);
    if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) return null;
    if (latitude < -90 || latitude > 90 || longitude < -180 || longitude > 180) return null;
    return { latitude, longitude };
  }

  private async geocode(address: string): Promise<{ lat: string; lon: string } | null> {
    const normalized = this.stripComplementsForGeocode(address);
    if (!normalized) return null;
    const query = `${normalized}, RS, Brasil`;
    const response = await fetch(`https://nominatim.openstreetmap.org/search?${new URLSearchParams({ q: query, format: 'jsonv2', limit: '1', countrycodes: 'br' })}`, {
      headers: {
        'User-Agent': 'PetRoute/1.0 (public no-key pickup routing)',
        'Accept-Language': 'pt-BR',
      },
      signal: AbortSignal.timeout(5000),
    });
    if (!response.ok) return null;
    const results = await response.json() as Array<{ lat: string; lon: string }>;
    return results[0] ?? null;
  }

}
