import { Injectable, Logger, Optional } from '@nestjs/common';
import { GeocodeUnavailableError } from './geocode-errors';
import { NominatimThrottle, sharedNominatimThrottle } from './nominatim-throttle';
import { lookupCepLocality, type CepLocalityHint } from './viacep-lookup';

export const DEFAULT_ESTIMATE_DEADLINE_MS = 8000;

/** Identifiable User-Agent per Nominatim usage policy (contact via env when set). */
export function nominatimUserAgent(): string {
  const contact = (process.env.NOMINATIM_CONTACT_EMAIL ?? '').trim();
  const contactPart = contact ? `; ${contact}` : '';
  return `PetRoute/1.0 (https://github.com/rafael-bertoldo/petroute${contactPart})`;
}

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
  /**
   * When true, destination was already resolved this save (hit or miss).
   * Prevents a second Nominatim pass after a known miss (`destinationCoords` absent).
   */
  destinationGeocodeResolved?: boolean;
  /** Absolute timestamp (ms) after which geocode/routing stops (unavailable). */
  deadline?: number;
};

export type GeocodeAddressOptions = {
  deadline?: number;
  /** Saved CEP digits — used only as a Nominatim locality hint; never rewrites address text. */
  cep?: string | null;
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
  /** Override process-wide gate (tests). Defaults to sharedNominatimThrottle. */
  nominatimThrottle?: NominatimThrottle;
  /** Override ViaCEP locality lookup (tests). */
  lookupCep?: (cep: string | null | undefined) => Promise<CepLocalityHint | null>;
};

@Injectable()
export class PickupEstimatorService {
  private readonly logger = new Logger(PickupEstimatorService.name);
  private readonly cache = new Map<string, PickupEstimate>();
  private readonly now: () => number;
  private readonly nominatimThrottle: NominatimThrottle;
  private readonly lookupCep: (cep: string | null | undefined) => Promise<CepLocalityHint | null>;

  constructor(@Optional() deps?: PickupEstimatorDeps) {
    const resolved = deps ?? {};
    this.now = resolved.now ?? (() => Date.now());
    this.nominatimThrottle = resolved.nominatimThrottle
      ?? (resolved.now || resolved.sleep
        ? new NominatimThrottle({ now: resolved.now, sleep: resolved.sleep })
        : sharedNominatimThrottle);
    this.lookupCep = resolved.lookupCep ?? ((cep) => lookupCepLocality(cep));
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

      const destination = options.destinationCoords
        ?? (options.destinationGeocodeResolved
          ? null
          : await this.resolveDestinationGeocode(destinationNormalized, { deadline }));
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
          headers: { 'User-Agent': nominatimUserAgent() },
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

  /**
   * Geocode destination. Returns coords, `null` when the map answered and found
   * nothing acceptable, or throws `GeocodeUnavailableError` on temporary failures.
   */
  async geocodeAddress(address: string, options?: GeocodeAddressOptions): Promise<GeocodeCoords | null> {
    const normalized = this.normalizeWhitespace(address);
    if (!normalized) return null;
    const deadline = options?.deadline ?? this.now() + DEFAULT_ESTIMATE_DEADLINE_MS;
    const resolved = await this.resolveDestinationGeocode(normalized, {
      deadline,
      cep: options?.cep,
    });
    if (!resolved) return null;
    return { latitude: resolved.latitude, longitude: resolved.longitude };
  }

  async resolveDestinationGeocode(
    address: string,
    options?: { deadline?: number; cep?: string | null },
  ): Promise<(GeocodeCoords & { metadata?: GeocodeMetadata }) | null> {
    const normalized = this.normalizeWhitespace(address);
    if (!normalized) return null;
    const deadline = options?.deadline ?? this.now() + DEFAULT_ESTIMATE_DEADLINE_MS;
    if (this.isPastDeadline(deadline)) {
      throw new GeocodeUnavailableError('deadline');
    }
    const parsed = parseDisplayAddress(normalized);
    const cepHintRaw = await this.lookupCep(options?.cep);
    const cepHint = resolveCepHintForAddress(parsed, cepHintRaw);
    const legacyParts = parsed.kind === 'legacy' ? tryParseLegacyStreetParts(parsed.query) : null;
    const strategies = buildGeocodeStrategies(parsed, cepHint, legacyParts);

    let sawSuccessfulSearch = false;
    for (const strategy of strategies) {
      if (this.isPastDeadline(deadline)) {
        throw new GeocodeUnavailableError('deadline');
      }
      const hits = await this.nominatimSearch(strategy.params, deadline);
      sawSuccessfulSearch = true;
      for (const hit of hits) {
        if (!this.isAcceptableDestinationHit(hit, parsed, cepHint, legacyParts)) continue;
        const coords = this.hitToCoords(hit);
        if (!coords) continue;
        return { ...coords, metadata: { queryKind: strategy.kind, displayName: hit.display_name } };
      }
    }
    if (!sawSuccessfulSearch) {
      throw new GeocodeUnavailableError('no_search');
    }
    return null;
  }

  private async geocodeOriginSimple(address: string, deadline: number): Promise<GeocodeCoords | null> {
    // Same destination resolution (neighborhood fallback + legacy) so structured
    // shop addresses like `{rua}, {n} - {bairro}, {cidade}` do not fail the
    // naive single-string query that Nominatim often returns empty for.
    const resolved = await this.resolveDestinationGeocode(address, { deadline });
    return resolved ? { latitude: resolved.latitude, longitude: resolved.longitude } : null;
  }

  private isAcceptableDestinationHit(
    hit: NominatimHit,
    parsed: ParsedDisplayAddress,
    cepHint?: CepLocalityHint | null,
    legacyParts?: LegacyStreetParts | null,
  ): boolean {
    if (parsed.kind === 'legacy') {
      if (cepHint?.city) {
        const resultCity = extractCityFromHit(hit);
        if (resultCity && !citiesMatch(cepHint.city, resultCity)) {
          return false;
        }
        // Street check only when CEP-assisted strategies were used (stricter).
        if (legacyParts) {
          const road = hit.address?.road ?? '';
          return streetsCompatible(
            legacyParts.street,
            legacyParts.number,
            road,
            hit.display_name ?? '',
          );
        }
      }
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
    if (this.isPastDeadline(deadline)) {
      throw new GeocodeUnavailableError('deadline');
    }
    return this.nominatimThrottle.runExclusive(async () => {
      if (this.isPastDeadline(deadline)) {
        throw new GeocodeUnavailableError('deadline');
      }
      const search = new URLSearchParams({
        format: 'jsonv2',
        limit: '5',
        countrycodes: 'br',
        // Required so hit.address (city/road) is present for validation.
        addressdetails: '1',
        ...params,
      });
      let response: Response;
      try {
        response = await fetch(`https://nominatim.openstreetmap.org/search?${search}`, {
          headers: {
            'User-Agent': nominatimUserAgent(),
            'Accept-Language': 'pt-BR',
          },
          signal: AbortSignal.timeout(Math.max(500, deadline - this.now())),
        });
      } catch (error) {
        const name = (error as Error)?.name ?? '';
        const message = (error as Error)?.message ?? 'network';
        if (name === 'TimeoutError' || name === 'AbortError' || /aborted|timeout/i.test(message)) {
          throw new GeocodeUnavailableError('timeout');
        }
        throw new GeocodeUnavailableError(`network:${message}`);
      }
      if (!response.ok) {
        throw new GeocodeUnavailableError(`http_${response.status}`);
      }
      try {
        return await response.json() as NominatimHit[];
      } catch {
        throw new GeocodeUnavailableError('malformed_json');
      }
    });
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

const HOUSE_NUMBER_RE = /^(?:\d+[A-Za-z]?|s\/n)$/i;
const CEP_RE = /^\d{5}-?\d{3}$/;
const UF_RE = /^[A-Za-z]{2}$/;

/**
 * Only treat as structured when the string clearly matches reception compose:
 * `{logradouro}, {numero} - {bairro}, {cidade}`. Ambiguous legacy shapes
 * (UF/CEP suffixes, comma-separated city-UF, etc.) stay on the legacy path.
 */
export function parseDisplayAddress(address: string): ParsedDisplayAddress {
  const trimmed = address.trim().replace(/\s+/g, ' ');
  const match = /^([^,]+),\s*([^-]+?)\s*-\s*([^,]+),\s*(.+)$/.exec(trimmed);
  if (!match) {
    return { kind: 'legacy', query: trimmed };
  }
  const street = match[1]?.trim() ?? '';
  const number = match[2]?.trim() ?? '';
  const neighborhood = match[3]?.trim() ?? '';
  const city = match[4]?.trim() ?? '';
  if (!street || !number || !neighborhood || !city) {
    return { kind: 'legacy', query: trimmed };
  }
  // Street must be a single logradouro segment (no nested commas).
  if (street.includes(',')) {
    return { kind: 'legacy', query: trimmed };
  }
  if (!HOUSE_NUMBER_RE.test(number)) {
    return { kind: 'legacy', query: trimmed };
  }
  if (UF_RE.test(neighborhood) || CEP_RE.test(neighborhood)) {
    return { kind: 'legacy', query: trimmed };
  }
  // City must not be UF/CEP, and must not look like "Porto Alegre - RS" leftovers.
  if (UF_RE.test(city) || CEP_RE.test(city) || /-\s*[A-Za-z]{2}\b/.test(city) || CEP_RE.test(city.replace(/\s/g, ''))) {
    return { kind: 'legacy', query: trimmed };
  }
  // Reject city tails that still embed postal/UF noise.
  if (/,/.test(city) || /\bRS\b/i.test(city) || /\d{5}/.test(city)) {
    return { kind: 'legacy', query: trimmed };
  }
  return {
    kind: 'structured',
    street,
    number,
    neighborhood,
    city,
  };
}

export type LegacyStreetParts = {
  street: string;
  number: string;
  neighborhood: string | null;
};

const ADDRESS_COMPLEMENT_RE =
  /^(apto|apartamento|ap\.?|bloco|bl\.?|casa|fundos|sala|compl\.?|complemento)\b/i;

/** True for apto/bloco fragments that must not be treated as a neighborhood. */
export function isAddressComplementFragment(value: string): boolean {
  return ADDRESS_COMPLEMENT_RE.test(value.trim());
}

/**
 * Recover street/number/(neighborhood) from legacy shapes like
 * `rua Aguias, 40- Jardim Algarve` without inventing a city.
 */
export function tryParseLegacyStreetParts(query: string): LegacyStreetParts | null {
  const trimmed = query.trim().replace(/\s+/g, ' ');
  const withDash = /^([^,]+),\s*(\d+[A-Za-z]?)\s*-\s*(.+)$/i.exec(trimmed);
  if (withDash) {
    const street = withDash[1]?.trim() ?? '';
    const number = withDash[2]?.trim() ?? '';
    const rest = withDash[3]?.trim() ?? '';
    if (!street || !number || street.includes(',')) return null;
    if (CEP_RE.test(rest) || UF_RE.test(rest)) return null;
    if (isAddressComplementFragment(rest)) {
      return { street, number, neighborhood: null };
    }
    return { street, number, neighborhood: rest };
  }
  const numberOnly = /^([^,]+),\s*(\d+[A-Za-z]?)$/i.exec(trimmed);
  if (numberOnly) {
    const street = numberOnly[1]?.trim() ?? '';
    const number = numberOnly[2]?.trim() ?? '';
    if (!street || !number || street.includes(',')) return null;
    return { street, number, neighborhood: null };
  }
  return null;
}

/**
 * When structured city disagrees with ViaCEP city, drop the CEP hint so we do
 * not silently pin the wrong municipality.
 */
export function resolveCepHintForAddress(
  parsed: ParsedDisplayAddress,
  cepHint: CepLocalityHint | null | undefined,
): CepLocalityHint | null {
  if (!cepHint?.city) return null;
  if (parsed.kind === 'structured' && !citiesMatch(parsed.city, cepHint.city)) {
    return null;
  }
  return cepHint;
}

export function buildGeocodeStrategies(
  parsed: ParsedDisplayAddress,
  cepHint?: CepLocalityHint | null,
  legacyParts?: LegacyStreetParts | null,
): Array<{ kind: GeocodeMetadata['queryKind']; params: Record<string, string> }> {
  if (parsed.kind === 'legacy') {
    // Without CEP/city: do not invent a municipality — single legacy query only.
    if (!cepHint?.city) {
      return [{ kind: 'legacy', params: { q: `${parsed.query}, RS, Brasil` } }];
    }
    const state = cepHint.state || 'RS';
    const parts = legacyParts ?? tryParseLegacyStreetParts(parsed.query);
    if (parts) {
      const streetLine = `${parts.street}, ${parts.number}`;
      const strategies: Array<{ kind: GeocodeMetadata['queryKind']; params: Record<string, string> }> = [];
      if (parts.neighborhood) {
        strategies.push({
          kind: 'with_neighborhood',
          params: {
            q: `${streetLine} - ${parts.neighborhood}, ${cepHint.city}, ${state}, Brasil`,
          },
        });
      }
      strategies.push({
        kind: 'without_neighborhood',
        params: { q: `${streetLine}, ${cepHint.city}, ${state}, Brasil` },
      });
      strategies.push({
        kind: 'structured',
        params: {
          street: streetLine,
          city: cepHint.city,
          state,
          country: 'Brasil',
          postalcode: cepHint.postalcode,
        },
      });
      return strategies;
    }
    return [
      {
        kind: 'legacy',
        params: { q: `${parsed.query}, ${cepHint.city}, ${state}, Brasil` },
      },
    ];
  }
  const { street, number, neighborhood, city } = parsed;
  const streetLine = `${street}, ${number}`;
  const state = cepHint?.state || 'RS';
  const structured: Record<string, string> = {
    street: streetLine,
    city,
    state,
    country: 'Brasil',
  };
  if (cepHint?.postalcode) {
    structured.postalcode = cepHint.postalcode;
  }
  return [
    {
      kind: 'with_neighborhood',
      params: { q: `${streetLine} - ${neighborhood}, ${city}, ${state}, Brasil` },
    },
    {
      kind: 'without_neighborhood',
      params: { q: `${streetLine}, ${city}, ${state}, Brasil` },
    },
    {
      kind: 'structured',
      params: structured,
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

/** Portuguese number words → digits (street names like "Vinte e Quatro" ↔ "24"). */
const PT_ONES: Record<string, number> = {
  zero: 0,
  um: 1,
  uma: 1,
  dois: 2,
  duas: 2,
  tres: 3,
  quatro: 4,
  cinco: 5,
  seis: 6,
  sete: 7,
  oito: 8,
  nove: 9,
  dez: 10,
  onze: 11,
  doze: 12,
  treze: 13,
  quatorze: 14,
  catorze: 14,
  quinze: 15,
  dezesseis: 16,
  dezessete: 17,
  dezoito: 18,
  dezenove: 19,
};

const PT_TENS: Record<string, number> = {
  vinte: 20,
  trinta: 30,
  quarenta: 40,
  cinquenta: 50,
  sessenta: 60,
  setenta: 70,
  oitenta: 80,
  noventa: 90,
};

export function expandPortugueseNumberWords(input: string): string {
  const raw = stripAccents(input).toLowerCase();
  const tokens = raw.split(/\s+/).filter(Boolean);
  const out: string[] = [];
  for (let i = 0; i < tokens.length; i += 1) {
    const t = tokens[i];
    if (Object.prototype.hasOwnProperty.call(PT_TENS, t)) {
      let value = PT_TENS[t];
      if (tokens[i + 1] === 'e' && tokens[i + 2] && Object.prototype.hasOwnProperty.call(PT_ONES, tokens[i + 2])) {
        value += PT_ONES[tokens[i + 2]];
        i += 2;
      }
      out.push(String(value));
      continue;
    }
    if (Object.prototype.hasOwnProperty.call(PT_ONES, t)) {
      out.push(String(PT_ONES[t]));
      continue;
    }
    if (t === 'e') {
      // Drop connective when it did not bind a tens+ones pair above.
      continue;
    }
    out.push(t);
  }
  return out.join(' ');
}

function normalizeStreetKey(street: string): string {
  let value = expandPortugueseNumberWords(street);
  value = value.replace(STREET_PREFIX_RE, '');
  value = value.replace(/[^\p{L}\p{N}\s]/gu, ' ');
  value = value.replace(/\s+/g, ' ').trim();
  return value;
}

function significantTokens(key: string): string[] {
  return key
    .split(/\s+/)
    .filter((token) => token.length > 0 && !/^(de|da|do|das|dos|e)$/i.test(token));
}

/**
 * Compare logradouro names. House number is not part of the street identity
 * (OSM `road` rarely includes it). Written numbers and digits are equivalent.
 */
export function streetsCompatible(
  expectedStreet: string,
  _expectedNumber: string,
  resultRoad: string,
  displayName: string,
): boolean {
  const expectedKey = normalizeStreetKey(expectedStreet);
  const actualKey = normalizeStreetKey(resultRoad || displayName.split(',')[0] || '');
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

  const onlyInExpected = expectedTokens.filter((t) => !shared.includes(t));
  const onlyInActual = actualTokens.filter((t) => !shared.some((s) => t === s || t.includes(s) || s.includes(t)));
  if (onlyInExpected.length && onlyInActual.length) {
    const distinct = onlyInExpected.some((a) =>
      onlyInActual.some((b) => a !== b && !a.includes(b) && !b.includes(a)),
    );
    if (distinct) return false;
  }

  // Require overlapping significant tokens covering most of the shorter name.
  const shorter = Math.min(expectedTokens.length, actualTokens.length);
  if (shared.length < Math.max(1, Math.ceil(shorter * 0.6))) {
    return false;
  }

  return true;
}