import { Injectable, Logger, Optional } from '@nestjs/common';

export const DEFAULT_ESTIMATE_DEADLINE_MS = 8000;
const NOMINATIM_MIN_INTERVAL_MS = 1000;

export type PickupEstimate = {
  estimatedDistanceKm: number | null;
  estimatedDurationMin: number | null;
  estimatedRoundTripDistanceKm: number | null;
  estimatedRoundTripDurationMin: number | null;
  estimatedOriginAddress: string | null;
  estimatedProvider: 'osrm-nominatim' | 'unavailable';
};

export type GeocodeCoords = { latitude: number; longitude: number };

export type GeocodeMetadata = {
  queryKind: 'with_neighborhood' | 'without_neighborhood' | 'structured' | 'legacy';
  displayName?: string;
};

export type EstimateOptions = {
  originCoords?: GeocodeCoords;
  destinationCoords?: GeocodeCoords;
  /** Absolute timestamp (ms) after which geocode/routing stops (unavailable). */
  deadline?: number;
};

export type ParsedDisplayAddress =
  | { kind: 'structured'; street: string; number: string; neighborhood: string; city: string }
  | { kind: 'legacy'; query: string };

type NominatimHit = {
  lat: string;
  lon: string;
  display_name?: string;
  address?: {
    road?: string;
    city?: string;
    town?: string;
    municipality?: string;
    village?: string;
    suburb?: string;
  };
};

export type PickupEstimatorDeps = {
  now?: () => number;
  sleep?: (ms: number) => Promise<void>;
};

@Injectable()
export class PickupEstimatorService {
  private readonly logger = new Logger(PickupEstimatorService.name);
  private readonly cache = new Map<string, PickupEstimate>();
  private readonly now: () => number;
  private readonly sleep: (ms: number) => Promise<void>;
  private lastNominatimAt = 0;
  private nominatimQueue: Promise<void> = Promise.resolve();

  constructor(@Optional() deps?: PickupEstimatorDeps) {
    const resolved = deps ?? {};
    this.now = resolved.now ?? (() => Date.now());
    this.sleep = resolved.sleep ?? ((ms) => new Promise((resolve) => setTimeout(resolve, ms)));
  }

  async estimate(
    destinationAddress: string,
    originAddress: string | null,
    options: EstimateOptions = {},
  ): Promise<PickupEstimate> {
    const originNormalized = (originAddress ?? '').trim();
    if (!originNormalized) {
      return this.unavailable(null);
    }

    const destinationNormalized = this.normalizeWhitespace(destinationAddress);
    if (!destinationNormalized) return this.unavailable(originNormalized);

    const deadline = options.deadline ?? this.now() + DEFAULT_ESTIMATE_DEADLINE_MS;
    const key = `${this.normalizeAddress(originNormalized)}|${this.normalizeAddress(destinationNormalized)}`;
    const cached = this.cache.get(key);
    if (cached) return cached;

    try {
      if (this.isPastDeadline(deadline)) return this.unavailable(originNormalized);

      const destination =
        options.destinationCoords
        ?? await this.resolveDestinationGeocode(destinationNormalized, { deadline });
      if (!destination) return this.unavailable(originNormalized);

      const origin =
        options.originCoords
        ?? await this.geocodeOriginSimple(originNormalized, deadline);
      if (!origin) return this.unavailable(originNormalized);

      if (this.isPastDeadline(deadline)) return this.unavailable(originNormalized);

      const coords = `${origin.longitude},${origin.latitude};${destination.longitude},${destination.latitude}`;
      const response = await fetch(
        `https://router.project-osrm.org/route/v1/driving/${coords}?overview=false&steps=false`,
        {
          headers: { 'User-Agent': 'PetRoute/1.0 (public no-key pickup routing)' },
          signal: AbortSignal.timeout(Math.max(500, deadline - this.now())),
        },
      );
      if (response.ok) {
        const data = await response.json() as {
          code?: string;
          routes?: Array<{ distance: number; duration: number }>;
        };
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
    } catch (error) {
      this.logger.warn(`Pickup estimate unavailable: ${(error as Error)?.message ?? 'unknown error'}`);
    }

    return this.unavailable(originNormalized);
  }

  async geocodeAddress(address: string, options?: { deadline?: number }): Promise<GeocodeCoords | null> {
    const normalized = this.normalizeWhitespace(address);
    if (!normalized) return null;
    const deadline = options?.deadline ?? this.now() + DEFAULT_ESTIMATE_DEADLINE_MS;
    const resolved = await this.resolveDestinationGeocode(normalized, { deadline });
    if (!resolved) return null;
    return { latitude: resolved.latitude, longitude: resolved.longitude };
  }

  async resolveDestinationGeocode(
    address: string,
    options?: { deadline?: number },
  ): Promise<(GeocodeCoords & { metadata?: GeocodeMetadata }) | null> {
    const normalized = this.normalizeWhitespace(address);
    if (!normalized) return null;
    const deadline = options?.deadline ?? this.now() + DEFAULT_ESTIMATE_DEADLINE_MS;
    const parsed = parseDisplayAddress(normalized);
    const strategies = buildGeocodeStrategies(parsed);

    for (const strategy of strategies) {
      if (this.isPastDeadline(deadline)) return null;
      const hits = await this.nominatimSearch(strategy.params, deadline);
      for (const hit of hits) {
        if (!this.isAcceptableDestinationHit(hit, parsed)) continue;
        const coords = this.hitToCoords(hit);
        if (!coords) continue;
        return { ...coords, metadata: { queryKind: strategy.kind, displayName: hit.display_name } };
      }
    }
    return null;
  }

  private async geocodeOriginSimple(address: string, deadline: number): Promise<GeocodeCoords | null> {
    const query = `${this.normalizeWhitespace(address)}, RS, Brasil`;
    const hits = await this.nominatimSearch({ q: query }, deadline);
    const hit = hits[0];
    return hit ? this.hitToCoords(hit) : null;
  }

  private isAcceptableDestinationHit(hit: NominatimHit, parsed: ParsedDisplayAddress): boolean {
    if (parsed.kind === 'legacy') {
      return true;
    }
    const resultCity = extractCityFromHit(hit);
    if (!resultCity || !citiesMatch(parsed.city, resultCity)) {
      return false;
    }
    const road = hit.address?.road ?? '';
    return streetsCompatible(parsed.street, parsed.number, road, hit.display_name ?? '');
  }

  private hitToCoords(hit: NominatimHit): GeocodeCoords | null {
    const latitude = Number(hit.lat);
    const longitude = Number(hit.lon);
    if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) return null;
    if (latitude < -90 || latitude > 90 || longitude < -180 || longitude > 180) return null;
    return { latitude, longitude };
  }

  private async nominatimSearch(
    params: Record<string, string>,
    deadline: number,
  ): Promise<NominatimHit[]> {
    if (this.isPastDeadline(deadline)) return [];
    await this.throttleNominatim();
    if (this.isPastDeadline(deadline)) return [];
    const search = new URLSearchParams({
      format: 'jsonv2',
      limit: '5',
      countrycodes: 'br',
      ...params,
    });
    const response = await fetch(`https://nominatim.openstreetmap.org/search?${search}`, {
      headers: {
        'User-Agent': 'PetRoute/1.0 (public no-key pickup routing)',
        'Accept-Language': 'pt-BR',
      },
      signal: AbortSignal.timeout(Math.max(500, deadline - this.now())),
    });
    if (!response.ok) return [];
    return response.json() as Promise<NominatimHit[]>;
  }

  private async throttleNominatim(): Promise<void> {
    const run = async () => {
      const elapsed = this.now() - this.lastNominatimAt;
      if (elapsed < NOMINATIM_MIN_INTERVAL_MS) {
        await this.sleep(NOMINATIM_MIN_INTERVAL_MS - elapsed);
      }
      this.lastNominatimAt = this.now();
    };
    const previous = this.nominatimQueue;
    let release!: () => void;
    this.nominatimQueue = new Promise((resolve) => {
      release = resolve;
    });
    await previous;
    try {
      await run();
    } finally {
      release();
    }
  }

  private isPastDeadline(deadline: number): boolean {
    return this.now() >= deadline;
  }

  private normalizeAddress(address: string): string {
    return (address ?? '').trim().replace(/\s+/g, ' ').toLowerCase();
  }

  private normalizeWhitespace(address: string): string {
    return (address ?? '').trim().replace(/\s+/g, ' ');
  }

  private unavailable(originAddress: string | null): PickupEstimate {
    return {
      estimatedDistanceKm: null,
      estimatedDurationMin: null,
      estimatedRoundTripDistanceKm: null,
      estimatedRoundTripDurationMin: null,
      estimatedOriginAddress: originAddress,
      estimatedProvider: 'unavailable',
    };
  }
}

export function parseDisplayAddress(address: string): ParsedDisplayAddress {
  const trimmed = address.trim().replace(/\s+/g, ' ');
  const match = /^(.+),\s*([^-]+?)\s*-\s*([^,]+),\s*(.+)$/.exec(trimmed);
  if (!match) {
    return { kind: 'legacy', query: trimmed };
  }
  const [, street, number, neighborhood, city] = match;
  if (!street?.trim() || !number?.trim() || !neighborhood?.trim() || !city?.trim()) {
    return { kind: 'legacy', query: trimmed };
  }
  return {
    kind: 'structured',
    street: street.trim(),
    number: number.trim(),
    neighborhood: neighborhood.trim(),
    city: city.trim(),
  };
}

function buildGeocodeStrategies(
  parsed: ParsedDisplayAddress,
): Array<{ kind: GeocodeMetadata['queryKind']; params: Record<string, string> }> {
  if (parsed.kind === 'legacy') {
    return [{ kind: 'legacy', params: { q: `${parsed.query}, RS, Brasil` } }];
  }
  const { street, number, neighborhood, city } = parsed;
  const streetLine = `${street}, ${number}`;
  return [
    {
      kind: 'with_neighborhood',
      params: { q: `${streetLine} - ${neighborhood}, ${city}, RS, Brasil` },
    },
    {
      kind: 'without_neighborhood',
      params: { q: `${streetLine}, ${city}, RS, Brasil` },
    },
    {
      kind: 'structured',
      params: {
        street: streetLine,
        city,
        state: 'RS',
        country: 'Brasil',
      },
    },
  ];
}

function extractCityFromHit(hit: NominatimHit): string | null {
  const addr = hit.address;
  if (!addr) return null;
  return addr.city ?? addr.town ?? addr.municipality ?? addr.village ?? null;
}

function stripAccents(value: string): string {
  return value.normalize('NFD').replace(/\p{M}/gu, '');
}

function normalizeCityKey(value: string): string {
  return stripAccents(value).toLowerCase().replace(/\s+/g, ' ').trim();
}

export function citiesMatch(expected: string, actual: string): boolean {
  const a = normalizeCityKey(expected);
  const b = normalizeCityKey(actual);
  if (!a || !b) return false;
  if (a === b) return true;
  return b.includes(a) || a.includes(b);
}

const STREET_PREFIX_RE =
  /^(rua|r\.|av\.?|avenida|travessa|trav\.?|alameda|estrada|rodovia|praça|largo)\s+/i;

function normalizeStreetKey(street: string): string {
  let value = stripAccents(street).toLowerCase();
  value = value.replace(STREET_PREFIX_RE, '');
  value = value.replace(/[^\p{L}\p{N}\s]/gu, ' ');
  value = value.replace(/\s+/g, ' ').trim();
  return value;
}

function significantTokens(key: string): string[] {
  return key
    .split(/\s+/)
    .filter((token) => token.length > 2 && !/^\d+$/.test(token));
}

export function streetsCompatible(
  expectedStreet: string,
  expectedNumber: string,
  resultRoad: string,
  displayName: string,
): boolean {
  const expectedKey = normalizeStreetKey(`${expectedStreet} ${expectedNumber}`);
  const actualKey = normalizeStreetKey(resultRoad || displayName);
  if (!expectedKey || !actualKey) return false;

  if (expectedKey === actualKey) return true;
  if (actualKey.includes(expectedKey) || expectedKey.includes(actualKey)) return true;

  const expectedTokens = significantTokens(expectedKey);
  const actualTokens = significantTokens(actualKey);
  if (!expectedTokens.length || !actualTokens.length) {
    return false;
  }

  const shared = expectedTokens.filter((token) =>
    actualTokens.some((other) => other === token || other.includes(token) || token.includes(other)),
  );
  if (!shared.length) return false;

  const expectedCore = expectedTokens.join(' ');
  const actualCore = actualTokens.join(' ');
  if (expectedCore !== actualCore) {
    const onlyInExpected = expectedTokens.filter((t) => !shared.includes(t));
    const onlyInActual = actualTokens.filter((t) => !shared.some((s) => t === s || t.includes(s)));
    if (onlyInExpected.length && onlyInActual.length) {
      const distinct = onlyInExpected.some((a) =>
        onlyInActual.some((b) => !a.includes(b) && !b.includes(a)),
      );
      if (distinct) return false;
    }
  }

  const expectedDigits = (expectedStreet + expectedNumber).match(/\d+/g) ?? [];
  const actualDigits = (resultRoad + displayName).match(/\d+/g) ?? [];
  if (expectedDigits.length && actualDigits.length) {
    const expectedJoined = expectedDigits.join('');
    const hasOverlap = actualDigits.some((d) => expectedJoined.includes(d));
    if (!hasOverlap && !actualKey.includes(expectedNumber.replace(/\D/g, ''))) {
      return false;
    }
  }

  return true;
}