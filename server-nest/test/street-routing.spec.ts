import { Logger } from '@nestjs/common';
import { optimizeRequestBudget } from '../src/routes/eulerian-walk';
import { RoutePlanService } from '../src/routes/route-plan.service';
import { RoutesService } from '../src/routes/routes.service';
import { RATE_LIMIT_REQUESTS, RATE_LIMIT_WINDOW_MS, StreetRoutingService } from '../src/routes/street-routing.service';
import { TomTomRouteError, TomTomRouteSource } from '../src/routes/tomtom-route-source';
import { TomTomUsageService } from '../src/routes/tomtom-usage.service';
import { ShopService } from '../src/shop/shop.service';
import { createRouteDb, fakeRecord, fakeShop, NOW } from './helpers/route-db';

const KEY = 'tt-secret-key';
const ENV = ['TOMTOM_API_KEY', 'TOMTOM_MONTHLY_REQUEST_CAP', 'TOMTOM_DAILY_REQUEST_CAP'] as const;
const originalEnv = Object.fromEntries(ENV.map((name) => [name, process.env[name]]));

const depot = { latitude: -30, longitude: -51.2 };
const points = [
  { latitude: -29.9, longitude: -51.2 },
  { latitude: -29.8, longitude: -51.2 },
  { latitude: -29.7, longitude: -51.2 },
];
const DEPOT = '-30,-51.2';
const FIRST = '-29.9,-51.2';
const SECOND = '-29.8,-51.2';
const THIRD = '-29.7,-51.2';
const STREET_TOUR = [DEPOT, THIRD, FIRST, SECOND, DEPOT];
const STRAIGHT_TOUR = [DEPOT, FIRST, SECOND, THIRD, DEPOT];

const summary = (lengthInMeters: number, travelTimeInSeconds: number) => ({
  summary: { lengthInMeters, travelTimeInSeconds },
});
const metricsBody = (legCount: number) => ({
  routes: [{ ...summary(18_449, 2_520), legs: Array.from({ length: legCount }, (_, i) => summary(1000 * (i + 1), 60 * (i + 1))) }],
});
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });

const locationsOf = (url: string) => decodeURIComponent(new URL(url).pathname).split('/')[4].split(':');

function streetMeters(from: string, to: string): number {
  const cheap: Record<string, number> = {
    [`${DEPOT}->${THIRD}`]: 1000,
    [`${THIRD}->${FIRST}`]: 1000,
    [`${FIRST}->${SECOND}`]: 1000,
    [`${SECOND}->${DEPOT}`]: 1000,
  };
  return cheap[`${from}->${to}`] ?? 80_000;
}

function legsOf(locations: string[]) {
  const legs = locations.slice(1).map((to, i) => {
    const meters = streetMeters(locations[i], to);
    return summary(meters, 60);
  });
  const lengthInMeters = legs.reduce((sum, leg) => sum + leg.summary.lengthInMeters, 0);
  return { routes: [{ summary: { lengthInMeters, travelTimeInSeconds: 60 * legs.length }, legs }] };
}

function tourBody(locations: string[], lengthInMeters: number, travelTimeInSeconds: number) {
  const count = locations.length - 1;
  const per = Math.floor(lengthInMeters / count);
  const legs = Array.from({ length: count }, (_, i) =>
    summary(i === count - 1 ? lengthInMeters - per * (count - 1) : per, Math.floor(travelTimeInSeconds / count)),
  );
  return { routes: [{ summary: { lengthInMeters, travelTimeInSeconds }, legs }] };
}

function tomtomResponse(url: string, finals?: (locations: string[]) => { km: number; sec: number } | undefined) {
  const locations = locationsOf(url);
  if (locations.length > 5) return json(legsOf(locations));
  const override = finals?.(locations);
  if (override) return json(tourBody(locations, override.km, override.sec));
  const meters = locations.slice(1).reduce((sum, to, i) => sum + streetMeters(locations[i], to), 0);
  return json(tourBody(locations, meters, 60 * (locations.length - 1)));
}

const answering = (make: (url: string) => Response) => jest.fn(async (url: string) => make(url));

const requestOf = (fetchMock: jest.Mock, call = 0) => {
  const [url, init] = fetchMock.mock.calls[call] as [string, RequestInit];
  const parsed = new URL(url);
  return {
    url,
    init,
    host: parsed.origin,
    locations: locationsOf(url),
    query: Object.fromEntries(parsed.searchParams),
  };
};

function setup(records = [
  fakeRecord('first', { latitude: -29.9 }),
  fakeRecord('nopin', { latitude: null, longitude: null }),
  fakeRecord('second', { latitude: -29.8 }),
  fakeRecord('third', { latitude: -29.7 }),
], shops = [fakeShop('shop-a')]) {
  const db = createRouteDb({ records, shops });
  const prisma = db.prisma as never;
  const estimator = { geocodeAddress: jest.fn().mockResolvedValue(null), estimate: jest.fn() };
  const plans = new RoutePlanService(prisma);
  (plans as any).now = NOW;
  const usage = new TomTomUsageService(prisma);
  (usage as any).now = NOW;
  const routing = new StreetRoutingService(usage);
  const fetchMock = answering((url) => tomtomResponse(url));
  (routing as any).fetchImpl = fetchMock;
  const realtime = { emitToRoles: jest.fn() };
  const routes = new RoutesService(prisma, new ShopService(prisma), estimator as never, plans, routing, realtime as never);
  return { db, routes, routing, usage, fetchMock, realtime, estimator };
}

const save = (routes: RoutesService, ...recordIds: string[]) =>
  routes.reorder('shop-a', { source: 'manual', stops: recordIds.map((recordId) => ({ recordId, kind: 'pickup' as const })) });

let warn: jest.SpyInstance;
let otherLogs: jest.SpyInstance[];

beforeEach(() => {
  ENV.forEach((name) => delete process.env[name]);
  process.env.TOMTOM_API_KEY = KEY;
  warn = jest.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
  otherLogs = [
    ...(['log', 'error', 'debug', 'verbose'] as const).map((level) => jest.spyOn(Logger.prototype, level).mockImplementation(() => undefined)),
    ...(['log', 'info', 'warn', 'error', 'debug'] as const).map((level) => jest.spyOn(console, level).mockImplementation(() => undefined)),
  ];
});
afterEach(() => jest.restoreAllMocks());
afterAll(() => {
  ENV.forEach((name) => {
    if (originalEnv[name] === undefined) delete process.env[name];
    else process.env[name] = originalEnv[name];
  });
});

const logged = () => warn.mock.calls.map((call) => call.join(' '));
const otherLogCount = () => otherLogs.reduce((count, spy) => count + spy.mock.calls.length, 0);

describe('TomTom request', () => {
  it('collects a directed matrix with coordinates only and the documented key query', async () => {
    const { routes, fetchMock } = setup();

    await routes.optimize('shop-a', 'user-a', {});

    expect(fetchMock.mock.calls.length).toBeGreaterThanOrEqual(2);
    const request = requestOf(fetchMock);
    expect(request.host).toBe('https://api.tomtom.com');
    expect(request.locations).toHaveLength(13);
    expect(request.locations[0]).toBe(DEPOT);
    expect(new Set(request.locations)).toEqual(new Set([DEPOT, FIRST, SECOND, THIRD]));
    expect(request.query).toEqual({
      key: KEY,
      routeType: 'fastest',
      traffic: 'true',
      travelMode: 'car',
      routeRepresentation: 'summaryOnly',
    });
    expect(request.query).not.toHaveProperty('computeBestOrder');
    expect(request.init.headers).toBeUndefined();
    expect(request.init.signal).toBeInstanceOf(AbortSignal);
    expect(request.url).not.toMatch(/first|Rua|Ana|Rex|shop/);
    expect(logged().join('\n')).not.toContain(KEY);
    expect(logged().join('\n')).not.toContain('api.tomtom.com');
  });

  it('measures the saved order without computeBestOrder and never routeRepresentation=none', async () => {
    const { routes, fetchMock } = setup();
    await save(routes, 'third', 'first', 'second', 'nopin');
    fetchMock.mockImplementation(async () => json(metricsBody(4)));

    await routes.metrics('shop-a', 'user-a');

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const request = requestOf(fetchMock);
    expect(request.locations).toEqual(['-30,-51.2', '-29.7,-51.2', '-29.9,-51.2', '-29.8,-51.2', '-30,-51.2']);
    expect(request.query).toEqual({
      key: KEY,
      routeType: 'fastest',
      traffic: 'true',
      travelMode: 'car',
      routeRepresentation: 'summaryOnly',
    });
    expect(request.query).not.toHaveProperty('computeBestOrder');
  });
});

describe('suggestion through TomTom', () => {
  it('orders by an asymmetric street matrix and does not save', async () => {
    const { db, routes, realtime, fetchMock } = setup();

    const result = await routes.optimize('shop-a', 'user-a', {});

    expect(result.orderedStops.map((stop) => stop.recordId)).toEqual(['third', 'first', 'second', 'nopin']);
    expect(result).toMatchObject({
      method: 'tomtom_shortest',
      orderChosenBy: 'distance',
      distanceMetric: 'tomtom_road',
      distanceIsApproximate: true,
      trafficAffects: 'time_only',
      attribution: '© TomTom',
      excludedFromTotalCount: 1,
    });
    expect(result.totalDurationMin).not.toBeNull();
    expect(db.plans).toHaveLength(0);
    expect(realtime.emitToRoles).not.toHaveBeenCalled();
    expect(warn).not.toHaveBeenCalled();
    expect(otherLogCount()).toBe(0);
    expect(fetchMock.mock.calls.length).toBe(3);
  });

  it('keeps the straight-line order when it has fewer real kilometres', async () => {
    const { routes, fetchMock } = setup();
    fetchMock.mockImplementation(async (url: string) =>
      tomtomResponse(url, (locations) => {
        if (locations.join('>') === STRAIGHT_TOUR.join('>')) return { km: 4_000, sec: 600 };
        if (locations.join('>') === STREET_TOUR.join('>')) return { km: 50_000, sec: 600 };
        return undefined;
      }),
    );

    const result = await routes.optimize('shop-a', 'user-a', {});

    expect(result.orderedStops.map((stop) => stop.recordId)).toEqual(['first', 'second', 'third', 'nopin']);
    expect(result.totalDistanceKm).toBe(4);
    expect(result.method).toBe('tomtom_shortest');
  });
});

describe('fallback', () => {
  const failures: Array<[string, string, () => Promise<Response>]> = [
    ['HTTP 429', 'http_429', async () => json({}, 429)],
    ['HTTP 403', 'http_4xx', async () => new Response('<xml/>', { status: 403 })],
    ['HTTP 400', 'http_4xx', async () => json({}, 400)],
    ['HTTP 503', 'http_5xx', async () => json({}, 503)],
    ['a network error', 'http_5xx', async () => { throw new TypeError(`fetch failed https://api.tomtom.com/?key=${KEY}`); }],
    ['a non-JSON body', 'invalid_payload', async () => new Response('<html/>')],
    ['no routes', 'invalid_payload', async () => json({ routes: [] })],
    ['a summary without numbers', 'invalid_payload', async () => json({ routes: [{ summary: {}, legs: [] }] })],
    ['the wrong number of legs', 'invalid_payload', async () => json(metricsBody(2))],
  ];

  it.each(failures)('uses Haversine on %s and logs only the reason', async (_label, reason, answer) => {
    const { db, routes, fetchMock } = setup();
    fetchMock.mockImplementation(answer);

    const result = await routes.optimize('shop-a', 'user-a', {});

    expect(result).toMatchObject({
      method: 'haversine_straight_line',
      distanceMetric: 'haversine_straight_line',
      orderChosenBy: 'distance',
      totalDurationMin: null,
      excludedFromTotalCount: 1,
    });
    expect(result).not.toHaveProperty('attribution');
    expect(result.orderedStops.map((stop) => stop.recordId)).toEqual(['first', 'second', 'third', 'nopin']);
    expect(logged()).toEqual([`Street routing fallback reason=${reason}`]);
    expect(otherLogCount()).toBe(0);
    expect(db.plans).toHaveLength(0);
  });

  it('gives up optimize after 20 s', async () => {
    const { routes, routing, fetchMock } = setup();
    let now = 0;
    (routing as any).now = () => now;
    fetchMock.mockImplementation(async () => {
      now = 21_000;
      return json(legsOf(Array(13).fill(DEPOT)));
    });

    const result = await routes.optimize('shop-a', 'user-a', {});

    expect(result.method).toBe('haversine_straight_line');
    expect(logged()).toEqual(['Street routing fallback reason=timeout']);
  });

  it('reports a slow metrics call as a timeout', async () => {
    const hanging = (_url: unknown, init?: RequestInit) =>
      new Promise<Response>((_resolve, reject) => init!.signal!.addEventListener('abort', () => reject(new Error('aborted'))));
    const source = new TomTomRouteSource(KEY, hanging as typeof fetch);
    const keepAlive = setTimeout(() => undefined, 1000);

    await expect(source.measure(depot, points, 10)).rejects.toEqual(new TomTomRouteError('timeout'));
    clearTimeout(keepAlive);
  });

  it('makes no call and counts nothing without a key', async () => {
    delete process.env.TOMTOM_API_KEY;
    const { db, routes, fetchMock } = setup();

    const result = await routes.optimize('shop-a', 'user-a', {});

    expect(result.method).toBe('haversine_straight_line');
    expect(fetchMock).not.toHaveBeenCalled();
    expect(db.usage.size).toBe(0);
    expect(logged()).toEqual(['Street routing fallback reason=no_key']);
  });

  it('rejects metrics whose legs do not match the stops', async () => {
    const { routes, fetchMock } = setup();
    await save(routes, 'first', 'second', 'third', 'nopin');
    fetchMock.mockImplementation(async () => json(metricsBody(2)));

    const result = await routes.metrics('shop-a', 'user-a');

    expect(result).toMatchObject({ method: 'haversine_straight_line', totalDurationMin: null });
    expect(logged()).toEqual(['Street routing fallback reason=invalid_payload']);
  });

  it('returns the street order without inventing time when the final request fails', async () => {
    const { routes, fetchMock } = setup();
    fetchMock.mockImplementation(async (url: string) => {
      const locations = locationsOf(url);
      if (locations.length > 5) return json(legsOf(locations));
      return json({}, 500);
    });

    const result = await routes.optimize('shop-a', 'user-a', {});

    expect(result.orderedStops.map((stop) => stop.recordId)).toEqual(['third', 'first', 'second', 'nopin']);
    expect(result).toMatchObject({ method: 'tomtom_shortest', totalDurationMin: null, attribution: '© TomTom' });
    expect(fetchMock.mock.calls.length).toBe(3);
  });
});

describe('metrics of the saved order', () => {
  it('returns road legs, and neither stores nor caches them', async () => {
    const { db, routes, fetchMock, realtime } = setup();
    await save(routes, 'third', 'nopin', 'first', 'second');
    const before = db.saved();
    realtime.emitToRoles.mockClear();
    fetchMock.mockImplementation(async () => json(metricsBody(4)));

    const result = await routes.metrics('shop-a', 'user-a');
    await routes.metrics('shop-a', 'user-a');

    const stop = (recordId: string, sequence: number, km: number | null, min: number | null) =>
      ({ recordId, kind: 'pickup', sequence, distanceToNextKm: km, durationToNextMin: min, excludedFromTotal: km === null });
    expect(result).toEqual({
      method: 'tomtom_shortest',
      distanceMetric: 'tomtom_road',
      totalDistanceKm: 18.449,
      totalDurationMin: 42,
      excludedFromTotalCount: 1,
      attribution: '© TomTom',
      stops: [stop('third', 1, 2, 2), stop('first', 2, 3, 3), stop('second', 3, 4, 4), stop('nopin', 4, null, null)],
    });
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(db.saved()).toEqual(before);
    expect(realtime.emitToRoles).not.toHaveBeenCalled();
    expect(otherLogCount()).toBe(0);
    expect(warn).not.toHaveBeenCalled();
  });

  it('falls back to straight-line legs', async () => {
    delete process.env.TOMTOM_API_KEY;
    const { routes } = setup();
    await save(routes, 'first', 'second', 'third', 'nopin');

    const result = await routes.metrics('shop-a', 'user-a');

    expect(result).toMatchObject({ method: 'haversine_straight_line', totalDurationMin: null, excludedFromTotalCount: 1 });
    expect(result).not.toHaveProperty('attribution');
    expect(result.stops[0]).toMatchObject({ recordId: 'first', durationToNextMin: null });
    expect(result.stops[0].distanceToNextKm).toBeCloseTo(11.119, 2);
    expect(result.stops[2].distanceToNextKm).toBeCloseTo(33.358, 2);
  });

  it('has no totals when the shop has no coordinates, without geocoding', async () => {
    const { routes, fetchMock, estimator } = setup(undefined, [fakeShop('shop-a', { latitude: null, longitude: null })]);
    await save(routes, 'first', 'second', 'third', 'nopin');

    const result = await routes.metrics('shop-a', 'user-a');

    expect(result).toMatchObject({ method: 'haversine_straight_line', totalDistanceKm: null, totalDurationMin: null });
    expect(result.stops.map((stop) => stop.distanceToNextKm === null)).toEqual([false, false, true, true]);
    expect(fetchMock).not.toHaveBeenCalled();
    expect(estimator.geocodeAddress).not.toHaveBeenCalled();
  });

  it('is empty without a saved plan', async () => {
    const { routes, fetchMock } = setup();

    await expect(routes.metrics('shop-a', 'user-a')).resolves.toEqual({ method: null, stops: [] });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('reconciles the saved order before measuring it', async () => {
    delete process.env.TOMTOM_API_KEY;
    const { db, routes } = setup();
    await save(routes, 'first', 'second', 'third', 'nopin');
    db.records.find((record) => record.id === 'first')!.pickupStatus = 'coletado';

    const result = await routes.metrics('shop-a', 'user-a');

    expect(result.stops.map((stop) => stop.recordId)).toEqual(['second', 'third', 'nopin']);
    expect(db.saved()?.order).toEqual(['pickup:second', 'pickup:third', 'pickup:nopin']);
  });
});

describe('request caps', () => {
  const measure = (routing: StreetRoutingService, requester = 'shop-a:user-a') => routing.measure(requester, depot, points);

  it('stops at the monthly cap, counted across instances', async () => {
    process.env.TOMTOM_MONTHLY_REQUEST_CAP = '2';
    const { db, routing, usage, fetchMock } = setup();
    fetchMock.mockImplementation(async () => json(metricsBody(4)));
    const restarted = new StreetRoutingService(usage);
    (restarted as any).fetchImpl = fetchMock;

    await expect(measure(routing)).resolves.toMatchObject({ method: 'tomtom_shortest' });
    await expect(measure(restarted)).resolves.toMatchObject({ method: 'tomtom_shortest' });
    await expect(measure(restarted)).resolves.toMatchObject({ method: 'haversine_straight_line' });

    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect([...db.usage]).toEqual([['2026-12', 2]]);
    expect(logged()).toEqual(['Street routing fallback reason=cap']);
  });

  it('counts a failed call, since it was reserved', async () => {
    const { db, routing, fetchMock } = setup();
    fetchMock.mockImplementation(async () => json({}, 500));

    await measure(routing);

    expect(db.usage.get('2026-12')).toBe(1);
  });

  it('applies the daily cap without consuming a second month increment past the day', async () => {
    process.env.TOMTOM_DAILY_REQUEST_CAP = '1';
    const { db, routing, fetchMock } = setup();
    fetchMock.mockImplementation(async () => json(metricsBody(4)));

    await measure(routing);
    await expect(measure(routing)).resolves.toMatchObject({ method: 'haversine_straight_line' });

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect([...db.usage]).toEqual([['2026-12', 1], ['2026-12-29', 1]]);
  });

  it.each(['', 'abc', '-1'])('defaults the monthly cap to 20000 for %p', async (value) => {
    process.env.TOMTOM_MONTHLY_REQUEST_CAP = value;
    const { db, usage } = setup();
    db.usage.set('2026-12', 19_999);

    await expect(usage.reserve()).resolves.toBe(true);
    await expect(usage.reserve()).resolves.toBe(false);
  });

  it('allows nothing with a cap of zero', async () => {
    process.env.TOMTOM_MONTHLY_REQUEST_CAP = '0';
    const { db, routing, fetchMock } = setup();

    await measure(routing);

    expect(fetchMock).not.toHaveBeenCalled();
    expect(db.usage.size).toBe(0);
  });

  it('exhausts the cap after the matrix and returns the order without inventing time', async () => {
    process.env.TOMTOM_MONTHLY_REQUEST_CAP = '1';
    const { db, routes, fetchMock } = setup();

    const result = await routes.optimize('shop-a', 'user-a', {});

    expect(result.orderedStops.map((stop) => stop.recordId)).toEqual(['third', 'first', 'second', 'nopin']);
    expect(result.totalDurationMin).toBeNull();
    expect(result.method).toBe('tomtom_shortest');
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(db.usage.get('2026-12')).toBe(1);
  });

  it('rate limits each user of a shop separately and counts nothing when limited', async () => {
    const { db, routing, fetchMock } = setup();
    fetchMock.mockImplementation(async () => json(metricsBody(4)));
    let clock = 0;
    (routing as any).now = () => clock;

    for (let i = 0; i < RATE_LIMIT_REQUESTS; i += 1) await measure(routing);
    await expect(measure(routing)).resolves.toMatchObject({ method: 'haversine_straight_line' });
    expect(logged()).toEqual(['Street routing fallback reason=rate_limit']);
    expect(db.usage.get('2026-12')).toBe(RATE_LIMIT_REQUESTS);

    await expect(measure(routing, 'shop-a:user-b')).resolves.toMatchObject({ method: 'tomtom_shortest' });
    await expect(measure(routing, 'shop-b:user-a')).resolves.toMatchObject({ method: 'tomtom_shortest' });

    clock = RATE_LIMIT_WINDOW_MS;
    await expect(measure(routing)).resolves.toMatchObject({ method: 'tomtom_shortest' });
    expect(fetchMock).toHaveBeenCalledTimes(RATE_LIMIT_REQUESTS + 3);
  });
});

describe('requests per optimize click', () => {
  it('documents 5, 10, 15 and 25 located stops', () => {
    expect(optimizeRequestBudget(5).totalMax).toBe(3);
    expect(optimizeRequestBudget(10).totalMax).toBe(3);
    expect(optimizeRequestBudget(15).totalMax).toBe(4);
    expect(optimizeRequestBudget(25).totalMax).toBe(7);
  });

  it.each([
    [5, 2, 3],
    [10, 2, 3],
    [15, 3, 4],
    [25, 6, 7],
  ])('issues %i-stop optimize in %i–%i TomTom calls', async (stops, min, max) => {
    const records = Array.from({ length: stops }, (_, i) =>
      fakeRecord(`p${i}`, { latitude: -30 + (i + 1) * 0.01, longitude: -51.2, pickupTime: `${String(10 + (i % 9)).padStart(2, '0')}:00` }),
    );
    const { routing, fetchMock } = setup(records);
    fetchMock.mockImplementation(async (url: string) => {
      const locations = locationsOf(url);
      return json(legsOf(locations));
    });

    await routing.suggest('shop-a:user-a', depot, records.map((record) => ({
      latitude: record.latitude as number,
      longitude: record.longitude as number,
    })));

    expect(fetchMock.mock.calls.length).toBeGreaterThanOrEqual(min);
    expect(fetchMock.mock.calls.length).toBeLessThanOrEqual(max);
  });
});
