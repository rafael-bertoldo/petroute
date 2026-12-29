import { PickupEstimatorService, STORE_ADDRESS } from '../src/records/pickup-estimator.service';

describe('PickupEstimatorService', () => {
  const originalFetch = global.fetch;

  afterEach(() => {
    global.fetch = originalFetch;
    jest.restoreAllMocks();
  });

  function mockFetchSequence(responses: Array<{ ok: boolean; json?: any }>) {
    const fn = jest.fn();
    responses.forEach((response) => {
      fn.mockResolvedValueOnce({
        ok: response.ok,
        json: async () => response.json,
      });
    });
    global.fetch = fn as any;
    return fn;
  }

  it('returns route estimate from OSRM when geocoding and routing succeed', async () => {
    const fetchMock = mockFetchSequence([
      { ok: true, json: [{ lat: '-30.0', lon: '-51.2' }] }, // origin
      { ok: true, json: [{ lat: '-30.1', lon: '-51.3' }] }, // destination
      { ok: true, json: { code: 'Ok', routes: [{ distance: 12345, duration: 1500 }] } },
    ]);
    const service = new PickupEstimatorService();

    const result = await service.estimate('Rua do Tutor, 100');

    expect(result).toEqual({
      estimatedDistanceKm: 12.3,
      estimatedDurationMin: 25,
      estimatedRoundTripDistanceKm: 24.6,
      estimatedRoundTripDurationMin: 50,
      estimatedOriginAddress: STORE_ADDRESS,
      estimatedProvider: 'osrm-nominatim',
    });
    expect(fetchMock).toHaveBeenCalledTimes(3);
    expect(String(fetchMock.mock.calls[2][0])).toContain('router.project-osrm.org/route/v1/driving/');
  });

  it('returns unavailable (null estimate) when provider/geocoding fails without throwing', async () => {
    global.fetch = jest.fn().mockRejectedValue(new Error('timeout')) as any;
    const service = new PickupEstimatorService();

    await expect(service.estimate('Rua sem rota')).resolves.toEqual({
      estimatedDistanceKm: null,
      estimatedDurationMin: null,
      estimatedRoundTripDistanceKm: null,
      estimatedRoundTripDurationMin: null,
      estimatedOriginAddress: STORE_ADDRESS,
      estimatedProvider: 'unavailable',
    });
  });

  it('returns unavailable when no geocoding result is found', async () => {
    mockFetchSequence([
      { ok: true, json: [{ lat: '-30.0', lon: '-51.2' }] }, // origin
      { ok: true, json: [] }, // destination not found
    ]);
    const service = new PickupEstimatorService();

    const result = await service.estimate('Endereco incompleto');

    expect(result.estimatedProvider).toBe('unavailable');
    expect(result.estimatedDistanceKm).toBeNull();
    expect(result.estimatedDurationMin).toBeNull();
  });

  it('uses in-memory cache for same normalized address', async () => {
    const fetchMock = mockFetchSequence([
      { ok: true, json: [{ lat: '-30.0', lon: '-51.2' }] },
      { ok: true, json: [{ lat: '-30.1', lon: '-51.3' }] },
      { ok: true, json: { code: 'Ok', routes: [{ distance: 10000, duration: 1200 }] } },
    ]);
    const service = new PickupEstimatorService();

    const first = await service.estimate('  Rua   do Tutor, 100  ');
    const second = await service.estimate('Rua do tutor, 100');

    expect(second).toEqual(first);
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });

  it('strips apartment complements from the Nominatim query but still estimates the route', async () => {
    const address = 'Rua das Flores, 123, apto 45 - Centro, Porto Alegre - RS, 90000-000';
    const fetchMock = mockFetchSequence([
      { ok: true, json: [{ lat: '-30.0', lon: '-51.2' }] },
      { ok: true, json: [{ lat: '-30.1', lon: '-51.3' }] },
      { ok: true, json: { code: 'Ok', routes: [{ distance: 8000, duration: 900 }] } },
    ]);
    const service = new PickupEstimatorService();

    const result = await service.estimate(address);

    expect(result.estimatedProvider).toBe('osrm-nominatim');
    expect(result.estimatedDistanceKm).toBe(8);
    const nominatimUrl = String(fetchMock.mock.calls[1][0]);
    expect(nominatimUrl).toContain('nominatim.openstreetmap.org');
    const geocodeQuery = new URL(nominatimUrl).searchParams.get('q') ?? '';
    expect(geocodeQuery.toLowerCase()).not.toContain('apto');
    expect(geocodeQuery).toContain('Rua das Flores, 123');
    expect(geocodeQuery).toContain('Centro');
    expect(geocodeQuery).toContain('Porto Alegre');
  });

  it('stripComplementsForGeocode keeps neighborhood when complement shares a comma segment', () => {
    const service = new PickupEstimatorService();
    const input = 'Rua das Flores, 123, apto 45 - Centro, Porto Alegre - RS, 90000-000';
    expect(service.stripComplementsForGeocode(input)).toBe(
      'Rua das Flores, 123, Centro, Porto Alegre - RS, 90000-000',
    );
  });

  it('stripComplementsForGeocode drops standalone complement segments', () => {
    const service = new PickupEstimatorService();
    expect(service.stripComplementsForGeocode('Av. Brasil, 100, apto 12, Centro, Cidade - RS')).toBe(
      'Av. Brasil, 100, Centro, Cidade - RS',
    );
  });

  it('does not cache unavailable result so transient failures can be retried', async () => {
    const fetchMock = jest.fn()
      .mockRejectedValueOnce(new Error('rate limit'))
      .mockResolvedValueOnce({ ok: true, json: async () => [{ lat: '-30.0', lon: '-51.2' }] })
      .mockResolvedValueOnce({ ok: true, json: async () => [{ lat: '-30.1', lon: '-51.3' }] })
      .mockResolvedValueOnce({ ok: true, json: async () => ({ code: 'Ok', routes: [{ distance: 5000, duration: 600 }] }) });
    global.fetch = fetchMock as any;
    const service = new PickupEstimatorService();

    const first = await service.estimate('Rua Retry, 1');
    const second = await service.estimate('Rua Retry, 1');

    expect(first.estimatedProvider).toBe('unavailable');
    expect(second.estimatedProvider).toBe('osrm-nominatim');
    expect(second.estimatedDistanceKm).toBe(5);
    expect(fetchMock).toHaveBeenCalledTimes(4);
  });
});
