import {
  PickupEstimatorService,
  citiesMatch,
  expandPortugueseNumberWords,
  parseDisplayAddress,
  streetsCompatible,
} from '../src/records/pickup-estimator.service';
import {
  NOMINATIM_AGUIAS_ALVORADA,
  NOMINATIM_ASSIS_BRASIL_POA,
  NOMINATIM_HIT_WITHOUT_ADDRESS,
  NOMINATIM_INDEPENDENCIA_WRONG,
  NOMINATIM_VINTE_QUATRO_POA,
} from './fixtures/nominatim-live-samples';

const SHOP_ORIGIN = 'Rua Loja, 1 - Centro, Porto Alegre';
const SHOP_ORIGIN_COORDS = { latitude: -30.0, longitude: -51.2 };

describe('PickupEstimatorService', () => {
  const originalFetch = global.fetch;

  afterEach(() => {
    global.fetch = originalFetch;
    jest.restoreAllMocks();
    jest.useRealTimers();
  });

  function mockFetchSequence(responses: Array<{ ok: boolean; status?: number; json?: unknown }>) {
    const fn = jest.fn();
    responses.forEach((response) => {
      fn.mockResolvedValueOnce({
        ok: response.ok,
        status: response.status ?? (response.ok ? 200 : 500),
        json: async () => response.json,
      });
    });
    global.fetch = fn as typeof fetch;
    return fn;
  }

  function expectAddressDetails(fetchMock: jest.Mock, callIndex = 0) {
    const url = new URL(String(fetchMock.mock.calls[callIndex][0]));
    expect(url.searchParams.get('addressdetails')).toBe('1');
    expect(url.searchParams.get('format')).toBe('jsonv2');
    expect(url.searchParams.get('countrycodes')).toBe('br');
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
      { ok: true, json: [{ lat: '-30.1', lon: '-51.3' }] },
      { ok: true, json: { code: 'Ok', routes: [{ distance: 12345, duration: 1500 }] } },
    ]);
    const service = new PickupEstimatorService();

    const result = await service.estimate('Rua do Tutor, 100', SHOP_ORIGIN, {
      originCoords: SHOP_ORIGIN_COORDS,
    });

    expect(result).toEqual({
      estimatedDistanceKm: 12.3,
      estimatedDurationMin: 25,
      estimatedRoundTripDistanceKm: 24.6,
      estimatedRoundTripDurationMin: 50,
      estimatedOriginAddress: SHOP_ORIGIN,
      estimatedProvider: 'osrm-nominatim',
    });
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(String(fetchMock.mock.calls[1][0])).toContain('router.project-osrm.org/route/v1/driving/');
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
      { ok: true, json: { code: 'Ok', routes: [{ distance: 8000, duration: 900 }] } },
    ]);
    const service = new PickupEstimatorService();

    const result = await service.estimate(address, SHOP_ORIGIN, { originCoords: SHOP_ORIGIN_COORDS });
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
      { ok: true, json: [NOMINATIM_AGUIAS_ALVORADA] },
      { ok: true, json: { code: 'Ok', routes: [{ distance: 9100, duration: 1100 }] } },
    ]);
    const service = new PickupEstimatorService();

    const result = await service.estimate(address, SHOP_ORIGIN, { originCoords: SHOP_ORIGIN_COORDS });
    expect(result.estimatedProvider).toBe('osrm-nominatim');
    expect(result.estimatedDistanceKm).toBe(9.1);
    expectAddressDetails(fetchMock, 0);
    expectAddressDetails(fetchMock, 1);

    const withNbhd = decodeURIComponent(new URL(String(fetchMock.mock.calls[0][0])).searchParams.get('q') ?? '');
    const withoutNbhd = decodeURIComponent(new URL(String(fetchMock.mock.calls[1][0])).searchParams.get('q') ?? '');
    expect(withNbhd).toContain('Jardim Algarve');
    expect(withNbhd).toContain('Alvorada');
    expect(withoutNbhd).toBe('Rua Águias, 40, Alvorada, RS, Brasil');
    expect(withoutNbhd).not.toContain('Jardim Algarve');
  });

  it('rejects structured hits that lack address details (addressdetails missing)', async () => {
    const address = 'Rua Águias, 40 - Jardim Algarve, Alvorada';
    mockFetchSequence([
      { ok: true, json: [NOMINATIM_HIT_WITHOUT_ADDRESS] },
      { ok: true, json: [NOMINATIM_HIT_WITHOUT_ADDRESS] },
      { ok: true, json: [NOMINATIM_HIT_WITHOUT_ADDRESS] },
    ]);
    const service = new PickupEstimatorService();
    await expect(service.geocodeAddress(address)).resolves.toBeNull();
  });

  it('accepts Vinte e Quatro de Outubro when OSM names the road 24 de Outubro', async () => {
    const address = 'Rua Vinte e Quatro de Outubro, 500 - Auxiliadora, Porto Alegre';
    const fetchMock = mockFetchSequence([
      { ok: true, json: [] },
      { ok: true, json: [NOMINATIM_VINTE_QUATRO_POA] },
    ]);
    const service = new PickupEstimatorService();
    await expect(service.geocodeAddress(address)).resolves.toEqual({
      latitude: -30.0251282,
      longitude: -51.2014566,
    });
    expectAddressDetails(fetchMock, 1);
  });

  it('geocodes structured shop origin via neighborhood fallback (not naive single query)', async () => {
    const shop = 'Avenida Dona Adda Mascarenhas de Moraes, 787 - Passo das Pedras, Porto Alegre';
    const dest = 'Rua Águias, 40 - Jardim Algarve, Alvorada';
    const fetchMock = mockFetchSequence([
      // destination with-neighborhood empty
      { ok: true, json: [] },
      // destination without-neighborhood
      { ok: true, json: [NOMINATIM_AGUIAS_ALVORADA] },
      // origin with-neighborhood empty (naive full string would also be empty live)
      { ok: true, json: [] },
      // origin without-neighborhood
      {
        ok: true,
        json: [{
          lat: '-30.0244243',
          lon: '-51.1369228',
          display_name: 'Avenida Dona Adda Mascarenhas de Moraes, Porto Alegre',
          address: {
            road: 'Avenida Dona Adda Mascarenhas de Moraes',
            city: 'Porto Alegre',
          },
        }],
      },
      { ok: true, json: { code: 'Ok', routes: [{ distance: 10300, duration: 960 }] } },
    ]);
    const service = new PickupEstimatorService();
    const result = await service.estimate(dest, shop);
    expect(result.estimatedProvider).toBe('osrm-nominatim');
    expect(result.estimatedDistanceKm).toBe(10.3);
    expectAddressDetails(fetchMock, 0);
    expectAddressDetails(fetchMock, 2);
  });

  it('Assis Brasil shop-style string uses legacy path and accepts a live-shaped hit', async () => {
    const legacy = 'Av. Assis Brasil, 3000, Porto Alegre - RS, 91110-000';
    expect(parseDisplayAddress(legacy).kind).toBe('legacy');
    const fetchMock = mockFetchSequence([{ ok: true, json: [NOMINATIM_ASSIS_BRASIL_POA] }]);
    const service = new PickupEstimatorService();
    await expect(service.geocodeAddress(legacy)).resolves.toEqual({
      latitude: -30.002205,
      longitude: -51.1343675,
    });
    const query = decodeURIComponent(new URL(String(fetchMock.mock.calls[0][0])).searchParams.get('q') ?? '');
    expect(query).toBe(`${legacy}, RS, Brasil`);
    expectAddressDetails(fetchMock, 0);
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

  it('Águias legacy with saved CEP builds street/number/city queries (not raw 40- Jardim)', async () => {
    const legacy = 'rua Aguias, 40- Jardim Algarve';
    const fetchMock = jest.fn().mockImplementation(async (url: string) => {
      const u = new URL(String(url));
      const q = decodeURIComponent(u.searchParams.get('q') ?? '');
      const street = u.searchParams.get('street') ?? '';
      // Restrictive mock: only accept well-formed Águias queries (real Nominatim shape).
      const okQuery =
        /^rua Aguias, 40 - Jardim Algarve, Alvorada, RS, Brasil$/i.test(q)
        || /^rua Aguias, 40, Alvorada, RS, Brasil$/i.test(q)
        || /^rua Aguias, 40$/i.test(street);
      if (!okQuery) {
        return { ok: true, status: 200, json: async () => [] };
      }
      return {
        ok: true,
        status: 200,
        json: async () => nominatimHit({
          lat: '-30.0356312',
          lon: '-51.077073',
          road: 'Rua Águias',
          city: 'Alvorada',
        }),
      };
    });
    global.fetch = fetchMock as typeof fetch;
    const lookupCep = jest.fn().mockResolvedValue({
      city: 'Alvorada',
      state: 'RS',
      postalcode: '94858570',
    });
    const service = new PickupEstimatorService({ lookupCep });
    const coords = await service.geocodeAddress(legacy, { cep: '94858570' });
    expect(coords).toEqual({ latitude: -30.0356312, longitude: -51.077073 });
    expect(lookupCep).toHaveBeenCalledWith('94858570');
    const firstQ = decodeURIComponent(new URL(String(fetchMock.mock.calls[0][0])).searchParams.get('q') ?? '');
    expect(firstQ).toBe('rua Aguias, 40 - Jardim Algarve, Alvorada, RS, Brasil');
    expect(firstQ).not.toContain('40- Jardim');
  });

  it('ignores CEP hint when it contradicts a structured typed city', async () => {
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
    const lookupCep = jest.fn().mockResolvedValue({
      city: 'Alvorada',
      state: 'RS',
      postalcode: '94858570',
    });
    const service = new PickupEstimatorService({ lookupCep });
    const coords = await service.geocodeAddress(address, { cep: '94858570' });
    expect(coords).toEqual({ latitude: -30.03, longitude: -51.21 });
    const query = decodeURIComponent(new URL(String(fetchMock.mock.calls[0][0])).searchParams.get('q') ?? '');
    expect(query).toContain('Porto Alegre');
    expect(query).not.toContain('Alvorada');
  });

  it('does not treat apto complement as neighborhood when CEP supplies city', async () => {
    const legacy = 'Rua X, 50 - apto 302';
    const fetchMock = mockFetchSequence([
      {
        ok: true,
        json: nominatimHit({
          lat: '-30.01',
          lon: '-51.2',
          road: 'Rua X',
          city: 'Porto Alegre',
        }),
      },
    ]);
    const lookupCep = jest.fn().mockResolvedValue({
      city: 'Porto Alegre',
      state: 'RS',
      postalcode: '90010000',
    });
    const service = new PickupEstimatorService({ lookupCep });
    await service.geocodeAddress(legacy, { cep: '90010000' });
    const query = decodeURIComponent(new URL(String(fetchMock.mock.calls[0][0])).searchParams.get('q') ?? '');
    expect(query).toBe('Rua X, 50, Porto Alegre, RS, Brasil');
    expect(query.toLowerCase()).not.toContain('apto');
  });

  it('throws GeocodeUnavailableError on Nominatim HTTP 503', async () => {
    const { GeocodeUnavailableError } = await import('../src/records/geocode-errors');
    mockFetchSequence([{ ok: false, status: 503, json: [] }]);
    const service = new PickupEstimatorService();
    await expect(service.geocodeAddress('Rua X, 1 - Centro, Porto Alegre')).rejects.toBeInstanceOf(
      GeocodeUnavailableError,
    );
  });

  it('skips destination re-geocode when destinationGeocodeResolved is set', async () => {
    const fetchMock = jest.fn();
    global.fetch = fetchMock as typeof fetch;
    const service = new PickupEstimatorService();
    const result = await service.estimate('Rua Miss, 1 - Centro, Porto Alegre', SHOP_ORIGIN, {
      originCoords: SHOP_ORIGIN_COORDS,
      destinationGeocodeResolved: true,
    });
    expect(result.estimatedProvider).toBe('unavailable');
    expect(fetchMock).not.toHaveBeenCalled();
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
      { ok: true, json: { code: 'Ok', routes: [{ distance: 5000, duration: 600 }] } },
    ]);
    const service = new PickupEstimatorService();

    await service.estimate(address, SHOP_ORIGIN, { originCoords: SHOP_ORIGIN_COORDS });
    const firstUrl = String(fetchMock.mock.calls[0][0]);
    expect(firstUrl).toContain('nominatim.openstreetmap.org');
    const geocodeQuery = decodeURIComponent(new URL(firstUrl).searchParams.get('q') ?? '');
    expect(geocodeQuery).toContain('Centro');
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('rejects clearly wrong street (Independência vs Maringá)', async () => {
    const address = 'Rua Maringá, 100 - Centro, Porto Alegre';
    const fetchMock = mockFetchSequence([
      { ok: true, json: [NOMINATIM_INDEPENDENCIA_WRONG] },
      { ok: true, json: [NOMINATIM_INDEPENDENCIA_WRONG] },
      { ok: true, json: [NOMINATIM_INDEPENDENCIA_WRONG] },
    ]);
    const service = new PickupEstimatorService();

    const coords = await service.geocodeAddress(address);
    expect(coords).toBeNull();
    expectAddressDetails(fetchMock, 0);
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
      .mockResolvedValueOnce({ ok: true, json: async () => [{ lat: '-30.1', lon: '-51.3' }] })
      .mockResolvedValueOnce({ ok: true, json: async () => ({ code: 'Ok', routes: [{ distance: 5000, duration: 600 }] }) });
    global.fetch = fetchMock as typeof fetch;
    const service = new PickupEstimatorService();

    const first = await service.estimate('Rua Retry, 1', SHOP_ORIGIN, { originCoords: SHOP_ORIGIN_COORDS });
    const second = await service.estimate('Rua Retry, 1', SHOP_ORIGIN, { originCoords: SHOP_ORIGIN_COORDS });

    expect(first.estimatedProvider).toBe('unavailable');
    expect(second.estimatedProvider).toBe('osrm-nominatim');
    expect(second.estimatedDistanceKm).toBe(5);
    expect(fetchMock).toHaveBeenCalledTimes(3);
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
    const { GeocodeUnavailableError } = await import('../src/records/geocode-errors');
    let now = 0;
    const fetchMock = jest.fn();
    global.fetch = fetchMock as typeof fetch;
    const service = new PickupEstimatorService({ now: () => now });

    await expect(
      service.geocodeAddress('Rua das Flores, 10 - Centro, Porto Alegre', { deadline: 0 }),
    ).rejects.toBeInstanceOf(GeocodeUnavailableError);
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

  it('accepts s/n house numbers as structured', () => {
    expect(parseDisplayAddress('Rua X, s/n - Centro, Porto Alegre')).toEqual({
      kind: 'structured',
      street: 'Rua X',
      number: 's/n',
      neighborhood: 'Centro',
      city: 'Porto Alegre',
    });
  });

  it('keeps Assis Brasil UF/CEP shop shape on the legacy path', () => {
    expect(parseDisplayAddress('Av. Assis Brasil, 3000, Porto Alegre - RS, 91110-000')).toEqual({
      kind: 'legacy',
      query: 'Av. Assis Brasil, 3000, Porto Alegre - RS, 91110-000',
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

  it('equates written-out street numbers with digits', () => {
    expect(expandPortugueseNumberWords('Rua Vinte e Quatro de Outubro')).toContain('24');
    expect(
      streetsCompatible(
        'Rua Vinte e Quatro de Outubro',
        '500',
        'Rua 24 de Outubro',
        NOMINATIM_VINTE_QUATRO_POA.display_name,
      ),
    ).toBe(true);
    expect(
      streetsCompatible('Rua Maringá', '300', 'Rua Independência', NOMINATIM_INDEPENDENCIA_WRONG.display_name),
    ).toBe(false);
  });
});