import {
  PickupEstimatorService,
  citiesMatch,
  parseDisplayAddress,
  streetsCompatible,
} from '../src/records/pickup-estimator.service';

const SHOP_ORIGIN = 'Rua Loja, 1 - Centro, Porto Alegre';

describe('PickupEstimatorService', () => {
  const originalFetch = global.fetch;

  afterEach(() => {
    global.fetch = originalFetch;
    jest.restoreAllMocks();
    jest.useRealTimers();
  });

  function mockFetchSequence(responses: Array<{ ok: boolean; json?: unknown }>) {
    const fn = jest.fn();
    responses.forEach((response) => {
      fn.mockResolvedValueOnce({
        ok: response.ok,
        json: async () => response.json,
      });
    });
    global.fetch = fn as typeof fetch;
    return fn;
  }

  function nominatimHit(overrides: {
    lat: string;
    lon: string;
    road?: string;
    city?: string;
    display_name?: string;
  }) {
    return [{
      lat: overrides.lat,
      lon: overrides.lon,
      display_name: overrides.display_name ?? `${overrides.road ?? 'Rua'}, ${overrides.city ?? 'Cidade'}`,
      address: {
        road: overrides.road,
        city: overrides.city,
      },
    }];
  }

  it('returns route estimate from OSRM when geocoding and routing succeed', async () => {
    const fetchMock = mockFetchSequence([
      { ok: true, json: [{ lat: '-30.0', lon: '-51.2' }] },
      { ok: true, json: [{ lat: '-30.1', lon: '-51.3' }] },
      { ok: true, json: { code: 'Ok', routes: [{ distance: 12345, duration: 1500 }] } },
    ]);
    const service = new PickupEstimatorService();

    const result = await service.estimate('Rua do Tutor, 100', SHOP_ORIGIN);

    expect(result).toEqual({
      estimatedDistanceKm: 12.3,
      estimatedDurationMin: 25,
      estimatedRoundTripDistanceKm: 24.6,
      estimatedRoundTripDurationMin: 50,
      estimatedOriginAddress: SHOP_ORIGIN,
      estimatedProvider: 'osrm-nominatim',
    });
    expect(fetchMock).toHaveBeenCalledTimes(3);
    expect(String(fetchMock.mock.calls[2][0])).toContain('router.project-osrm.org/route/v1/driving/');
  });

  it('returns unavailable when shop origin address is missing', async () => {
    const service = new PickupEstimatorService();
    await expect(service.estimate('Rua do Tutor, 100', null)).resolves.toEqual({
      estimatedDistanceKm: null,
      estimatedDurationMin: null,
      estimatedRoundTripDistanceKm: null,
      estimatedRoundTripDurationMin: null,
      estimatedOriginAddress: null,
      estimatedProvider: 'unavailable',
    });
  });

  it('returns unavailable when provider/geocoding fails without throwing', async () => {
    global.fetch = jest.fn().mockRejectedValue(new Error('timeout')) as typeof fetch;
    const service = new PickupEstimatorService();

    await expect(service.estimate('Rua sem rota', SHOP_ORIGIN)).resolves.toEqual({
      estimatedDistanceKm: null,
      estimatedDurationMin: null,
      estimatedRoundTripDistanceKm: null,
      estimatedRoundTripDurationMin: null,
      estimatedOriginAddress: SHOP_ORIGIN,
      estimatedProvider: 'unavailable',
    });
  });

  it('uses provided origin and destination coords without extra Nominatim calls', async () => {
    const fetchMock = mockFetchSequence([
      { ok: true, json: { code: 'Ok', routes: [{ distance: 10000, duration: 1200 }] } },
    ]);
    const service = new PickupEstimatorService();

    const first = await service.estimate('Rua do Tutor, 100', SHOP_ORIGIN, {
      originCoords: { latitude: -30, longitude: -51.2 },
      destinationCoords: { latitude: -30.1, longitude: -51.3 },
    });
    const second = await service.estimate('  Rua   do Tutor, 100  ', SHOP_ORIGIN, {
      originCoords: { latitude: -30, longitude: -51.2 },
      destinationCoords: { latitude: -30.1, longitude: -51.3 },
    });

    expect(second).toEqual(first);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('Alvorada: rejects with-neighborhood miss then accepts fallback without neighborhood', async () => {
    const address = 'Rua das Acácias, 50 - Bela Vista, Alvorada';
    const fetchMock = mockFetchSequence([
      { ok: true, json: [] },
      {
        ok: true,
        json: nominatimHit({
          lat: '-29.99',
          lon: '-51.08',
          road: 'Rua das Acácias',
          city: 'Alvorada',
        }),
      },
      { ok: true, json: [{ lat: '-30.0', lon: '-51.2' }] },
      { ok: true, json: { code: 'Ok', routes: [{ distance: 8000, duration: 900 }] } },
    ]);
    const service = new PickupEstimatorService();

    const result = await service.estimate(address, SHOP_ORIGIN);
    expect(result.estimatedProvider).toBe('osrm-nominatim');
    const firstQuery = decodeURIComponent(new URL(String(fetchMock.mock.calls[0][0])).searchParams.get('q') ?? '');
    const secondQuery = decodeURIComponent(new URL(String(fetchMock.mock.calls[1][0])).searchParams.get('q') ?? '');
    expect(firstQuery).toContain('Bela Vista');
    expect(secondQuery).not.toContain('Bela Vista');
    expect(secondQuery).toContain('Alvorada');
  });

  it('Águias/Alvorada (CEP compose): with-neighborhood empty, without-neighborhood hit', async () => {
    // Production ViaCEP 94858-570 → composed display address.
    const address = 'Rua Águias, 40 - Jardim Algarve, Alvorada';
    const fetchMock = mockFetchSequence([
      { ok: true, json: [] }, // with neighborhood (Jardim Algarve) — live Nominatim often empty
      {
        ok: true,
        json: nominatimHit({
          lat: '-30.0356',
          lon: '-51.0771',
          road: 'Rua Águias',
          city: 'Alvorada',
          display_name: 'Rua Águias, Porto Verde / Algarve, Alvorada, RS, Brasil',
        }),
      },
      { ok: true, json: [{ lat: '-30.0', lon: '-51.2' }] },
      { ok: true, json: { code: 'Ok', routes: [{ distance: 9500, duration: 1100 }] } },
    ]);
    const service = new PickupEstimatorService();

    const result = await service.estimate(address, SHOP_ORIGIN);
    expect(result.estimatedProvider).toBe('osrm-nominatim');
    expect(result.estimatedDistanceKm).toBe(9.5);

    const withNbhd = decodeURIComponent(new URL(String(fetchMock.mock.calls[0][0])).searchParams.get('q') ?? '');
    const withoutNbhd = decodeURIComponent(new URL(String(fetchMock.mock.calls[1][0])).searchParams.get('q') ?? '');
    expect(withNbhd).toContain('Jardim Algarve');
    expect(withNbhd).toContain('Alvorada');
    expect(withoutNbhd).toBe('Rua Águias, 40, Alvorada, RS, Brasil');
    expect(withoutNbhd).not.toContain('Jardim Algarve');
  });

  it('Águias legacy without city: does not invent a city in the Nominatim query', async () => {
    const legacy = 'rua Aguias, 40- Jardim Algarve';
    expect(parseDisplayAddress(legacy)).toEqual({ kind: 'legacy', query: legacy });

    const fetchMock = mockFetchSequence([{ ok: true, json: [] }]);
    const service = new PickupEstimatorService();
    const coords = await service.geocodeAddress(legacy);
    expect(coords).toBeNull();

    const query = decodeURIComponent(new URL(String(fetchMock.mock.calls[0][0])).searchParams.get('q') ?? '');
    expect(query).toBe('rua Aguias, 40- Jardim Algarve, RS, Brasil');
    expect(query.toLowerCase()).not.toContain('alvorada');
    // Only the single legacy strategy — no silent city append / no neighborhood strip inventing city.
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('keeps neighborhood in query when precise with-neighborhood match succeeds', async () => {
    const address = 'Rua das Flores, 10 - Centro, Porto Alegre';
    const fetchMock = mockFetchSequence([
      {
        ok: true,
        json: nominatimHit({
          lat: '-30.03',
          lon: '-51.2',
          road: 'Rua das Flores',
          city: 'Porto Alegre',
        }),
      },
      { ok: true, json: [{ lat: '-30.0', lon: '-51.2' }] },
      { ok: true, json: { code: 'Ok', routes: [{ distance: 5000, duration: 600 }] } },
    ]);
    const service = new PickupEstimatorService();

    await service.estimate(address, SHOP_ORIGIN);
    const firstUrl = String(fetchMock.mock.calls[0][0]);
    expect(firstUrl).toContain('nominatim.openstreetmap.org');
    const geocodeQuery = decodeURIComponent(new URL(firstUrl).searchParams.get('q') ?? '');
    expect(geocodeQuery).toContain('Centro');
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });

  it('rejects clearly wrong street (Independência vs Maringá)', async () => {
    const address = 'Rua Maringá, 100 - Centro, Porto Alegre';
    mockFetchSequence([
      {
        ok: true,
        json: nominatimHit({
          lat: '-30.03',
          lon: '-51.2',
          road: 'Rua Independência',
          city: 'Porto Alegre',
        }),
      },
      { ok: true, json: [] },
      { ok: true, json: [] },
      { ok: true, json: [{ lat: '-30.0', lon: '-51.2' }] },
    ]);
    const service = new PickupEstimatorService();

    const coords = await service.geocodeAddress(address);
    expect(coords).toBeNull();
  });

  it('geocodeAddress uses the same destination resolution as estimate', async () => {
    const address = 'Rua das Flores, 10 - Centro, Porto Alegre';
    const fetchMock = mockFetchSequence([
      {
        ok: true,
        json: nominatimHit({
          lat: '-30.03',
          lon: '-51.21',
          road: 'Rua das Flores',
          city: 'Porto Alegre',
        }),
      },
    ]);
    const service = new PickupEstimatorService();

    const coords = await service.geocodeAddress(address);
    expect(coords).toEqual({ latitude: -30.03, longitude: -51.21 });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('does not cache unavailable result so transient failures can be retried', async () => {
    const fetchMock = jest.fn()
      .mockRejectedValueOnce(new Error('rate limit'))
      .mockResolvedValueOnce({ ok: true, json: async () => [{ lat: '-30.0', lon: '-51.2' }] })
      .mockResolvedValueOnce({ ok: true, json: async () => [{ lat: '-30.1', lon: '-51.3' }] })
      .mockResolvedValueOnce({ ok: true, json: async () => ({ code: 'Ok', routes: [{ distance: 5000, duration: 600 }] }) });
    global.fetch = fetchMock as typeof fetch;
    const service = new PickupEstimatorService();

    const first = await service.estimate('Rua Retry, 1', SHOP_ORIGIN);
    const second = await service.estimate('Rua Retry, 1', SHOP_ORIGIN);

    expect(first.estimatedProvider).toBe('unavailable');
    expect(second.estimatedProvider).toBe('osrm-nominatim');
    expect(second.estimatedDistanceKm).toBe(5);
    expect(fetchMock).toHaveBeenCalledTimes(4);
  });

  it('enforces nominatim throttle of at most one request per second', async () => {
    jest.useFakeTimers();
    let now = 1_000_000;
    const sleepCalls: number[] = [];
    const fetchMock = jest.fn().mockResolvedValue({ ok: true, json: async () => [] });
    global.fetch = fetchMock as typeof fetch;
    const service = new PickupEstimatorService({
      now: () => now,
      sleep: async (ms) => {
        sleepCalls.push(ms);
        now += ms;
      },
    });

    const p1 = service.geocodeAddress('Rua A, 1');
    const p2 = service.geocodeAddress('Rua B, 2');

    await jest.runAllTimersAsync();
    await Promise.all([p1, p2]);

    expect(sleepCalls.some((ms) => ms >= 900)).toBe(true);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('stops geocoding when deadline expires', async () => {
    let now = 0;
    const fetchMock = jest.fn();
    global.fetch = fetchMock as typeof fetch;
    const service = new PickupEstimatorService({ now: () => now });

    const result = await service.geocodeAddress('Rua das Flores, 10 - Centro, Porto Alegre', { deadline: 0 });
    expect(result).toBeNull();
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe('parseDisplayAddress', () => {
  it('parses structured reception display addresses', () => {
    expect(parseDisplayAddress('Rua das Flores, 10 - Centro, Porto Alegre')).toEqual({
      kind: 'structured',
      street: 'Rua das Flores',
      number: '10',
      neighborhood: 'Centro',
      city: 'Porto Alegre',
    });
  });

  it('treats non-matching strings as legacy free-text', () => {
    expect(parseDisplayAddress('Endereço livre sem padrão')).toEqual({
      kind: 'legacy',
      query: 'Endereço livre sem padrão',
    });
  });

  it('treats Águias production blob (no city, irregular hyphen) as legacy', () => {
    expect(parseDisplayAddress('rua Aguias, 40- Jardim Algarve')).toEqual({
      kind: 'legacy',
      query: 'rua Aguias, 40- Jardim Algarve',
    });
  });

  it('parses ViaCEP-composed Águias/Alvorada address as structured', () => {
    expect(parseDisplayAddress('Rua Águias, 40 - Jardim Algarve, Alvorada')).toEqual({
      kind: 'structured',
      street: 'Rua Águias',
      number: '40',
      neighborhood: 'Jardim Algarve',
      city: 'Alvorada',
    });
  });
});

describe('geocode validation helpers', () => {
  it('matches cities fuzzily', () => {
    expect(citiesMatch('Porto Alegre', 'Porto Alegre')).toBe(true);
    expect(citiesMatch('Alvorada', 'Alvorada do Sul')).toBe(true);
    expect(citiesMatch('Porto Alegre', 'Canoas')).toBe(false);
  });

  it('rejects incompatible streets', () => {
    expect(streetsCompatible('Rua Maringá', '100', 'Rua Independência', '')).toBe(false);
    expect(streetsCompatible('Rua das Flores', '10', 'Rua das Flores', '')).toBe(true);
    expect(streetsCompatible('Avenida Brasil', '200', 'Av Brasil', '')).toBe(true);
  });
});