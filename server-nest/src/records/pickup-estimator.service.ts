import { Injectable } from '@nestjs/common';

export const STORE_ADDRESS = 'Av. Adda Mascarenhas de Morais, 787, loja 6, Jardim Planalto, Porto Alegre/RS, CEP 91220-140';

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
  private readonly cache = new Map<string, PickupEstimate>();

  async estimate(destinationAddress: string): Promise<PickupEstimate> {
    const key = destinationAddress.trim().toLowerCase();
    const cached = this.cache.get(key);
    if (cached) return cached;

    try {
      const origin = await this.geocode(STORE_ADDRESS);
      const destination = await this.geocode(destinationAddress);
      if (origin && destination) {
        const coords = `${origin.lon},${origin.lat};${destination.lon},${destination.lat}`;
        const response = await fetch(`https://router.project-osrm.org/route/v1/driving/${coords}?overview=false&steps=false`, {
          headers: { 'User-Agent': 'PetRoute/1.0' },
          signal: AbortSignal.timeout(5000),
        });
        if (response.ok) {
          const data = await response.json() as { code?: string; routes?: Array<{ distance: number; duration: number }> };
          const route = data.routes?.[0];
          if (data.code === 'Ok' && route) {
            const estimatedDistanceKm = Math.round(route.distance / 100) / 10;
            const estimatedDurationMin = Math.max(1, Math.round(route.duration / 60));
            const estimate: PickupEstimate = {
              estimatedDistanceKm,
              estimatedDurationMin,
              estimatedRoundTripDistanceKm: Math.round(estimatedDistanceKm * 2 * 10) / 10,
              estimatedRoundTripDurationMin: estimatedDurationMin * 2,
              estimatedOriginAddress: STORE_ADDRESS,
              estimatedProvider: 'osrm-nominatim',
            };
            this.cache.set(key, estimate);
            return estimate;
          }
        }
      }
    } catch {
      // Public providers are optional: an explicit local estimate is used below.
    }

    const estimate: PickupEstimate = {
      estimatedDistanceKm: null,
      estimatedDurationMin: null,
      estimatedRoundTripDistanceKm: null,
      estimatedRoundTripDurationMin: null,
      estimatedOriginAddress: STORE_ADDRESS,
      estimatedProvider: 'unavailable',
    };
    this.cache.set(key, estimate);
    return estimate;
  }

  private async geocode(address: string): Promise<{ lat: string; lon: string } | null> {
    const query = `${address}, Porto Alegre, RS, Brasil`;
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
